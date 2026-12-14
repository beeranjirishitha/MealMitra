-- MealMitra integrated workflows: recurring donations, delivery checks,
-- notification channel preferences and a server-only delivery outbox.

alter table public.user_preferences
  add column if not exists notification_email_enabled boolean not null default true,
  add column if not exists notification_whatsapp_enabled boolean not null default false,
  add column if not exists notification_pickup_reminders boolean not null default true,
  add column if not exists notification_emergency_alerts boolean not null default true,
  add column if not exists whatsapp_opt_in_at timestamptz;

create table if not exists public.recurring_donation_schedules (
  id uuid primary key default gen_random_uuid(),
  donor_user_id uuid not null references public.profiles(id) on delete cascade,
  schedule_name text not null,
  cadence text not null check (cadence in ('daily','weekly','biweekly','monthly')),
  template jsonb not null,
  next_run_at timestamptz not null,
  ends_at timestamptz,
  last_run_at timestamptz,
  last_donation_id uuid references public.food_donations(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > next_run_at),
  check (jsonb_typeof(template) = 'object')
);
create index if not exists recurring_donation_due_idx
  on public.recurring_donation_schedules(next_run_at)
  where is_active = true;

alter table public.recurring_donation_schedules enable row level security;
drop policy if exists "donors manage own recurring schedules" on public.recurring_donation_schedules;
create policy "donors manage own recurring schedules"
  on public.recurring_donation_schedules for all to authenticated
  using (donor_user_id = auth.uid() or public.is_admin())
  with check (donor_user_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.recurring_donation_schedules to authenticated;

create table if not exists public.delivery_safety_checks (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  stage text not null check (stage in ('collection','handover')),
  checked_by uuid not null references public.profiles(id),
  packaging_intact boolean not null,
  food_contained boolean not null,
  temperature_recorded boolean not null default false,
  hygiene_confirmed boolean not null,
  notes text,
  passed boolean generated always as (packaging_intact and food_contained and hygiene_confirmed) stored,
  created_at timestamptz not null default now(),
  unique (assignment_id, stage)
);
create index if not exists delivery_safety_checks_assignment_idx
  on public.delivery_safety_checks(assignment_id, created_at desc);

alter table public.delivery_safety_checks enable row level security;
drop policy if exists "delivery safety parties read" on public.delivery_safety_checks;
create policy "delivery safety parties read"
  on public.delivery_safety_checks for select to authenticated
  using (
    public.is_admin()
    or checked_by = auth.uid()
    or exists (
      select 1 from public.delivery_assignments a
      join public.volunteers v on v.id = a.volunteer_id
      where a.id = assignment_id and v.user_id = auth.uid()
    )
    or exists (
      select 1 from public.delivery_assignments a
      join public.donation_claims c on c.id = a.claim_id
      join public.food_donations d on d.id = c.donation_id
      where a.id = assignment_id and (c.ngo_user_id = auth.uid() or d.donor_user_id = auth.uid())
    )
  );
revoke all on public.delivery_safety_checks from anon, authenticated;
grant select on public.delivery_safety_checks to authenticated;

create or replace function public.record_delivery_safety_check(
  p_assignment_id uuid,
  p_stage text,
  p_packaging_intact boolean,
  p_food_contained boolean,
  p_temperature_recorded boolean,
  p_hygiene_confirmed boolean,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_assignment public.delivery_assignments%rowtype;
  v_volunteer public.volunteers%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_stage not in ('collection','handover') then
    raise exception 'Invalid safety check stage';
  end if;
  select * into v_assignment from public.delivery_assignments
    where id = p_assignment_id for update;
  if not found then raise exception 'Assignment not found'; end if;
  select * into v_volunteer from public.volunteers
    where id = v_assignment.volunteer_id and user_id = auth.uid();
  if not found then raise exception 'Only the assigned volunteer can submit this check' using errcode = '42501'; end if;
  if (p_stage = 'collection' and v_assignment.status <> 'accepted')
    or (p_stage = 'handover' and v_assignment.status <> 'picked_up') then
    raise exception 'The assignment is not at the required workflow stage';
  end if;
  -- Persist failed observations too. The generated `passed` value is false
  -- when any required check is false, and the status-transition trigger blocks
  -- QR completion until a passing check is recorded.
  insert into public.delivery_safety_checks(
    assignment_id, stage, checked_by, packaging_intact, food_contained,
    temperature_recorded, hygiene_confirmed, notes
  ) values (
    p_assignment_id, p_stage, auth.uid(), p_packaging_intact, p_food_contained,
    coalesce(p_temperature_recorded,false), p_hygiene_confirmed, nullif(trim(p_notes),'')
  ) on conflict (assignment_id, stage) do update set
    checked_by = excluded.checked_by,
    packaging_intact = excluded.packaging_intact,
    food_contained = excluded.food_contained,
    temperature_recorded = excluded.temperature_recorded,
    hygiene_confirmed = excluded.hygiene_confirmed,
    notes = excluded.notes,
    created_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.record_delivery_safety_check(uuid,text,boolean,boolean,boolean,boolean,text) from public, anon;
grant execute on function public.record_delivery_safety_check(uuid,text,boolean,boolean,boolean,boolean,text) to authenticated;

-- Outbox is deliberately inaccessible to browser clients. A trusted Edge Function
-- using the service role claims queued messages and updates their delivery status.
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('email','whatsapp')),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','skipped')),
  attempts integer not null default 0,
  last_error text,
  provider_message_id text,
  available_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(notification_id, channel)
);
create index if not exists notification_outbox_pending_idx
  on public.notification_outbox(available_at, created_at)
  where status in ('pending','failed');
alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from anon, authenticated;

create or replace function public.enqueue_notification_delivery()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare p public.user_preferences%rowtype;
begin
  select * into p from public.user_preferences where user_id = new.user_id;
  if new.category in ('pickup_reminder','delivery_reminder')
    and not coalesce(p.notification_pickup_reminders,true) then
    return new;
  end if;
  if new.category in ('emergency','food_safety_emergency')
    and not coalesce(p.notification_emergency_alerts,true) then
    return new;
  end if;
  if coalesce(p.notification_email_enabled, p.notification_email, true) then
    insert into public.notification_outbox(notification_id,user_id,channel)
    values(new.id,new.user_id,'email') on conflict do nothing;
  end if;
  if coalesce(p.notification_whatsapp_enabled,false)
    and p.whatsapp_opt_in_at is not null then
    insert into public.notification_outbox(notification_id,user_id,channel)
    values(new.id,new.user_id,'whatsapp') on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists notifications_enqueue_delivery on public.notifications;
create trigger notifications_enqueue_delivery
  after insert on public.notifications
  for each row execute function public.enqueue_notification_delivery();

-- A volunteer's completed history is derived from delivery_assignments; no
-- denormalized achievement score is stored or trusted from the client.
create or replace view public.volunteer_delivery_stats
with (security_invoker = true) as
select v.user_id,
       count(a.id) filter (where a.status = 'delivered')::integer as completed_deliveries,
       count(a.id) filter (where a.status in ('assigned','accepted','picked_up'))::integer as active_assignments,
       min(a.delivered_at) filter (where a.status = 'delivered') as first_delivery_at,
       max(a.delivered_at) filter (where a.status = 'delivered') as latest_delivery_at
from public.volunteers v
left join public.delivery_assignments a on a.volunteer_id = v.id
group by v.user_id;
grant select on public.volunteer_delivery_stats to authenticated;

alter table public.recurring_donation_schedules
  add column if not exists source_donation_id uuid references public.food_donations(id) on delete set null;
create index if not exists recurring_donation_source_idx
  on public.recurring_donation_schedules(source_donation_id);

create or replace function public.enforce_delivery_safety_before_transition()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'picked_up' and old.status is distinct from new.status then
    if not exists (select 1 from public.delivery_safety_checks s where s.assignment_id = new.id and s.stage = 'collection' and s.passed) then
      raise exception 'Complete and pass the collection safety checklist before pickup verification';
    end if;
  elsif new.status = 'delivered' and old.status is distinct from new.status then
    if not exists (select 1 from public.delivery_safety_checks s where s.assignment_id = new.id and s.stage = 'handover' and s.passed) then
      raise exception 'Complete and pass the handover safety checklist before delivery verification';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists delivery_assignment_safety_guard on public.delivery_assignments;
create trigger delivery_assignment_safety_guard
  before update of status on public.delivery_assignments
  for each row execute function public.enforce_delivery_safety_before_transition();

create table if not exists public.recurring_donation_runs (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.recurring_donation_schedules(id) on delete cascade,
  scheduled_for timestamptz not null,
  donation_id uuid references public.food_donations(id) on delete set null,
  status text not null default 'processing' check (status in ('processing','draft_created','failed')),
  error_message text,
  created_at timestamptz not null default now(),
  unique(schedule_id, scheduled_for)
);
alter table public.recurring_donation_runs enable row level security;
revoke all on public.recurring_donation_runs from anon, authenticated;

create table if not exists public.notification_reminder_log (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  reminder_type text not null,
  scheduled_window timestamptz not null,
  created_at timestamptz not null default now(),
  unique(assignment_id, reminder_type, scheduled_window)
);
alter table public.notification_reminder_log enable row level security;
revoke all on public.notification_reminder_log from anon, authenticated;

-- Reuse the existing new-report trigger, but classify food-safety and incident
-- reports as emergency channel notifications (without generating duplicates).
create or replace function public.notify_new_report_to_admins()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.notifications(user_id,title,body,category,data)
  select p.id,
    case when new.report_type in ('incident','safety') then 'Emergency safety report submitted' else 'New incident report' end,
    left('A new '||new.report_type||' report was submitted: '||new.subject||' — '||new.description, 1000),
    case when new.report_type in ('incident','safety') then 'emergency' else 'report' end,
    jsonb_build_object('report_id',new.id,'report_type',new.report_type)
  from public.profiles p where p.role = 'administrator' and p.is_active;
  return new;
end;
$$;

create or replace function public.process_recurring_donation_schedule(
  p_schedule_id uuid,
  p_scheduled_for timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s public.recurring_donation_schedules%rowtype;
  source_donation public.food_donations%rowtype;
  new_donation_id uuid;
  next_run timestamptz;
  run_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into s from public.recurring_donation_schedules where id = p_schedule_id for update;
  if not found or not s.is_active or s.next_run_at <> p_scheduled_for or s.next_run_at > now() then
    return null;
  end if;
  if s.source_donation_id is null then raise exception 'recurring schedule has no source donation'; end if;
  select * into source_donation from public.food_donations
    where id = s.source_donation_id and donor_user_id = s.donor_user_id;
  if not found then raise exception 'source donation not found or not owned by schedule creator'; end if;

  insert into public.recurring_donation_runs(schedule_id,scheduled_for,status)
  values(s.id,s.next_run_at,'processing')
  on conflict(schedule_id,scheduled_for) do nothing
  returning id into run_id;
  if run_id is null then return null; end if;

  insert into public.food_donations(
    donor_user_id,donor_organization_id,city_id,title,description,pickup_address,pickup_instructions,
    available_from,available_until,status,image_path,category,dietary_type,estimated_servings,allergens,
    prepared_at,best_before,storage_requirements,packaging_condition,safety_declaration,image_paths,
    pickup_latitude,pickup_longitude,workflow_status
  ) values (
    s.donor_user_id,source_donation.donor_organization_id,source_donation.city_id,source_donation.title,
    source_donation.description,source_donation.pickup_address,source_donation.pickup_instructions,
    now()+interval '1 hour',now()+interval '4 hours','draft',null,source_donation.category,
    source_donation.dietary_type,source_donation.estimated_servings,source_donation.allergens,null,null,
    source_donation.storage_requirements,source_donation.packaging_condition,false,'{}'::text[],
    source_donation.pickup_latitude,source_donation.pickup_longitude,'draft'
  ) returning id into new_donation_id;

  insert into public.donation_items(
    donation_id,item_name,quantity,unit,dietary_info,allergen_info,category,estimated_servings,
    allergens,storage_requirements,packaging_condition,dietary_type,prepared_at,best_before
  )
  select new_donation_id,item_name,quantity,unit,dietary_info,allergen_info,category,estimated_servings,
    allergens,storage_requirements,packaging_condition,dietary_type,null,null
  from public.donation_items where donation_id = source_donation.id;

  insert into public.donation_events(donation_id,actor_id,event_type,details)
  values(new_donation_id,s.donor_user_id,'recurring_draft_created',jsonb_build_object('schedule_id',s.id,'source_donation_id',source_donation.id));

  next_run := case s.cadence
    when 'daily' then s.next_run_at + interval '1 day'
    when 'weekly' then s.next_run_at + interval '7 days'
    when 'biweekly' then s.next_run_at + interval '14 days'
    when 'monthly' then s.next_run_at + interval '1 month'
  end;
  update public.recurring_donation_schedules set
    last_run_at = now(), last_donation_id = new_donation_id,
    next_run_at = next_run, is_active = (ends_at is null or next_run <= ends_at), updated_at = now()
  where id = s.id;
  update public.recurring_donation_runs set donation_id = new_donation_id,status = 'draft_created' where id = run_id;
  insert into public.notifications(user_id,title,body,category,data)
  values(s.donor_user_id,'Recurring donation draft ready',
    'A draft based on “'||source_donation.title||'” has been created. Review its quantities, food condition and pickup window before publishing.',
    'recurring_donation',jsonb_build_object('donation_id',new_donation_id,'schedule_id',s.id));
  return new_donation_id;
end;
$$;
revoke all on function public.process_recurring_donation_schedule(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.process_recurring_donation_schedule(uuid,timestamptz) to service_role;

-- Organization members who are authorized receiving-organization staff must be
-- able to view the claim and its assignment so they can issue the delivery QR.
drop policy if exists "claims visible to parties" on public.donation_claims;
create policy "claims visible to parties"
  on public.donation_claims for select to authenticated
  using (
    ngo_user_id = auth.uid()
    or public.is_admin()
    or (ngo_organization_id is not null and public.is_org_member(ngo_organization_id))
    or exists (
      select 1 from public.food_donations d
      where d.id = donation_id
        and (d.donor_user_id = auth.uid() or (d.donor_organization_id is not null and public.is_org_member(d.donor_organization_id)))
    )
  );

drop policy if exists "assignment parties read" on public.delivery_assignments;
create policy "assignment parties read"
  on public.delivery_assignments for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.volunteers v where v.id = volunteer_id and v.user_id = auth.uid())
    or exists (
      select 1 from public.donation_claims c
      join public.food_donations d on d.id = c.donation_id
      where c.id = claim_id and (
        c.ngo_user_id = auth.uid()
        or (c.ngo_organization_id is not null and public.is_org_member(c.ngo_organization_id))
        or d.donor_user_id = auth.uid()
      )
    )
  );

-- Explicit service-role grants for the trusted Edge Function workers.
grant all on public.recurring_donation_schedules to service_role;
grant all on public.recurring_donation_runs to service_role;
grant all on public.notification_outbox to service_role;
grant all on public.notification_reminder_log to service_role;
grant all on public.delivery_safety_checks to service_role;
