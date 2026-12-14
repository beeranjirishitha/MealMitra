-- Audited account activation controls for administrators.
create or replace function public.admin_set_profile_active(p_user_id uuid, p_is_active boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare old_value boolean;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  if p_user_id=auth.uid() and not p_is_active then raise exception 'you cannot suspend your own administrator account'; end if;
  select is_active into old_value from public.profiles where id=p_user_id for update;
  if not found then raise exception 'profile not found'; end if;
  update public.profiles set is_active=p_is_active where id=p_user_id;
  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),'profile_active_status_changed','profiles',p_user_id,jsonb_build_object('is_active',old_value),jsonb_build_object('is_active',p_is_active));
end $$;
revoke all on function public.admin_set_profile_active(uuid,boolean) from public,anon;
grant execute on function public.admin_set_profile_active(uuid,boolean) to authenticated;

-- Only administrators can create an assignment; all related records are changed atomically.
create or replace function public.admin_assign_delivery(p_claim_id uuid,p_volunteer_id uuid,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.donation_claims%rowtype; v public.volunteers%rowtype; d public.food_donations%rowtype; assignment_id uuid;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  select * into c from public.donation_claims where id=p_claim_id for update;
  if not found or c.status<>'approved' then raise exception 'an approved claim is required'; end if;
  select * into v from public.volunteers where id=p_volunteer_id for update;
  if not found or not v.is_available then raise exception 'volunteer is not available'; end if;
  select * into d from public.food_donations where id=c.donation_id for update;
  if d.workflow_status not in ('accepted','reserved') then raise exception 'donation is not ready for volunteer assignment'; end if;
  if exists(select 1 from public.delivery_assignments where claim_id=c.id and status<>'cancelled') then raise exception 'this claim already has an active assignment'; end if;
  insert into public.delivery_assignments(claim_id,volunteer_id,assigned_by,notes)
  values(c.id,v.id,auth.uid(),p_notes) returning id into assignment_id;
  update public.food_donations set workflow_status='volunteer_assigned',updated_at=now() where id=d.id;
  update public.volunteers set is_available=false where id=v.id;
  insert into public.notifications(user_id,title,body,category,data)
  values(v.user_id,'New delivery assignment','You have been assigned a food collection. Review it in your volunteer dashboard.','assignment',jsonb_build_object('assignment_id',assignment_id,'claim_id',c.id));
  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(d.id,auth.uid(),'volunteer_assigned',jsonb_build_object('assignment_id',assignment_id,'volunteer_id',v.id));
  return assignment_id;
end $$;
revoke all on function public.admin_assign_delivery(uuid,uuid,text) from public,anon;
grant execute on function public.admin_assign_delivery(uuid,uuid,text) to authenticated;

-- Allow an NGO to cancel either a pending request or its own approved reservation.
create or replace function public.guard_claim_update() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare donor_owner uuid; donation_stage text;
begin
  if new.donation_id<>old.donation_id or new.ngo_user_id<>old.ngo_user_id
     or new.ngo_organization_id is distinct from old.ngo_organization_id
     or new.quantity_requested is distinct from old.quantity_requested then
    raise exception 'claim identity and requested quantity are immutable' using errcode='42501';
  end if;
  if public.is_admin() then new.decision_at:=now(); return new; end if;
  select donor_user_id,workflow_status into donor_owner,donation_stage from public.food_donations where id=old.donation_id;
  if auth.uid()=donor_owner and old.status='pending' and new.status in ('approved','rejected') then new.decision_at:=now(); return new; end if;
  if auth.uid()=old.ngo_user_id and old.status='pending' and new.status='cancelled' then return new; end if;
  if auth.uid()=old.ngo_user_id and old.status='approved' and new.status='cancelled' and donation_stage in ('reserved','accepted') then return new; end if;
  raise exception 'not permitted to change this claim status' using errcode='42501';
end $$;

-- Keep donation availability and legacy status consistent after claim decisions/cancellations.
create or replace function public.sync_claim_workflow_status() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare next_stage text;
begin
  if new.status is distinct from old.status then
    if new.status='approved' then next_stage:='accepted';
    elsif new.status='rejected' then next_stage:='rejected';
    elsif new.status='cancelled' then next_stage:='available';
    elsif new.status='fulfilled' then next_stage:='completed';
    else return new; end if;
    update public.food_donations set workflow_status=next_stage,
      status=case when new.status='cancelled' then 'available'::public.donation_status
                  when new.status='rejected' then 'cancelled'::public.donation_status
                  when new.status='fulfilled' then 'delivered'::public.donation_status
                  else status end,
      updated_at=now()
      where id=new.donation_id and workflow_status in ('reserved','accepted','delivered');
    insert into public.donation_events(donation_id,actor_id,event_type,details)
      values(new.donation_id,auth.uid(),'claim_'||new.status::text,jsonb_build_object('claim_id',new.id));
  end if;
  return new;
end $$;

-- Volunteers may update workflow timestamps/status only, never assignment ownership.
revoke update on public.delivery_assignments from authenticated;
grant update(status,pickup_at,delivered_at,notes) on public.delivery_assignments to authenticated;

-- Atomic volunteer acceptance, pickup, and delivery confirmation.
create or replace function public.volunteer_update_assignment(p_assignment_id uuid,p_action text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.delivery_assignments%rowtype; v public.volunteers%rowtype; c public.donation_claims%rowtype; d public.food_donations%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  select * into a from public.delivery_assignments where id=p_assignment_id for update;
  if not found then raise exception 'assignment not found'; end if;
  select * into v from public.volunteers where id=a.volunteer_id for update;
  if not found or v.user_id<>auth.uid() then raise exception 'this assignment does not belong to you' using errcode='42501'; end if;
  select * into c from public.donation_claims where id=a.claim_id;
  select * into d from public.food_donations where id=c.donation_id for update;
  if p_action='accept' and a.status='assigned' then
    update public.delivery_assignments set status='accepted' where id=a.id;
  elsif p_action='pickup' and a.status='accepted' and d.workflow_status='volunteer_assigned' then
    update public.delivery_assignments set status='picked_up',pickup_at=now() where id=a.id;
    update public.food_donations set workflow_status='picked_up',status='picked_up',updated_at=now() where id=d.id;
    insert into public.donation_events(donation_id,actor_id,event_type,details) values(d.id,auth.uid(),'picked_up',jsonb_build_object('assignment_id',a.id));
  elsif p_action='deliver' and a.status='picked_up' and d.workflow_status='picked_up' then
    update public.delivery_assignments set status='delivered',delivered_at=now() where id=a.id;
    update public.food_donations set workflow_status='delivered',status='delivered',updated_at=now() where id=d.id;
    update public.volunteers set is_available=true where id=v.id;
    insert into public.donation_events(donation_id,actor_id,event_type,details) values(d.id,auth.uid(),'delivered',jsonb_build_object('assignment_id',a.id));
  else
    raise exception 'assignment action is not valid for its current status';
  end if;
end $$;
revoke all on function public.volunteer_update_assignment(uuid,text) from public,anon;
grant execute on function public.volunteer_update_assignment(uuid,text) to authenticated;
