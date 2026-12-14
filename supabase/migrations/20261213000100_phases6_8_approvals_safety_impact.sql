-- MealMitra coordinated Phase 6-8 hardening and completion migration.
-- Apply only after reviewing this migration in a Supabase staging project.

-- -----------------------------------------------------------------------------
-- Account type requests: public signup may request NGO or volunteer, but never
-- self-assign either role. Donor remains the least-privilege profile role.
-- -----------------------------------------------------------------------------
create table if not exists public.account_role_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  requested_role public.app_role not null check (requested_role in ('ngo','volunteer')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewer_id uuid references public.profiles(id),
  reviewer_notes text,
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (user_id, requested_role)
);
create index if not exists account_role_requests_queue_idx
  on public.account_role_requests(status, requested_at)
  where status='pending';
alter table public.account_role_requests enable row level security;
drop policy if exists "account role requests self or admin read" on public.account_role_requests;
create policy "account role requests self or admin read"
  on public.account_role_requests for select to authenticated
  using (user_id=auth.uid() or public.is_admin());
revoke all on public.account_role_requests from public, anon, authenticated;
grant select on public.account_role_requests to authenticated;

-- Recreate the signup trigger function. User metadata is used only to create a
-- pending request; it is never used to grant a role or create a volunteer row.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare requested text;
begin
  insert into public.profiles(id,full_name)
  values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''));
  insert into public.user_preferences(user_id) values(new.id);

  requested := lower(coalesce(new.raw_user_meta_data->>'requested_account_type','donor'));
  if requested in ('ngo','volunteer') then
    insert into public.account_role_requests(user_id,requested_role)
    values(new.id,requested::public.app_role)
    on conflict (user_id,requested_role) do nothing;
  end if;
  return new;
end;
$$;

-- A volunteer profile is created only by the administrator approval function.
drop policy if exists "volunteer self create" on public.volunteers;
revoke insert on public.volunteers from public, anon, authenticated;
revoke insert (user_id,city_id,transport_mode,availability,is_available,latitude,longitude,service_radius_km,transport_capacity,transport_capacity_unit,phone)
  on public.volunteers from public, authenticated;

create or replace function public.admin_review_volunteer_request(
  p_request_id uuid,
  p_approve boolean,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare r public.account_role_requests%rowtype;
begin
  if not public.is_admin() then
    raise exception 'administrator permission required' using errcode='42501';
  end if;

  select * into r
  from public.account_role_requests
  where id=p_request_id
  for update;

  if not found or r.requested_role<>'volunteer' then
    raise exception 'pending volunteer request not found';
  end if;
  if r.status<>'pending' then
    raise exception 'this request has already been reviewed';
  end if;

  update public.account_role_requests
  set status=case when p_approve then 'approved' else 'rejected' end,
      reviewer_id=auth.uid(), reviewer_notes=nullif(trim(p_notes),''), reviewed_at=now()
  where id=r.id;

  if p_approve then
    update public.profiles
    set role='volunteer', verification_status='approved'
    where id=r.user_id and is_active=true;
    if not found then raise exception 'account is inactive or no longer exists'; end if;

    insert into public.volunteers(user_id)
    values(r.user_id)
    on conflict(user_id) do nothing;
  end if;

  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(
    auth.uid(),
    case when p_approve then 'volunteer_role_request_approved' else 'volunteer_role_request_rejected' end,
    'account_role_requests',r.id,
    jsonb_build_object('status',r.status,'requested_role',r.requested_role),
    jsonb_build_object('status',case when p_approve then 'approved' else 'rejected' end,'user_id',r.user_id,'notes',p_notes)
  );

  insert into public.notifications(user_id,title,body,category,data)
  values(
    r.user_id,
    case when p_approve then 'Volunteer application approved' else 'Volunteer application not approved' end,
    case when p_approve then 'Your volunteer account is now active. Complete your volunteer profile to receive assignments.'
         else 'Your volunteer application was not approved. Contact MealMitra support if you need more information.' end,
    'account',jsonb_build_object('request_id',r.id,'status',case when p_approve then 'approved' else 'rejected' end)
  );
end;
$$;
revoke all on function public.admin_review_volunteer_request(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_volunteer_request(uuid,boolean,text) to authenticated;

-- Keep the existing NGO verification workflow authoritative and synchronize the
-- signup request status only when the existing document review is completed.
create or replace function public.review_ngo_verification(
  p_verification_id uuid,
  p_approve boolean,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v public.ngo_verifications%rowtype;
begin
  if not public.is_admin() then
    raise exception 'administrator permission required' using errcode='42501';
  end if;
  select * into v from public.ngo_verifications where id=p_verification_id for update;
  if not found then raise exception 'verification request not found'; end if;

  update public.ngo_verifications
  set status=case when p_approve then 'approved'::public.verification_status else 'rejected'::public.verification_status end,
      reviewer_id=auth.uid(), reviewer_notes=p_notes, reviewed_at=now()
  where id=p_verification_id;

  update public.organizations
  set verification_status=case when p_approve then 'approved'::public.verification_status else 'rejected'::public.verification_status end,
      updated_at=now()
  where id=v.organization_id;

  if p_approve then
    update public.profiles set role='ngo',verification_status='approved' where id=v.submitted_by;
  end if;

  update public.account_role_requests
  set status=case when p_approve then 'approved' else 'rejected' end,
      reviewer_id=auth.uid(),reviewer_notes=p_notes,reviewed_at=now()
  where user_id=v.submitted_by and requested_role='ngo' and status='pending';

  insert into public.notifications(user_id,title,body,category,data)
  values(v.submitted_by,
    case when p_approve then 'NGO verification approved' else 'NGO verification update' end,
    case when p_approve then 'Your NGO verification was approved. Refresh or sign in again to load your NGO access.'
         else 'Your NGO verification was not approved. Review the administrator notes in your application.' end,
    'account',jsonb_build_object('verification_id',v.id,'status',case when p_approve then 'approved' else 'rejected' end));

  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),case when p_approve then 'ngo_verification_approved' else 'ngo_verification_rejected' end,
    'ngo_verifications',v.id,jsonb_build_object('status',v.status),
    jsonb_build_object('status',case when p_approve then 'approved' else 'rejected' end,'notes',p_notes));
end;
$$;
revoke all on function public.review_ngo_verification(uuid,boolean,text) from public,anon;
grant execute on function public.review_ngo_verification(uuid,boolean,text) to authenticated;

-- -----------------------------------------------------------------------------
-- Phase 7: controlled food safety submission and auditable incident handling.
-- -----------------------------------------------------------------------------
alter table public.reports
  add column if not exists report_type text not null default 'incident';
alter table public.reports
  add constraint reports_report_type_check
  check (report_type in ('incident','safety','platform','other'));

create table if not exists public.report_admin_notes (
  report_id uuid primary key references public.reports(id) on delete cascade,
  admin_notes text not null default '',
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.report_admin_notes enable row level security;
create policy "report admin notes admin only" on public.report_admin_notes
  for select to authenticated using(public.is_admin());
revoke all on public.report_admin_notes from public,anon,authenticated;
grant select on public.report_admin_notes to authenticated;

alter table public.food_safety_checks enable row level security;
revoke insert,update,delete on public.food_safety_checks from public,anon,authenticated;

create or replace function public.submit_food_safety_check(
  p_donation_id uuid,
  p_temperature_c numeric default null,
  p_packaging_ok boolean default false,
  p_hygiene_ok boolean default false,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare d public.food_donations%rowtype; new_id uuid; did_pass boolean;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  select * into d from public.food_donations where id=p_donation_id for update;
  if not found then raise exception 'donation not found'; end if;
  if not (public.is_admin() or d.donor_user_id=auth.uid()) then
    raise exception 'only the donor or an administrator may record this check' using errcode='42501';
  end if;
  if p_temperature_c is not null and (p_temperature_c < -80 or p_temperature_c > 150) then
    raise exception 'temperature is outside the supported recording range';
  end if;

  did_pass := coalesce(p_packaging_ok,false) and coalesce(p_hygiene_ok,false);
  insert into public.food_safety_checks(
    donation_id,checked_by,temperature_c,packaging_ok,hygiene_ok,notes,passed
  ) values (
    d.id,auth.uid(),p_temperature_c,coalesce(p_packaging_ok,false),coalesce(p_hygiene_ok,false),nullif(trim(p_notes),''),did_pass
  ) returning id into new_id;

  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(d.id,auth.uid(),'food_safety_check_recorded',jsonb_build_object('check_id',new_id,'passed',did_pass));
  if not did_pass then
    insert into public.notifications(user_id,title,body,category,data)
    select p.id,'Food safety checklist needs review','A donation safety checklist contains an item marked not passed. Review the report before redistribution.','safety',jsonb_build_object('donation_id',d.id,'check_id',new_id)
    from public.profiles p where p.role='administrator' and p.is_active;
  end if;
  return new_id;
end;
$$;
revoke all on function public.submit_food_safety_check(uuid,numeric,boolean,boolean,text) from public,anon;
grant execute on function public.submit_food_safety_check(uuid,numeric,boolean,boolean,text) to authenticated;

create or replace function public.admin_update_report(
  p_report_id uuid,
  p_status text,
  p_assigned_to uuid default null,
  p_admin_notes text default null
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare r public.reports%rowtype; old_notes text;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  if p_status is null or p_status not in ('open','investigating','resolved','dismissed') then raise exception 'invalid report status'; end if;
  if p_assigned_to is not null and not exists(select 1 from public.profiles where id=p_assigned_to and role='administrator' and is_active) then
    raise exception 'assigned administrator account is not active';
  end if;
  select * into r from public.reports where id=p_report_id for update;
  if not found then raise exception 'report not found'; end if;

  select admin_notes into old_notes from public.report_admin_notes where report_id=r.id;
  update public.reports set status=p_status,assigned_to=coalesce(p_assigned_to,r.assigned_to),updated_at=now() where id=r.id;
  insert into public.report_admin_notes(report_id,admin_notes,updated_by,updated_at)
  values(r.id,coalesce(nullif(trim(p_admin_notes),''),''),auth.uid(),now())
  on conflict(report_id) do update set admin_notes=excluded.admin_notes,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),'incident_report_updated','reports',r.id,
    jsonb_build_object('status',r.status,'assigned_to',r.assigned_to,'admin_notes',old_notes),
    jsonb_build_object('status',p_status,'assigned_to',coalesce(p_assigned_to,r.assigned_to),'admin_notes',p_admin_notes));
  insert into public.notifications(user_id,title,body,category,data)
  values(r.submitted_by,'Report status updated','Your report status is now '||p_status||'.','report',jsonb_build_object('report_id',r.id,'status',p_status));
end;
$$;
revoke all on function public.admin_update_report(uuid,text,uuid,text) from public,anon;
grant execute on function public.admin_update_report(uuid,text,uuid,text) to authenticated;
revoke update on public.reports from public,anon,authenticated;

create or replace function public.notify_new_report_to_admins()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  insert into public.notifications(user_id,title,body,category,data)
  select p.id,'New incident report','A new '||new.report_type||' report was submitted: '||new.subject,'report',jsonb_build_object('report_id',new.id)
  from public.profiles p where p.role='administrator' and p.is_active;
  return new;
end;
$$;
drop trigger if exists notify_new_report_to_admins on public.reports;
create trigger notify_new_report_to_admins
  after insert on public.reports
  for each row execute function public.notify_new_report_to_admins();

-- -----------------------------------------------------------------------------
-- Phase 7: event-driven notifications. Notification content is written by the
-- database; users may only read their own and update read_at.
-- -----------------------------------------------------------------------------
create or replace function public.notify_claim_change()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare donor_id uuid; donation_title text;
begin
  select donor_user_id,title into donor_id,donation_title
  from public.food_donations where id=new.donation_id;

  if tg_op='INSERT' then
    insert into public.notifications(user_id,title,body,category,data)
    values(donor_id,'New food claim request',coalesce(donation_title,'Your donation')||' has received a new NGO request.','claim',jsonb_build_object('claim_id',new.id,'donation_id',new.donation_id));
  elsif new.status is distinct from old.status then
    insert into public.notifications(user_id,title,body,category,data)
    values(donor_id,'Food claim updated','The claim for '||coalesce(donation_title,'your donation')||' is now '||new.status||'.','claim',jsonb_build_object('claim_id',new.id,'status',new.status));
    if new.ngo_user_id is not null then
      insert into public.notifications(user_id,title,body,category,data)
      values(new.ngo_user_id,'Claim status updated','Your food claim is now '||new.status||'.','claim',jsonb_build_object('claim_id',new.id,'status',new.status));
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists notify_claim_change on public.donation_claims;
create trigger notify_claim_change
  after insert or update of status on public.donation_claims
  for each row execute function public.notify_claim_change();

create or replace function public.notify_delivery_change()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare c public.donation_claims%rowtype; d public.food_donations%rowtype;
begin
  if new.status is not distinct from old.status then return new; end if;
  select * into c from public.donation_claims where id=new.claim_id;
  select * into d from public.food_donations where id=c.donation_id;

  if d.donor_user_id is not null then
    insert into public.notifications(user_id,title,body,category,data)
    values(d.donor_user_id,'Delivery progress updated','Your donation delivery is now '||new.status||'.','delivery',jsonb_build_object('assignment_id',new.id,'status',new.status));
  end if;
  if c.ngo_user_id is not null then
    insert into public.notifications(user_id,title,body,category,data)
    values(c.ngo_user_id,'Collection progress updated','Your collection is now '||new.status||'.','delivery',jsonb_build_object('assignment_id',new.id,'status',new.status));
  end if;
  return new;
end;
$$;
drop trigger if exists notify_delivery_change on public.delivery_assignments;
create trigger notify_delivery_change
  after update of status on public.delivery_assignments
  for each row execute function public.notify_delivery_change();

-- Replace broad FOR ALL notification access with read-only plus read receipt.
drop policy if exists "notifications self" on public.notifications;
drop policy if exists "notifications read self or admin" on public.notifications;
drop policy if exists "notifications update read receipt" on public.notifications;
create policy "notifications read self or admin" on public.notifications
  for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "notifications update read receipt" on public.notifications
  for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
revoke insert,delete,update on public.notifications from public,anon,authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;

-- Enable Supabase Realtime for notification inserts and read receipts when the
-- standard publication is present. Safe to re-run.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1 from pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Phase 8: auditable, conservative impact estimates. Weight is measured only
-- when donation_items explicitly use kg; servings are copied from donor input.
-- CO2e is an estimate using an administrator-visible configurable factor.
-- -----------------------------------------------------------------------------
create table if not exists public.impact_calculation_config (
  id boolean primary key default true check(id),
  co2e_kg_per_kg numeric(10,4) not null default 2.5000 check(co2e_kg_per_kg>=0),
  factor_source text not null default 'Initial planning estimate; administrator must validate and document a suitable local methodology.',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.impact_calculation_config(id) values(true) on conflict(id) do nothing;
alter table public.impact_calculation_config enable row level security;
drop policy if exists "impact config admin read" on public.impact_calculation_config;
drop policy if exists "impact config admin update" on public.impact_calculation_config;
create policy "impact config admin read" on public.impact_calculation_config
  for select to authenticated using(public.is_admin());
create policy "impact config admin update" on public.impact_calculation_config
  for update to authenticated using(public.is_admin()) with check(public.is_admin());
revoke all on public.impact_calculation_config from public,anon,authenticated;
grant select,update on public.impact_calculation_config to authenticated;

alter table public.impact_records
  add column if not exists calculation_method text not null default 'manual',
  add column if not exists source_weight_kg numeric(12,2),
  add column if not exists co2e_factor numeric(10,4),
  add column if not exists is_estimated boolean not null default true;

create index if not exists impact_records_claim_lookup_idx
  on public.impact_records(claim_id) where claim_id is not null;

create table if not exists public.impact_calculation_audit (
  id uuid primary key default gen_random_uuid(),
  impact_record_id uuid not null references public.impact_records(id),
  claim_id uuid not null references public.donation_claims(id),
  calculation_method text not null,
  source_meals integer not null,
  source_weight_kg numeric(12,2) not null,
  co2e_factor numeric(10,4) not null,
  calculated_co2e_kg numeric(12,2) not null,
  created_at timestamptz not null default now()
);
alter table public.impact_calculation_audit enable row level security;
create policy "impact calculation audit admin read" on public.impact_calculation_audit
  for select to authenticated using(public.is_admin());
revoke all on public.impact_calculation_audit from public,anon,authenticated;
grant select on public.impact_calculation_audit to authenticated;

create or replace function public.record_impact_after_delivery()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare c public.donation_claims%rowtype; d public.food_donations%rowtype;
  meals integer; weight_kg numeric(12,2); factor numeric(10,4); co2e numeric(12,2); rec_id uuid;
begin
  if new.status<>'delivered' or old.status='delivered' then return new; end if;
  select * into c from public.donation_claims where id=new.claim_id;
  select * into d from public.food_donations where id=c.donation_id;
  select co2e_kg_per_kg into factor from public.impact_calculation_config where id=true;
  factor := coalesce(factor,2.5000);
  meals := greatest(coalesce(d.estimated_servings,0),0);
  select coalesce(sum(quantity),0)::numeric(12,2) into weight_kg
  from public.donation_items
  where donation_id=d.id and lower(trim(unit))='kg';
  co2e := round(weight_kg*factor,2);

  perform pg_advisory_xact_lock(hashtextextended(c.id::text,0));
  if exists(select 1 from public.impact_records where claim_id=c.id) then return new; end if;

  insert into public.impact_records(
    organization_id,donation_id,claim_id,meals_count,food_weight_kg,co2e_kg,
    calculation_method,source_weight_kg,co2e_factor,is_estimated
  ) values(
    c.ngo_organization_id,d.id,c.id,meals,weight_kg,co2e,
    'delivery_qr_completion_v1',weight_kg,factor,true
  ) returning id into rec_id;

  if rec_id is not null then
    insert into public.impact_calculation_audit(
      impact_record_id,claim_id,calculation_method,source_meals,source_weight_kg,co2e_factor,calculated_co2e_kg
    ) values(rec_id,c.id,'delivery_qr_completion_v1',meals,weight_kg,factor,co2e);
  end if;
  return new;
end;
$$;
drop trigger if exists record_impact_after_delivery on public.delivery_assignments;
create trigger record_impact_after_delivery
  after update of status on public.delivery_assignments
  for each row execute function public.record_impact_after_delivery();

create or replace function public.get_public_impact_summary()
returns table(
  delivered_donations bigint,
  estimated_meals bigint,
  measured_food_weight_kg numeric,
  estimated_co2e_kg numeric,
  last_updated timestamptz
)
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select count(*)::bigint,
    coalesce(sum(ir.meals_count),0)::bigint,
    coalesce(sum(ir.food_weight_kg),0)::numeric,
    coalesce(sum(ir.co2e_kg),0)::numeric,
    max(ir.recorded_at)
  from public.impact_records ir
  join public.food_donations d on d.id=ir.donation_id
  where d.workflow_status in ('delivered','completed')
$$;
revoke all on function public.get_public_impact_summary() from public;
grant execute on function public.get_public_impact_summary() to anon,authenticated;

create or replace function public.get_admin_impact_analytics()
returns table(
  month_start date,
  delivered_donations bigint,
  estimated_meals bigint,
  measured_food_weight_kg numeric,
  estimated_co2e_kg numeric
)
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  return query
  select date_trunc('month',ir.recorded_at)::date,
    count(*)::bigint,
    coalesce(sum(ir.meals_count),0)::bigint,
    coalesce(sum(ir.food_weight_kg),0)::numeric,
    coalesce(sum(ir.co2e_kg),0)::numeric
  from public.impact_records ir
  join public.food_donations d on d.id=ir.donation_id
  where d.workflow_status in ('delivered','completed')
  group by 1 order by 1 desc limit 12;
end;
$$;
revoke all on function public.get_admin_impact_analytics() from public,anon;
grant execute on function public.get_admin_impact_analytics() to authenticated;

-- Public users can read only aggregate transparency data; no user, organization,
-- address, donation or claim identifiers are returned by the public RPC.

-- A volunteer record alone is not sufficient for assignment: the linked profile
-- must still be active and carry the approved volunteer role.
create or replace function public.admin_assign_delivery(
  p_claim_id uuid,
  p_volunteer_id uuid,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare c public.donation_claims%rowtype; v public.volunteers%rowtype;
  d public.food_donations%rowtype; assignment_id uuid;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  select * into c from public.donation_claims where id=p_claim_id for update;
  if not found or c.status<>'approved' then raise exception 'an approved claim is required'; end if;
  select * into v from public.volunteers where id=p_volunteer_id for update;
  if not found or not v.is_available then raise exception 'volunteer is not available'; end if;
  if not exists(select 1 from public.profiles p where p.id=v.user_id and p.role='volunteer' and p.is_active) then
    raise exception 'only an active, administrator-approved volunteer can be assigned' using errcode='42501';
  end if;
  select * into d from public.food_donations where id=c.donation_id for update;
  if d.workflow_status not in ('accepted','reserved') then raise exception 'donation is not ready for volunteer assignment'; end if;
  if exists(select 1 from public.delivery_assignments where claim_id=c.id and status<>'cancelled') then
    raise exception 'this claim already has an active assignment';
  end if;
  insert into public.delivery_assignments(claim_id,volunteer_id,assigned_by,notes)
  values(c.id,v.id,auth.uid(),p_notes) returning id into assignment_id;
  update public.food_donations set workflow_status='volunteer_assigned',updated_at=now() where id=d.id;
  update public.volunteers set is_available=false where id=v.id;
  insert into public.notifications(user_id,title,body,category,data)
  values(v.user_id,'New delivery assignment','You have been assigned a food collection. Review it in your volunteer dashboard.','assignment',jsonb_build_object('assignment_id',assignment_id,'claim_id',c.id));
  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(d.id,auth.uid(),'volunteer_assigned',jsonb_build_object('assignment_id',assignment_id,'volunteer_id',v.id));
  return assignment_id;
end;
$$;
revoke all on function public.admin_assign_delivery(uuid,uuid,text) from public,anon;
grant execute on function public.admin_assign_delivery(uuid,uuid,text) to authenticated;

-- Keep a history of impact-factor changes in the same administrator audit log.
create or replace function public.audit_impact_factor_change()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare actor_id uuid;
begin
  actor_id := coalesce(auth.uid(),new.updated_by);
  if actor_id is not null and (new.co2e_kg_per_kg is distinct from old.co2e_kg_per_kg
     or new.factor_source is distinct from old.factor_source) then
    insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
    values(actor_id,'impact_calculation_factor_changed','impact_calculation_config',null,
      jsonb_build_object('co2e_kg_per_kg',old.co2e_kg_per_kg,'factor_source',old.factor_source),
      jsonb_build_object('co2e_kg_per_kg',new.co2e_kg_per_kg,'factor_source',new.factor_source));
  end if;
  return new;
end;
$$;
drop trigger if exists audit_impact_factor_change on public.impact_calculation_config;
create trigger audit_impact_factor_change
  before update on public.impact_calculation_config
  for each row execute function public.audit_impact_factor_change();

-- Manual role changes remain administrator-only. Assigning volunteer through
-- this audited admin workflow also provisions the volunteer row; removing the
-- role disables availability without deleting historical delivery links.
create or replace function public.admin_set_profile_role(
  p_user_id uuid,
  p_role public.app_role
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare old_role public.app_role;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  select role into old_role from public.profiles where id=p_user_id for update;
  if not found then raise exception 'profile not found'; end if;
  update public.profiles set role=p_role where id=p_user_id;

  if p_role='volunteer' then
    insert into public.volunteers(user_id) values(p_user_id) on conflict(user_id) do nothing;
    update public.account_role_requests
    set status='approved',reviewer_id=auth.uid(),reviewed_at=now()
    where user_id=p_user_id and requested_role='volunteer' and status='pending';
  elsif old_role='volunteer' then
    update public.volunteers set is_available=false where user_id=p_user_id;
  end if;

  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),'profile_role_changed','profiles',p_user_id,
    jsonb_build_object('role',old_role),jsonb_build_object('role',p_role));
end;
$$;
revoke all on function public.admin_set_profile_role(uuid,public.app_role) from public,anon;
grant execute on function public.admin_set_profile_role(uuid,public.app_role) to authenticated;

-- A former/demoted volunteer must not retain volunteer-only route access.
create or replace function public.get_assignment_route_details(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare a public.delivery_assignments%rowtype; c public.donation_claims%rowtype;
  d public.food_donations%rowtype; o public.organizations%rowtype; v public.volunteers%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and is_active) then
    raise exception 'active account required' using errcode='42501';
  end if;
  select * into a from public.delivery_assignments where id=p_assignment_id;
  if not found then raise exception 'assignment not found'; end if;
  select * into c from public.donation_claims where id=a.claim_id;
  select * into d from public.food_donations where id=c.donation_id;
  select * into o from public.organizations where id=c.ngo_organization_id;
  select * into v from public.volunteers where id=a.volunteer_id;

  if not (
    public.is_admin()
    or auth.uid()=d.donor_user_id
    or auth.uid()=c.ngo_user_id
    or (c.ngo_organization_id is not null and public.is_org_member(c.ngo_organization_id))
    or (v.user_id=auth.uid() and exists(
      select 1 from public.profiles p where p.id=auth.uid() and p.role='volunteer' and p.is_active
    ))
  ) then raise exception 'not authorized to view this delivery route' using errcode='42501'; end if;

  return jsonb_build_object(
    'assignment_id',a.id,
    'donation_title',d.title,
    'pickup_address',d.pickup_address,
    'pickup_latitude',d.pickup_latitude,
    'pickup_longitude',d.pickup_longitude,
    'ngo_name',o.name,
    'delivery_address',o.address,
    'delivery_latitude',o.latitude,
    'delivery_longitude',o.longitude,
    'volunteer_latitude',v.latitude,
    'volunteer_longitude',v.longitude,
    'assignment_status',a.status
  );
end;
$$;
revoke all on function public.get_assignment_route_details(uuid) from public,anon;
grant execute on function public.get_assignment_route_details(uuid) to authenticated;
