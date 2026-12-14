-- MealMitra Phase 5 + Phase 6 extension
-- Apply after 20261210000300_workflow_admin_tools.sql.
-- This migration extends existing tables; it does not recreate the donation workflow.

alter table public.organizations
  add column if not exists is_active boolean not null default true,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists collection_capacity numeric(12,2) not null default 0
    check (collection_capacity >= 0),
  add column if not exists capacity_unit text not null default 'servings',
  add column if not exists accepted_categories text[] not null default '{}',
  add column if not exists dietary_preferences text[] not null default '{}',
  add column if not exists pickup_availability jsonb not null default '{"always":true}'::jsonb;

alter table public.donation_claims
  add column if not exists quantity_unit text;

alter table public.volunteers
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists service_radius_km numeric(8,2) not null default 15
    check (service_radius_km > 0),
  add column if not exists transport_capacity numeric(12,2),
  add column if not exists transport_capacity_unit text,
  add column if not exists phone text;

create table if not exists public.matching_config (
  id boolean primary key default true check (id),
  distance_weight numeric(5,4) not null default 0.30 check (distance_weight between 0 and 1),
  capacity_weight numeric(5,4) not null default 0.25 check (capacity_weight between 0 and 1),
  pickup_weight numeric(5,4) not null default 0.25 check (pickup_weight between 0 and 1),
  preference_weight numeric(5,4) not null default 0.20 check (preference_weight between 0 and 1),
  max_distance_km numeric(8,2) not null default 50 check (max_distance_km > 0),
  updated_at timestamptz not null default now(),
  check (distance_weight + capacity_weight + pickup_weight + preference_weight = 1)
);
insert into public.matching_config(id) values (true) on conflict (id) do nothing;
alter table public.matching_config enable row level security;
drop policy if exists "matching config readable by authenticated" on public.matching_config;
create policy "matching config readable by authenticated"
  on public.matching_config for select to authenticated using (true);
drop policy if exists "admins manage matching config" on public.matching_config;
create policy "admins manage matching config"
  on public.matching_config for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.mealmitra_distance_km(
  p_lat1 double precision, p_lon1 double precision,
  p_lat2 double precision, p_lon2 double precision
) returns double precision
language sql immutable
as $$
  select case
    when p_lat1 is null or p_lon1 is null or p_lat2 is null or p_lon2 is null then null
    else 6371 * 2 * asin(sqrt(
      power(sin(radians(p_lat2-p_lat1)/2),2) +
      cos(radians(p_lat1))*cos(radians(p_lat2))*
      power(sin(radians(p_lon2-p_lon1)/2),2)
    ))
  end
$$;

-- A pickup schedule is either {"always":true}, or
-- {"days":[1,2,3,4,5,6,7],"start":"08:00","end":"20:00","timezone":"Asia/Kolkata"}.
create or replace function public.ngo_can_pickup_in_window(
  p_schedule jsonb, p_from timestamptz, p_until timestamptz
) returns boolean
language plpgsql stable
as $$
declare
  tz text := coalesce(p_schedule->>'timezone','Asia/Kolkata');
  start_time time;
  end_time time;
  local_from timestamp;
  local_until timestamp;
  day_row record;
  slot_start timestamp;
  slot_end timestamp;
begin
  if p_until <= now() or p_until <= p_from then return false; end if;
  if coalesce((p_schedule->>'always')::boolean,false) then return true; end if;
  if jsonb_typeof(p_schedule->'days') <> 'array'
     or p_schedule->>'start' is null or p_schedule->>'end' is null then
    return false;
  end if;

  start_time := (p_schedule->>'start')::time;
  end_time := (p_schedule->>'end')::time;
  local_from := greatest(p_from,now()) at time zone tz;
  local_until := p_until at time zone tz;

  for day_row in
    select generate_series(local_from::date,local_until::date,interval '1 day')::date as day_value
  loop
    if exists (
      select 1 from jsonb_array_elements_text(p_schedule->'days') d
      where d::integer = extract(isodow from day_row.day_value)::integer
    ) then
      slot_start := day_row.day_value + start_time;
      slot_end := day_row.day_value + end_time;
      if end_time <= start_time then slot_end := slot_end + interval '1 day'; end if;
      if slot_end >= local_from and slot_start <= local_until then return true; end if;
    end if;
  end loop;
  return false;
exception when others then
  return false;
end $$;

-- Returns only eligible NGOs. Donors can see recommendations for their own donation;
-- eligible NGO members can use it while browsing the same available donation.
create or replace function public.recommend_eligible_ngos(p_donation_id uuid)
returns table (
  organization_id uuid,
  organization_name text,
  location text,
  latitude double precision,
  longitude double precision,
  distance_km double precision,
  collection_capacity numeric,
  capacity_unit text,
  pickup_available boolean,
  matching_score numeric,
  explanation text,
  accepted_categories text[],
  dietary_preferences text[]
)
language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  d public.food_donations%rowtype;
  cfg public.matching_config%rowtype;
  actor_role public.app_role;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;

  select * into d from public.food_donations where id=p_donation_id;
  if not found then raise exception 'donation not found'; end if;

  select role into actor_role from public.profiles
  where id=auth.uid() and is_active=true;
  if actor_role is null then raise exception 'active account required' using errcode='42501'; end if;

  if not (
    public.is_admin()
    or d.donor_user_id=auth.uid()
    or (
      actor_role='ngo' and d.workflow_status='available'
      and exists (
        select 1 from public.organization_members om
        join public.organizations o on o.id=om.organization_id
        where om.user_id=auth.uid() and o.type='ngo'
          and o.is_active and o.verification_status='approved'
      )
    )
  ) then raise exception 'not authorized to view recommendations' using errcode='42501'; end if;

  if d.workflow_status <> 'available' or d.status <> 'available'
     or d.available_from > now() or d.available_until <= now()
     or (d.best_before is not null and d.best_before <= now())
     or not coalesce(d.safety_declaration,false)
     or d.prepared_at is null or d.packaging_condition is null then
    return;
  end if;

  select * into cfg from public.matching_config where id=true;
  if not found then
    cfg.distance_weight:=0.30; cfg.capacity_weight:=0.25;
    cfg.pickup_weight:=0.25; cfg.preference_weight:=0.20;
    cfg.max_distance_km:=50;
  end if;

  return query
  with eligible as (
    select
      o.id, o.name, coalesce(ci.name || ', ' || ci.state,'Location not provided') as address,
      round(o.latitude::numeric,3)::double precision as latitude,
      round(o.longitude::numeric,3)::double precision as longitude,
      o.collection_capacity, o.capacity_unit, o.accepted_categories,
      o.dietary_preferences, o.pickup_availability,
      public.mealmitra_distance_km(d.pickup_latitude,d.pickup_longitude,o.latitude,o.longitude) as km,
      public.ngo_can_pickup_in_window(o.pickup_availability,d.available_from,d.available_until) as can_pickup,
      case
        when cardinality(o.accepted_categories)=0 then 100::numeric
        when d.category = any(o.accepted_categories) then 100::numeric
        else 0::numeric
      end as category_score,
      case
        when cardinality(o.dietary_preferences)=0 then 100::numeric
        when d.dietary_type = any(o.dietary_preferences) then 100::numeric
        else 0::numeric
      end as diet_score
    from public.organizations o
    left join public.cities ci on ci.id=o.city_id
    where o.type='ngo'
      and o.is_active=true
      and o.verification_status='approved'
      and o.collection_capacity > 0
      and exists (
        select 1 from public.organization_members om
        join public.profiles p on p.id=om.user_id
        where om.organization_id=o.id and p.is_active=true and p.role='ngo'
      )
      and (
        d.pickup_latitude is null or d.pickup_longitude is null
        or o.latitude is null or o.longitude is null
        or public.mealmitra_distance_km(d.pickup_latitude,d.pickup_longitude,o.latitude,o.longitude) <= cfg.max_distance_km
      )
  ),
  scored as (
    select e.*,
      case when e.km is null then 50::numeric
        else greatest(0,100*(1-(e.km/cfg.max_distance_km)))::numeric end as dist_score,
      (case when d.estimated_servings is not null and lower(e.capacity_unit)='servings'
        then least(100,(e.collection_capacity/greatest(d.estimated_servings,1))*100)
        else 50::numeric end)::numeric as cap_score,
      (case when e.can_pickup then 100 else 0 end)::numeric *
        least(1,greatest(0,extract(epoch from (d.available_until-now()))/86400)) as pickup_score,
      ((e.category_score+e.diet_score)/2)::numeric as pref_score
    from eligible e
  )
  select
    s.id, s.name, coalesce(s.address,'Location not provided'), s.latitude, s.longitude, s.km,
    s.collection_capacity, s.capacity_unit, s.can_pickup,
    round((
      s.dist_score*cfg.distance_weight +
      s.cap_score*cfg.capacity_weight +
      s.pickup_score*cfg.pickup_weight +
      s.pref_score*cfg.preference_weight
    ),2),
    concat_ws(';',
      case when s.km is null then 'Distance unavailable; confirm location manually'
           else format('Approximately %s km away',round(s.km::numeric,1)) end,
      format('Collection capacity: %s %s',s.collection_capacity,s.capacity_unit),
      case when s.can_pickup then 'Pickup schedule matches the collection window'
           else 'Pickup schedule does not match' end,
      case when s.category_score=100 then 'Food category is accepted'
           else 'Food category is outside stated preferences' end,
      case when s.diet_score=100 then 'Dietary preference is compatible'
           else 'Dietary preference is outside stated preferences' end
    ),
    s.accepted_categories, s.dietary_preferences
  from scored s
  order by 10 desc, s.km asc nulls last, s.name;
end $$;
revoke all on function public.recommend_eligible_ngos(uuid) from public,anon;
grant execute on function public.recommend_eligible_ngos(uuid) to authenticated;

-- The legacy reservation RPC did not enforce a quantity unit; disable it so all NGO claims use the checked function.
revoke all on function public.reserve_food_donation(uuid,uuid,numeric) from public,anon,authenticated;

-- Atomic NGO claim. Quantity is checked against donation_items in the exact same unit.
create or replace function public.claim_food_donation(
  p_donation_id uuid, p_ngo_organization_id uuid,
  p_quantity_requested numeric, p_quantity_unit text
) returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  d public.food_donations%rowtype;
  claim_id uuid;
  available_qty numeric;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='ngo' and p.is_active) then
    raise exception 'active NGO account required' using errcode='42501';
  end if;
  if p_quantity_requested is null or p_quantity_requested<=0 or nullif(trim(p_quantity_unit),'') is null then
    raise exception 'enter a positive quantity and unit';
  end if;
  if not exists(
    select 1 from public.organizations o
    join public.organization_members om on om.organization_id=o.id
    where o.id=p_ngo_organization_id and o.type='ngo'
      and o.is_active and o.verification_status='approved'
      and om.user_id=auth.uid()
      and (lower(o.capacity_unit)=lower(p_quantity_unit) and o.collection_capacity>=p_quantity_requested)
  ) then raise exception 'active verified NGO membership and sufficient collection capacity required' using errcode='42501'; end if;

  select * into d from public.food_donations where id=p_donation_id for update;
  if not found then raise exception 'donation not found'; end if;
  if not public.ngo_can_pickup_in_window((select pickup_availability from public.organizations where id=p_ngo_organization_id),d.available_from,d.available_until) then
    raise exception 'NGO pickup availability does not overlap the collection window';
  end if;
  if d.workflow_status<>'available' or d.status<>'available' then raise exception 'donation is no longer available'; end if;
  if d.available_from>now() or d.available_until<=now() then raise exception 'outside the collection window'; end if;
  if d.best_before is not null and d.best_before<=now() then raise exception 'food has passed its best-before time'; end if;
  if not coalesce(d.safety_declaration,false) or d.prepared_at is null or d.packaging_condition is null then
    raise exception 'food safety eligibility checks failed';
  end if;

  select coalesce(sum(i.quantity),0) into available_qty
  from public.donation_items i
  where i.donation_id=d.id and lower(i.unit)=lower(p_quantity_unit);
  if available_qty < p_quantity_requested then
    raise exception 'requested quantity exceeds available quantity (% % available)',available_qty,p_quantity_unit;
  end if;

  insert into public.donation_claims(
    donation_id,ngo_user_id,ngo_organization_id,quantity_requested,quantity_unit,status
  ) values (
    d.id,auth.uid(),p_ngo_organization_id,p_quantity_requested,trim(p_quantity_unit),'pending'
  ) returning id into claim_id;

  update public.food_donations
  set status='reserved',workflow_status='reserved',updated_at=now()
  where id=d.id;

  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(d.id,auth.uid(),'ngo_claimed',jsonb_build_object(
    'claim_id',claim_id,'organization_id',p_ngo_organization_id,
    'quantity',p_quantity_requested,'unit',p_quantity_unit
  ));
  return claim_id;
end $$;
revoke all on function public.claim_food_donation(uuid,uuid,numeric,text) from public,anon;
grant execute on function public.claim_food_donation(uuid,uuid,numeric,text) to authenticated;

-- Donor may directly select an eligible NGO from recommendations. This creates an
-- approved claim for a real member; it does not impersonate that member's session.
create or replace function public.donor_select_ngo(
  p_donation_id uuid,p_ngo_organization_id uuid,
  p_quantity_requested numeric,p_quantity_unit text
) returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  d public.food_donations%rowtype;
  new_claim_id uuid;
  qty numeric;
  selected_ngo_user uuid;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and role='donor' and is_active) then
    raise exception 'active donor account required' using errcode='42501';
  end if;
  if p_quantity_requested is null or p_quantity_requested<=0 or nullif(trim(p_quantity_unit),'') is null then
    raise exception 'enter a positive quantity and unit';
  end if;

  select * into d from public.food_donations where id=p_donation_id for update;
  if not found or d.donor_user_id<>auth.uid() then
    raise exception 'only the donation owner can select an NGO' using errcode='42501';
  end if;
  if d.workflow_status<>'available' or d.status<>'available'
     or d.available_from>now() or d.available_until<=now() then
    raise exception 'donation is not currently claimable';
  end if;
  if (d.best_before is not null and d.best_before<=now())
     or not coalesce(d.safety_declaration,false)
     or d.prepared_at is null or d.packaging_condition is null then
    raise exception 'food safety eligibility checks failed';
  end if;

  select om.user_id into selected_ngo_user
  from public.organizations o
  join public.organization_members om on om.organization_id=o.id
  join public.profiles p on p.id=om.user_id
  where o.id=p_ngo_organization_id and o.type='ngo'
    and o.is_active and o.verification_status='approved'
    and p.role='ngo' and p.is_active
    and lower(o.capacity_unit)=lower(p_quantity_unit)
    and o.collection_capacity>=p_quantity_requested
    and public.ngo_can_pickup_in_window(o.pickup_availability,d.available_from,d.available_until)
  order by case om.role when 'owner' then 1 when 'manager' then 2 else 3 end
  limit 1;
  if selected_ngo_user is null then
    raise exception 'selected NGO is not eligible or collection capacity / pickup availability is insufficient' using errcode='42501';
  end if;

  select coalesce(sum(quantity),0) into qty
  from public.donation_items
  where donation_id=d.id and lower(unit)=lower(p_quantity_unit);
  if qty<p_quantity_requested then
    raise exception 'requested quantity exceeds available quantity';
  end if;

  insert into public.donation_claims(
    donation_id,ngo_user_id,ngo_organization_id,quantity_requested,quantity_unit,status,decision_at
  ) values (
    d.id,selected_ngo_user,p_ngo_organization_id,p_quantity_requested,trim(p_quantity_unit),'approved',now()
  ) returning id into new_claim_id;

  update public.food_donations
  set status='reserved',workflow_status='accepted',updated_at=now()
  where id=d.id;
  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(d.id,auth.uid(),'donor_selected_ngo',jsonb_build_object(
    'claim_id',new_claim_id,'organization_id',p_ngo_organization_id
  ));
  return new_claim_id;
end $$;
revoke all on function public.donor_select_ngo(uuid,uuid,numeric,text) from public,anon;
grant execute on function public.donor_select_ngo(uuid,uuid,numeric,text) to authenticated;

-- QR tokens are random, short-lived, one-use secrets. Only a hash is stored.
create table if not exists public.delivery_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  stage text not null check(stage in ('pickup','delivery')),
  token_hash text not null unique,
  issued_by uuid not null references public.profiles(id),
  expires_at timestamptz not null default (now()+interval '15 minutes'),
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.delivery_qr_tokens enable row level security;
revoke all on public.delivery_qr_tokens from anon,authenticated;

create or replace function public.issue_delivery_qr(p_assignment_id uuid,p_stage text)
returns text
language plpgsql security definer set search_path=public,pg_temp
as $$
declare a public.delivery_assignments%rowtype; c public.donation_claims%rowtype;
  d public.food_donations%rowtype; raw_token text;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and is_active) then raise exception 'active account required' using errcode='42501'; end if;
  if p_stage not in ('pickup','delivery') then raise exception 'invalid QR stage'; end if;
  select * into a from public.delivery_assignments where id=p_assignment_id;
  if not found then raise exception 'assignment not found'; end if;
  select * into c from public.donation_claims where id=a.claim_id;
  select * into d from public.food_donations where id=c.donation_id;

  if not (
    auth.uid()=d.donor_user_id
    or auth.uid()=c.ngo_user_id
    or exists(select 1 from public.organization_members om where om.organization_id=c.ngo_organization_id and om.user_id=auth.uid())
    or public.is_admin()
  ) then raise exception 'only a donor, involved NGO member or administrator can issue a QR' using errcode='42501'; end if;
  if p_stage='delivery' and not (
    auth.uid()=c.ngo_user_id
    or exists(select 1 from public.organization_members om where om.organization_id=c.ngo_organization_id and om.user_id=auth.uid())
    or public.is_admin()
  ) then raise exception 'only the receiving NGO can issue the delivery QR' using errcode='42501'; end if;
  if (p_stage='pickup' and a.status<>'accepted')
     or (p_stage='delivery' and a.status<>'picked_up') then
    raise exception 'assignment is not at the required QR stage';
  end if;

  raw_token := encode(gen_random_bytes(32),'hex');
  insert into public.delivery_qr_tokens(assignment_id,stage,token_hash,issued_by,expires_at)
  values(a.id,p_stage,encode(digest(raw_token,'sha256'),'hex'),auth.uid(),now()+interval '15 minutes');
  return raw_token;
end $$;
revoke all on function public.issue_delivery_qr(uuid,text) from public,anon;
grant execute on function public.issue_delivery_qr(uuid,text) to authenticated;

-- A QR scan alone is not authorization: the authenticated scanner must own the
-- volunteer assignment, and the database checks stage, expiry and one-time use.
create or replace function public.verify_delivery_qr(p_token text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp
as $$
declare t public.delivery_qr_tokens%rowtype; a public.delivery_assignments%rowtype;
  v public.volunteers%rowtype; c public.donation_claims%rowtype; d public.food_donations%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and role='volunteer' and is_active) then
    raise exception 'active volunteer account required' using errcode='42501';
  end if;
  select * into t from public.delivery_qr_tokens
  where token_hash=encode(digest(p_token,'sha256'),'hex')
  for update;
  if not found or t.used_at is not null or t.expires_at<=now() then
    raise exception 'QR code is invalid, expired or already used' using errcode='42501';
  end if;
  select * into a from public.delivery_assignments where id=t.assignment_id for update;
  select * into v from public.volunteers where id=a.volunteer_id;
  if not found or v.user_id<>auth.uid() then raise exception 'this QR is not assigned to your volunteer account' using errcode='42501'; end if;
  select * into c from public.donation_claims where id=a.claim_id;
  select * into d from public.food_donations where id=c.donation_id for update;

  if t.stage='pickup' and a.status='accepted'
     and d.workflow_status in ('accepted','volunteer_assigned','reserved')
     and d.available_until>now() and (d.best_before is null or d.best_before>now()) then
    update public.delivery_assignments set status='picked_up',pickup_at=now() where id=a.id;
    update public.food_donations set status='picked_up',workflow_status='picked_up',updated_at=now() where id=d.id;
    insert into public.donation_events(donation_id,actor_id,event_type,details)
    values(d.id,auth.uid(),'qr_pickup_verified',jsonb_build_object('assignment_id',a.id));
  elsif t.stage='delivery' and a.status='picked_up' and d.workflow_status='picked_up' then
    update public.delivery_assignments set status='delivered',delivered_at=now() where id=a.id;
    update public.food_donations set status='delivered',workflow_status='delivered',updated_at=now() where id=d.id;
    update public.volunteers set is_available=true where id=v.id;
    insert into public.donation_events(donation_id,actor_id,event_type,details)
    values(d.id,auth.uid(),'qr_delivery_verified',jsonb_build_object('assignment_id',a.id));
  else
    raise exception 'QR stage does not match the current delivery status';
  end if;

  update public.delivery_qr_tokens set used_at=now() where id=t.id and used_at is null;
  return jsonb_build_object('success',true,'stage',t.stage,'assignment_id',a.id,'donation_id',d.id);
end $$;
revoke all on function public.verify_delivery_qr(text) from public,anon;
grant execute on function public.verify_delivery_qr(text) to authenticated;

-- Volunteer acceptance remains a separate authorized action; pickup and delivery
-- completion are exclusively performed by verify_delivery_qr().
create or replace function public.volunteer_accept_assignment(p_assignment_id uuid)
returns void
language plpgsql security definer set search_path=public,pg_temp
as $$
declare a public.delivery_assignments%rowtype; v public.volunteers%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and role='volunteer' and is_active) then
    raise exception 'active volunteer account required' using errcode='42501';
  end if;
  select * into a from public.delivery_assignments where id=p_assignment_id for update;
  if not found then raise exception 'assignment not found'; end if;
  select * into v from public.volunteers where id=a.volunteer_id;
  if not found or v.user_id<>auth.uid() then raise exception 'assignment does not belong to your volunteer profile' using errcode='42501'; end if;
  if a.status<>'assigned' then raise exception 'assignment is not awaiting acceptance'; end if;
  update public.delivery_assignments set status='accepted' where id=a.id;
  insert into public.donation_events(donation_id,actor_id,event_type,details)
  select c.donation_id,auth.uid(),'volunteer_accepted',jsonb_build_object('assignment_id',a.id)
  from public.donation_claims c where c.id=a.claim_id;
end $$;
revoke all on function public.volunteer_accept_assignment(uuid) from public,anon;
grant execute on function public.volunteer_accept_assignment(uuid) to authenticated;

-- Remove direct table updates that previously allowed volunteers to bypass QR verification.
revoke update on public.delivery_assignments from authenticated;
grant update(notes) on public.delivery_assignments to authenticated;

-- Remove the old two-argument RPC because it allowed pickup/delivery without a QR scan.
revoke execute on function public.volunteer_update_assignment(uuid,text) from public,anon,authenticated;


-- Assigned volunteers may read only the event history for their own delivery.
drop policy if exists "assigned volunteers read donation events" on public.donation_events;
create policy "assigned volunteers read donation events"
on public.donation_events for select to authenticated
using (
  exists (
    select 1 from public.delivery_assignments a
    join public.volunteers v on v.id=a.volunteer_id
    join public.donation_claims c on c.id=a.claim_id
    where c.donation_id=donation_events.donation_id
      and v.user_id=auth.uid()
  )
);


-- Route details are returned only to parties involved in the assigned delivery.
create or replace function public.get_assignment_route_details(p_assignment_id uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp
as $$
declare a public.delivery_assignments%rowtype; c public.donation_claims%rowtype;
  d public.food_donations%rowtype; o public.organizations%rowtype; v public.volunteers%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid() and is_active) then raise exception 'active account required' using errcode='42501'; end if;
  select * into a from public.delivery_assignments where id=p_assignment_id;
  if not found then raise exception 'assignment not found'; end if;
  select * into c from public.donation_claims where id=a.claim_id;
  select * into d from public.food_donations where id=c.donation_id;
  select * into o from public.organizations where id=c.ngo_organization_id;
  select * into v from public.volunteers where id=a.volunteer_id;

  if not (
    public.is_admin() or auth.uid()=d.donor_user_id or auth.uid()=c.ngo_user_id
    or (c.ngo_organization_id is not null and public.is_org_member(c.ngo_organization_id))
    or v.user_id=auth.uid()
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
end $$;
revoke all on function public.get_assignment_route_details(uuid) from public,anon;
grant execute on function public.get_assignment_route_details(uuid) to authenticated;


-- Available donations are discoverable through a safe RPC, not by exposing full
-- food_donations rows (which include exact pickup addresses).
drop policy if exists "donations public available or owner member" on public.food_donations;
create policy "donations visible to involved parties"
on public.food_donations for select to authenticated
using (
  donor_user_id=auth.uid()
  or (donor_organization_id is not null and public.is_org_member(donor_organization_id))
  or public.is_admin()
  or exists (
    select 1 from public.donation_claims c
    where c.donation_id=food_donations.id
      and c.ngo_user_id=auth.uid()
      and c.status in ('approved','fulfilled')
  )
  or exists (
    select 1 from public.delivery_assignments a
    join public.volunteers v on v.id=a.volunteer_id
    join public.donation_claims c on c.id=a.claim_id
    where c.donation_id=food_donations.id and v.user_id=auth.uid()
  )
);

create or replace function public.list_available_donations()
returns table (
  id uuid,
  title text,
  description text,
  category text,
  dietary_type text,
  estimated_servings integer,
  allergens text[],
  prepared_at timestamptz,
  best_before timestamptz,
  storage_requirements text,
  packaging_condition text,
  available_from timestamptz,
  available_until timestamptz,
  workflow_status text,
  pickup_latitude double precision,
  pickup_longitude double precision,
  donation_items jsonb
)
language plpgsql security definer set search_path=public,pg_temp
as $$
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles p where p.id=auth.uid() and p.role='ngo' and p.is_active
  ) or not exists(
    select 1 from public.organization_members om
    join public.organizations o on o.id=om.organization_id
    where om.user_id=auth.uid() and o.type='ngo' and o.is_active and o.verification_status='approved'
  ) then
    raise exception 'active verified NGO membership required' using errcode='42501';
  end if;

  return query
  select d.id,d.title,d.description,d.category,d.dietary_type,d.estimated_servings,
    d.allergens,d.prepared_at,d.best_before,d.storage_requirements,d.packaging_condition,
    d.available_from,d.available_until,d.workflow_status,
    round(d.pickup_latitude::numeric,3)::double precision,
    round(d.pickup_longitude::numeric,3)::double precision,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_name',i.item_name,'quantity',i.quantity,'unit',i.unit,
        'category',i.category,'dietary_type',i.dietary_type
      ) order by i.created_at)
      from public.donation_items i where i.donation_id=d.id
    ),'[]'::jsonb)
  from public.food_donations d
  where d.status='available' and d.workflow_status='available'
    and d.available_from<=now() and d.available_until>now()
    and (d.best_before is null or d.best_before>now())
    and d.safety_declaration=true and d.prepared_at is not null
    and d.packaging_condition is not null
  order by d.available_until asc;
end $$;
revoke all on function public.list_available_donations() from public,anon;
grant execute on function public.list_available_donations() to authenticated;
