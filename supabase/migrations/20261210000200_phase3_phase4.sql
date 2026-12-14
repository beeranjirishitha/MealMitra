alter table public.food_donations
  add column if not exists category text,
  add column if not exists dietary_type text not null default 'unspecified' check (dietary_type in ('vegetarian','non_vegetarian','vegan','unspecified')),
  add column if not exists estimated_servings integer check (estimated_servings is null or estimated_servings > 0),
  add column if not exists allergens text[] not null default '{}',
  add column if not exists prepared_at timestamptz,
  add column if not exists best_before timestamptz,
  add column if not exists storage_requirements text,
  add column if not exists packaging_condition text check (packaging_condition is null or packaging_condition in ('sealed','intact','reusable_container','other')),
  add column if not exists safety_declaration boolean not null default false,
  add column if not exists image_paths text[] not null default '{}',
  add column if not exists pickup_latitude double precision,
  add column if not exists pickup_longitude double precision,
  add column if not exists workflow_status text not null default 'available'
    check (workflow_status in ('draft','available','reserved','accepted','volunteer_assigned','picked_up','delivered','completed','cancelled','expired','rejected'));

alter table public.donation_items
  add column if not exists category text,
  add column if not exists estimated_servings integer check (estimated_servings is null or estimated_servings > 0),
  add column if not exists allergens text[] not null default '{}',
  add column if not exists storage_requirements text,
  add column if not exists packaging_condition text,
  add column if not exists dietary_type text not null default 'unspecified'
    check (dietary_type in ('vegetarian','non_vegetarian','vegan','unspecified'));

create index if not exists food_donations_workflow_status_idx on public.food_donations(workflow_status, available_until);
create index if not exists food_donations_category_idx on public.food_donations(category);

-- Food images are private; access is mediated by donation ownership/availability.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('food-donation-images','food-donation-images',false,6291456,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=6291456, allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "donation images readable by involved users" on storage.objects;
create policy "donation images readable by involved users" on storage.objects for select to authenticated
using (
  bucket_id='food-donation-images' and (
    public.is_admin() or exists (
      select 1 from public.food_donations d
      where d.id::text=(storage.foldername(name))[1]
        and (d.donor_user_id=auth.uid() or d.workflow_status='available'
          or (d.donor_organization_id is not null and public.is_org_member(d.donor_organization_id))
          or exists(select 1 from public.donation_claims c where c.donation_id=d.id and c.ngo_user_id=auth.uid()))
    )
  )
);
drop policy if exists "donors upload donation images" on storage.objects;
create policy "donors upload donation images" on storage.objects for insert to authenticated
with check (
  bucket_id='food-donation-images' and exists (
    select 1 from public.food_donations d where d.id::text=(storage.foldername(name))[1]
      and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.has_org_role(d.donor_organization_id,array['owner','manager']::public.membership_role[])))
  )
);
drop policy if exists "donors manage donation images" on storage.objects;
create policy "donors manage donation images" on storage.objects for delete to authenticated
using (
  bucket_id='food-donation-images' and exists (
    select 1 from public.food_donations d where d.id::text=(storage.foldername(name))[1]
      and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.has_org_role(d.donor_organization_id,array['owner','manager']::public.membership_role[])) or public.is_admin())
  )
);

-- Atomic single-winner reservation. Competing NGO requests serialize on the donation row.
create or replace function public.reserve_food_donation(
  p_donation_id uuid,
  p_ngo_organization_id uuid default null,
  p_quantity_requested numeric default null
) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.food_donations%rowtype; claim_id uuid; actor_role public.app_role;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  select role into actor_role from public.profiles where id=auth.uid() and is_active;
  if actor_role is distinct from 'ngo' then raise exception 'only active NGO accounts can reserve food' using errcode='42501'; end if;
  if p_ngo_organization_id is null or not exists (
    select 1 from public.organizations o where o.id=p_ngo_organization_id and o.type='ngo'
      and o.verification_status='approved' and public.is_org_member(o.id)
  ) then raise exception 'verified NGO membership required' using errcode='42501'; end if;

  select * into d from public.food_donations where id=p_donation_id for update;
  if not found then raise exception 'donation not found'; end if;
  if d.workflow_status <> 'available' or d.status <> 'available' then raise exception 'donation is no longer available'; end if;
  if d.available_until <= now() or (d.best_before is not null and d.best_before <= now()) then
    update public.food_donations set workflow_status='expired', status='expired' where id=d.id;
    insert into public.donation_events(donation_id,actor_id,event_type,details)
      values(d.id,auth.uid(),'expired',jsonb_build_object('reason','pickup deadline or best-before passed'));
    raise exception 'donation has expired';
  end if;
  if not d.safety_declaration or d.prepared_at is null or d.packaging_condition is null then
    raise exception 'food safety declaration is incomplete';
  end if;

  insert into public.donation_claims(donation_id,ngo_user_id,ngo_organization_id,quantity_requested,status)
    values(d.id,auth.uid(),p_ngo_organization_id,p_quantity_requested,'pending') returning id into claim_id;
  update public.food_donations set status='reserved',workflow_status='reserved',updated_at=now() where id=d.id;
  insert into public.donation_events(donation_id,actor_id,event_type,details)
    values(d.id,auth.uid(),'reserved',jsonb_build_object('claim_id',claim_id,'ngo_organization_id',p_ngo_organization_id));
  return claim_id;
end $$;
revoke all on function public.reserve_food_donation(uuid,uuid,numeric) from public,anon;
grant execute on function public.reserve_food_donation(uuid,uuid,numeric) to authenticated;
-- Remove direct inserts so all claims pass through the atomic RPC.
revoke insert on public.donation_claims from authenticated;

-- Controlled workflow transitions. The function checks actor participation and records every event.
create or replace function public.transition_food_donation(p_donation_id uuid,p_next_status text,p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.food_donations%rowtype; current_status text; allowed boolean:=false;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  select * into d from public.food_donations where id=p_donation_id for update;
  if not found then raise exception 'donation not found'; end if;
  current_status:=d.workflow_status;
  if p_next_status not in ('accepted','volunteer_assigned','picked_up','delivered','completed','cancelled','rejected') then
    raise exception 'invalid target status';
  end if;
  if public.is_admin() then allowed:=true;
  elsif auth.uid()=d.donor_user_id and p_next_status in ('cancelled','rejected') and current_status in ('draft','available','reserved') then allowed:=true;
  elsif exists(select 1 from public.donation_claims c where c.donation_id=d.id and c.ngo_user_id=auth.uid() and c.status in ('pending','approved'))
    and p_next_status='cancelled' and current_status in ('reserved','accepted') then allowed:=true;
  elsif exists(select 1 from public.delivery_assignments a join public.volunteers v on v.id=a.volunteer_id join public.donation_claims c on c.id=a.claim_id where c.donation_id=d.id and v.user_id=auth.uid())
    and ((current_status='volunteer_assigned' and p_next_status='picked_up') or (current_status='picked_up' and p_next_status='delivered')) then allowed:=true;
  elsif current_status='delivered' and p_next_status='completed' and (auth.uid()=d.donor_user_id or exists(select 1 from public.donation_claims c where c.donation_id=d.id and c.ngo_user_id=auth.uid())) then allowed:=true;
  end if;
  if not allowed then raise exception 'actor is not allowed to perform this transition' using errcode='42501'; end if;
  if not (
    (current_status='reserved' and p_next_status in ('accepted','cancelled','rejected')) or
    (current_status='accepted' and p_next_status in ('volunteer_assigned','cancelled')) or
    (current_status='volunteer_assigned' and p_next_status='picked_up') or
    (current_status='picked_up' and p_next_status='delivered') or
    (current_status='delivered' and p_next_status='completed') or
    (current_status in ('draft','available') and p_next_status='cancelled')
  ) then raise exception 'invalid donation status transition: % -> %',current_status,p_next_status; end if;
  update public.food_donations set workflow_status=p_next_status,
    status=case when p_next_status='cancelled' then 'cancelled'::public.donation_status
                when p_next_status='picked_up' then 'picked_up'::public.donation_status
                when p_next_status='delivered' then 'delivered'::public.donation_status
                when p_next_status='rejected' then 'cancelled'::public.donation_status
                else status end,
    updated_at=now() where id=d.id;
  insert into public.donation_events(donation_id,actor_id,event_type,details)
    values(d.id,auth.uid(),p_next_status,coalesce(p_details,'{}'::jsonb));
end $$;
revoke all on function public.transition_food_donation(uuid,text,jsonb) from public,anon;
grant execute on function public.transition_food_donation(uuid,text,jsonb) to authenticated;

-- Keep legacy donor approval actions synchronized with the new lifecycle.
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
    update public.food_donations set workflow_status=next_stage,updated_at=now()
      where id=new.donation_id and workflow_status in ('reserved','accepted','delivered');
    insert into public.donation_events(donation_id,actor_id,event_type,details)
      values(new.donation_id,auth.uid(),'claim_'||new.status::text,jsonb_build_object('claim_id',new.id));
  end if;
  return new;
end $$;
drop trigger if exists sync_claim_workflow_status on public.donation_claims;
create trigger sync_claim_workflow_status after update of status on public.donation_claims
for each row execute function public.sync_claim_workflow_status();