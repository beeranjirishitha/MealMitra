create extension if not exists pgcrypto;

create type public.app_role as enum ('donor','ngo','volunteer','administrator');
create type public.verification_status as enum ('not_submitted','pending','approved','rejected');
create type public.organization_type as enum ('donor','ngo','partner');
create type public.donation_status as enum ('draft','available','reserved','claimed','picked_up','delivered','expired','cancelled');
create type public.claim_status as enum ('pending','approved','rejected','cancelled','fulfilled');
create type public.membership_role as enum ('owner','manager','member');

create table public.cities (
  id uuid primary key default gen_random_uuid(), name text not null, state text not null,
  country text not null default 'India', postal_codes text[] not null default '{}',
  is_active boolean not null default true, created_at timestamptz not null default now(),
  unique(name,state,country)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', phone text, avatar_path text,
  role public.app_role not null default 'donor', verification_status public.verification_status not null default 'not_submitted',
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(), name text not null, type public.organization_type not null,
  registration_number text, email text, phone text, address text, city_id uuid references public.cities(id),
  description text, logo_path text, verification_status public.verification_status not null default 'not_submitted',
  created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.organization_members (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade, role public.membership_role not null default 'member',
  invited_by uuid references public.profiles(id), joined_at timestamptz not null default now(),
  unique(organization_id,user_id)
);
create table public.ngo_verifications (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
  submitted_by uuid not null references public.profiles(id), document_path text not null, document_type text not null,
  status public.verification_status not null default 'pending', reviewer_id uuid references public.profiles(id),
  reviewer_notes text, submitted_at timestamptz not null default now(), reviewed_at timestamptz
);

create table public.food_donations (
  id uuid primary key default gen_random_uuid(), donor_user_id uuid not null references public.profiles(id),
  donor_organization_id uuid references public.organizations(id), city_id uuid references public.cities(id),
  title text not null, description text, pickup_address text not null, pickup_instructions text,
  available_from timestamptz not null, available_until timestamptz not null,
  status public.donation_status not null default 'draft', image_path text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (available_until > available_from)
);
create table public.donation_items (
  id uuid primary key default gen_random_uuid(), donation_id uuid not null references public.food_donations(id) on delete cascade,
  item_name text not null, quantity numeric(10,2) not null check(quantity > 0), unit text not null,
  dietary_info text, allergen_info text, prepared_at timestamptz, best_before timestamptz,
  created_at timestamptz not null default now()
);
create table public.donation_claims (
  id uuid primary key default gen_random_uuid(), donation_id uuid not null references public.food_donations(id) on delete cascade,
  ngo_user_id uuid not null references public.profiles(id), ngo_organization_id uuid references public.organizations(id),
  quantity_requested numeric(10,2), status public.claim_status not null default 'pending',
  requested_at timestamptz not null default now(), decision_at timestamptz,
  unique(donation_id,ngo_user_id)
);
create table public.donation_events (
  id uuid primary key default gen_random_uuid(), donation_id uuid not null references public.food_donations(id) on delete cascade,
  actor_id uuid references public.profiles(id), event_type text not null, details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table public.volunteers (
  id uuid primary key default gen_random_uuid(), user_id uuid not null unique references public.profiles(id) on delete cascade,
  city_id uuid references public.cities(id), transport_mode text, availability jsonb not null default '{}',
  is_available boolean not null default true, created_at timestamptz not null default now()
);
create table public.delivery_assignments (
  id uuid primary key default gen_random_uuid(), claim_id uuid not null unique references public.donation_claims(id) on delete cascade,
  volunteer_id uuid not null references public.volunteers(id), assigned_by uuid references public.profiles(id),
  status text not null default 'assigned' check(status in ('assigned','accepted','picked_up','delivered','cancelled')),
  pickup_at timestamptz, delivered_at timestamptz, notes text, created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, body text not null, category text not null default 'general', data jsonb not null default '{}',
  read_at timestamptz, created_at timestamptz not null default now()
);
create table public.food_safety_checks (
  id uuid primary key default gen_random_uuid(), donation_id uuid not null references public.food_donations(id) on delete cascade,
  checked_by uuid not null references public.profiles(id), temperature_c numeric(5,2), packaging_ok boolean,
  hygiene_ok boolean, notes text, passed boolean not null, checked_at timestamptz not null default now()
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(), claim_id uuid not null references public.donation_claims(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id), reviewee_id uuid not null references public.profiles(id),
  rating integer not null check(rating between 1 and 5), comment text, created_at timestamptz not null default now(),
  unique(claim_id,reviewer_id)
);
create table public.impact_records (
  id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id),
  donation_id uuid references public.food_donations(id), claim_id uuid references public.donation_claims(id),
  meals_count integer not null default 0 check(meals_count >= 0), food_weight_kg numeric(12,2) not null default 0 check(food_weight_kg >= 0),
  co2e_kg numeric(12,2) not null default 0 check(co2e_kg >= 0), recorded_at timestamptz not null default now()
);
create table public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(), admin_id uuid not null references public.profiles(id),
  action text not null, target_table text not null, target_id uuid, before_data jsonb, after_data jsonb,
  created_at timestamptz not null default now()
);
create table public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  notification_email boolean not null default true, notification_push boolean not null default true,
  language text not null default 'en', updated_at timestamptz not null default now()
);
create table public.reports (
  id uuid primary key default gen_random_uuid(), submitted_by uuid not null references public.profiles(id),
  organization_id uuid references public.organizations(id), subject text not null, description text not null,
  status text not null default 'open' check(status in ('open','investigating','resolved','dismissed')),
  assigned_to uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create index on public.organization_members(user_id);
create index on public.organization_members(organization_id,role);
create index on public.ngo_verifications(organization_id,status);
create index on public.food_donations(status,city_id,available_until);
create index on public.food_donations(donor_user_id,created_at desc);
create index on public.donation_items(donation_id);
create index on public.donation_claims(ngo_user_id,status);
create index on public.donation_claims(donation_id,status);
create index on public.donation_events(donation_id,created_at);
create index on public.delivery_assignments(volunteer_id,status);
create index on public.notifications(user_id,read_at,created_at desc);
create index on public.reviews(reviewee_id,created_at desc);
create index on public.impact_records(organization_id,recorded_at desc);
create index on public.reports(status,created_at desc);

-- Security-definer helpers avoid recursive RLS lookups on membership/profile rows.
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='administrator' and p.is_active)
$$;
create or replace function public.is_org_member(org_id uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.organization_members m where m.organization_id=org_id and m.user_id=auth.uid())
$$;
create or replace function public.has_org_role(org_id uuid, allowed public.membership_role[]) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.organization_members m where m.organization_id=org_id and m.user_id=auth.uid() and m.role=any(allowed))
$$;
revoke all on function public.is_admin() from public;
revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_role(uuid,public.membership_role[]) from public;
grant execute on function public.is_admin(),public.is_org_member(uuid),public.has_org_role(uuid,public.membership_role[]) to authenticated;

-- Auth signup creates a least-privilege profile. Role is never accepted from user metadata.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.profiles(id,full_name) values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''));
  insert into public.user_preferences(user_id) values(new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

-- Protect role and verification fields even if a client attempts a broad UPDATE.
create or replace function public.protect_profile_privileges() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then
    new.role := old.role;
    new.verification_status := old.verification_status;
    new.is_active := old.is_active;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger protect_profile_privileges before update on public.profiles for each row execute procedure public.protect_profile_privileges();

-- Administrator-only NGO decision path; all decisions are auditable.
create or replace function public.review_ngo_verification(p_verification_id uuid,p_approve boolean,p_notes text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.ngo_verifications%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  select * into v from public.ngo_verifications where id=p_verification_id for update;
  if not found then raise exception 'verification request not found'; end if;
  update public.ngo_verifications set status=case when p_approve then 'approved'::public.verification_status else 'rejected'::public.verification_status end,
    reviewer_id=auth.uid(),reviewer_notes=p_notes,reviewed_at=now() where id=p_verification_id;
  update public.organizations set verification_status=case when p_approve then 'approved'::public.verification_status else 'rejected'::public.verification_status end,updated_at=now() where id=v.organization_id;
  if p_approve then update public.profiles set role='ngo',verification_status='approved' where id=v.submitted_by; end if;
  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),case when p_approve then 'ngo_verification_approved' else 'ngo_verification_rejected' end,'ngo_verifications',v.id,
    jsonb_build_object('status',v.status),jsonb_build_object('status',case when p_approve then 'approved' else 'rejected' end,'notes',p_notes));
end $$;
revoke all on function public.review_ngo_verification(uuid,boolean,text) from public;
grant execute on function public.review_ngo_verification(uuid,boolean,text) to authenticated;

-- Enable RLS on every exposed application table.
do $$ declare t text; begin
  foreach t in array array['profiles','organizations','organization_members','ngo_verifications','cities','food_donations','donation_items','donation_claims','donation_events','volunteers','delivery_assignments','notifications','food_safety_checks','reviews','impact_records','admin_audit_logs','user_preferences','reports'] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;

create policy "profiles read self or admin" on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
create policy "profiles update self or admin" on public.profiles for update to authenticated using(id=auth.uid() or public.is_admin()) with check(id=auth.uid() or public.is_admin());
create policy "organizations visible to members or admins" on public.organizations for select to authenticated using(public.is_org_member(id) or public.is_admin());
create policy "create organization" on public.organizations for insert to authenticated with check(created_by=auth.uid());
create policy "organization managers update" on public.organizations for update to authenticated using(public.has_org_role(id,array['owner','manager']::public.membership_role[]) or public.is_admin()) with check(public.has_org_role(id,array['owner','manager']::public.membership_role[]) or public.is_admin());
create policy "members visible to org members" on public.organization_members for select to authenticated using(user_id=auth.uid() or public.is_org_member(organization_id) or public.is_admin());
create policy "org owners add members" on public.organization_members for insert to authenticated with check(public.has_org_role(organization_id,array['owner','manager']::public.membership_role[]) or public.is_admin());
create policy "org owners update members" on public.organization_members for update to authenticated using(public.has_org_role(organization_id,array['owner']::public.membership_role[]) or public.is_admin()) with check(public.has_org_role(organization_id,array['owner']::public.membership_role[]) or public.is_admin());
create policy "org owners remove members" on public.organization_members for delete to authenticated using(public.has_org_role(organization_id,array['owner']::public.membership_role[]) or public.is_admin());
create policy "verification visible to submitter org and admin" on public.ngo_verifications for select to authenticated using(submitted_by=auth.uid() or public.is_org_member(organization_id) or public.is_admin());
create policy "verified org manager submits" on public.ngo_verifications for insert to authenticated with check(submitted_by=auth.uid() and public.has_org_role(organization_id,array['owner','manager']::public.membership_role[]) and exists(select 1 from public.organizations o where o.id=organization_id and o.type='ngo'));
create policy "cities readable" on public.cities for select to authenticated using(is_active or public.is_admin());
create policy "admin manages cities" on public.cities for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "donations public available or owner member" on public.food_donations for select to authenticated using(status='available' or donor_user_id=auth.uid() or (donor_organization_id is not null and public.is_org_member(donor_organization_id)) or public.is_admin());
create policy "donors create donations" on public.food_donations for insert to authenticated with check(donor_user_id=auth.uid() and (donor_organization_id is null or public.has_org_role(donor_organization_id,array['owner','manager','member']::public.membership_role[])));
create policy "donor managers update donations" on public.food_donations for update to authenticated using(donor_user_id=auth.uid() or (donor_organization_id is not null and public.has_org_role(donor_organization_id,array['owner','manager']::public.membership_role[])) or public.is_admin()) with check(donor_user_id=auth.uid() or (donor_organization_id is not null and public.has_org_role(donor_organization_id,array['owner','manager']::public.membership_role[])) or public.is_admin());
create policy "donation items visible with donation" on public.donation_items for select to authenticated using(exists(select 1 from public.food_donations d where d.id=donation_id and (d.status='available' or d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.is_org_member(d.donor_organization_id)) or public.is_admin())));
create policy "donors manage donation items" on public.donation_items for all to authenticated using(exists(select 1 from public.food_donations d where d.id=donation_id and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.has_org_role(d.donor_organization_id,array['owner','manager']::public.membership_role[])) or public.is_admin()))) with check(exists(select 1 from public.food_donations d where d.id=donation_id and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.has_org_role(d.donor_organization_id,array['owner','manager']::public.membership_role[])) or public.is_admin())));
create policy "claims visible to parties" on public.donation_claims for select to authenticated using(ngo_user_id=auth.uid() or public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.is_org_member(d.donor_organization_id)))));
create policy "approved ngos request claims" on public.donation_claims for insert to authenticated with check(ngo_user_id=auth.uid() and (ngo_organization_id is null or (public.is_org_member(ngo_organization_id) and exists(select 1 from public.organizations o where o.id=ngo_organization_id and o.type='ngo' and o.verification_status='approved'))));
create policy "claim parties update" on public.donation_claims for update to authenticated using(ngo_user_id=auth.uid() or public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and d.donor_user_id=auth.uid())) with check(ngo_user_id=auth.uid() or public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and d.donor_user_id=auth.uid()));
create policy "donation events parties read" on public.donation_events for select to authenticated using(public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and (d.donor_user_id=auth.uid() or (d.donor_organization_id is not null and public.is_org_member(d.donor_organization_id)))) or exists(select 1 from public.donation_claims c where c.donation_id=donation_events.donation_id and c.ngo_user_id=auth.uid()));
create policy "authenticated actors add events" on public.donation_events for insert to authenticated with check(actor_id=auth.uid());
create policy "volunteer self or admin" on public.volunteers for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "volunteer self create" on public.volunteers for insert to authenticated with check(user_id=auth.uid());
create policy "volunteer self update" on public.volunteers for update to authenticated using(user_id=auth.uid() or public.is_admin()) with check(user_id=auth.uid() or public.is_admin());
create policy "assignment parties read" on public.delivery_assignments for select to authenticated using(public.is_admin() or exists(select 1 from public.volunteers v where v.id=volunteer_id and v.user_id=auth.uid()) or exists(select 1 from public.donation_claims c join public.food_donations d on d.id=c.donation_id where c.id=claim_id and (c.ngo_user_id=auth.uid() or d.donor_user_id=auth.uid())));
create policy "admins assign deliveries" on public.delivery_assignments for insert to authenticated with check(public.is_admin());
create policy "volunteer or admin updates assignment" on public.delivery_assignments for update to authenticated using(public.is_admin() or exists(select 1 from public.volunteers v where v.id=volunteer_id and v.user_id=auth.uid())) with check(public.is_admin() or exists(select 1 from public.volunteers v where v.id=volunteer_id and v.user_id=auth.uid()));
create policy "notifications self" on public.notifications for all to authenticated using(user_id=auth.uid() or public.is_admin()) with check(user_id=auth.uid() or public.is_admin());
create policy "safety checks parties read" on public.food_safety_checks for select to authenticated using(public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and d.donor_user_id=auth.uid()));
create policy "safety check by involved authenticated user" on public.food_safety_checks for insert to authenticated with check(checked_by=auth.uid() and (public.is_admin() or exists(select 1 from public.food_donations d where d.id=donation_id and d.donor_user_id=auth.uid())));
create policy "reviews parties read" on public.reviews for select to authenticated using(reviewer_id=auth.uid() or reviewee_id=auth.uid() or public.is_admin());
create policy "claim participants review" on public.reviews for insert to authenticated with check(reviewer_id=auth.uid() and exists(select 1 from public.donation_claims c where c.id=claim_id and (c.ngo_user_id=auth.uid() or exists(select 1 from public.food_donations d where d.id=c.donation_id and d.donor_user_id=auth.uid()))));
create policy "impact public read" on public.impact_records for select to authenticated using(true);
create policy "admins create impact" on public.impact_records for insert to authenticated with check(public.is_admin());
create policy "audit admin only" on public.admin_audit_logs for select to authenticated using(public.is_admin());
create policy "preferences self" on public.user_preferences for all to authenticated using(user_id=auth.uid() or public.is_admin()) with check(user_id=auth.uid() or public.is_admin());
create policy "reports submitter admin" on public.reports for select to authenticated using(submitted_by=auth.uid() or public.is_admin());
create policy "users submit reports" on public.reports for insert to authenticated with check(submitted_by=auth.uid());
create policy "admins manage reports" on public.reports for update to authenticated using(public.is_admin()) with check(public.is_admin());

-- No client can directly insert or mutate admin audit rows. The approval RPC writes via owner privileges.
revoke insert,update,delete on public.admin_audit_logs from anon,authenticated;
revoke update(role,verification_status,is_active) on public.profiles from authenticated;

-- Private verification documents bucket. Object paths are prefixed by organization UUID.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ngo-verification-documents','ngo-verification-documents',false,10485760,array['application/pdf','image/jpeg','image/png'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array['application/pdf','image/jpeg','image/png'];
create policy "verification files readable by org members and admins" on storage.objects for select to authenticated
using(bucket_id='ngo-verification-documents' and (public.is_admin() or public.is_org_member((storage.foldername(name))[1]::uuid)));
create policy "org managers upload verification files" on storage.objects for insert to authenticated
with check(bucket_id='ngo-verification-documents' and public.has_org_role((storage.foldername(name))[1]::uuid,array['owner','manager']::public.membership_role[]));
create policy "org managers replace verification files" on storage.objects for update to authenticated
using(bucket_id='ngo-verification-documents' and public.has_org_role((storage.foldername(name))[1]::uuid,array['owner','manager']::public.membership_role[]))
with check(bucket_id='ngo-verification-documents' and public.has_org_role((storage.foldername(name))[1]::uuid,array['owner','manager']::public.membership_role[]));
create policy "org managers delete verification files" on storage.objects for delete to authenticated
using(bucket_id='ngo-verification-documents' and public.has_org_role((storage.foldername(name))[1]::uuid,array['owner','manager']::public.membership_role[]));

-- Automatically make the creator the organization's owner.
create or replace function public.add_organization_creator_as_owner() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.organization_members(organization_id,user_id,role) values(new.id,new.created_by,'owner');
  return new;
end $$;
create trigger organization_creator_membership after insert on public.organizations for each row execute procedure public.add_organization_creator_as_owner();

-- Organization verification is controlled only by the administrator review RPC.
create or replace function public.protect_organization_verification() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then new.verification_status := old.verification_status; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger protect_organization_verification before update on public.organizations for each row execute procedure public.protect_organization_verification();

-- Claims must be made by an NGO-role account for an approved NGO organization.
 drop policy "approved ngos request claims" on public.donation_claims;
create policy "approved ngos request claims" on public.donation_claims for insert to authenticated with check(
  ngo_user_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='ngo' and p.is_active)
  and ngo_organization_id is not null and public.is_org_member(ngo_organization_id)
  and exists(select 1 from public.organizations o where o.id=ngo_organization_id and o.type='ngo' and o.verification_status='approved')
);
-- An event can only be added by someone involved in that donation's workflow.
drop policy "authenticated actors add events" on public.donation_events;

CREATE POLICY "involved actors add events"
ON public.donation_events
FOR INSERT
TO authenticated
WITH CHECK (
  actor_id = auth.uid()
  AND (
    public.is_admin()

    OR EXISTS (
      SELECT 1
      FROM public.food_donations d
      WHERE d.id = donation_id
        AND (
          d.donor_user_id = auth.uid()
          OR (
            d.donor_organization_id IS NOT NULL
            AND public.is_org_member(d.donor_organization_id)
          )
        )
    )

    OR EXISTS (
      SELECT 1
      FROM public.donation_claims c
      WHERE c.donation_id = donation_events.donation_id
        AND c.ngo_user_id = auth.uid()
    )
  )
);

-- Prevent changing ownership/relationships through broad UPDATE statements.
revoke update on public.donation_claims from authenticated;
grant update(status) on public.donation_claims to authenticated;
revoke update on public.organization_members from authenticated;
grant update(role) on public.organization_members to authenticated;

-- Membership invitations cannot silently grant ownership.
drop policy "org owners add members" on public.organization_members;
create policy "org owners add members" on public.organization_members for insert to authenticated with check(
  public.is_admin() or (role <> 'owner' and public.has_org_role(organization_id,array['owner']::public.membership_role[]))
);

-- Claim identity and quantity are immutable after creation; only involved parties may make valid state changes.
create or replace function public.guard_claim_update() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare donor_owner uuid;
begin
  if new.donation_id<>old.donation_id or new.ngo_user_id<>old.ngo_user_id or new.ngo_organization_id is distinct from old.ngo_organization_id or new.quantity_requested is distinct from old.quantity_requested then
    raise exception 'claim identity and requested quantity are immutable' using errcode='42501';
  end if;
  if public.is_admin() then new.decision_at:=now(); return new; end if;
  select donor_user_id into donor_owner from public.food_donations where id=old.donation_id;
  if auth.uid()=donor_owner and new.status in ('approved','rejected') then new.decision_at:=now(); return new; end if;
  if auth.uid()=old.ngo_user_id and old.status='pending' and new.status='cancelled' then return new; end if;
  raise exception 'not permitted to change this claim status' using errcode='42501';
end $$;
create trigger guard_claim_update before update on public.donation_claims for each row execute procedure public.guard_claim_update();

-- Role changes are exposed only through this administrator-only audited function.
create or replace function public.admin_set_profile_role(p_user_id uuid,p_role public.app_role)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare old_role public.app_role;
begin
  if not public.is_admin() then raise exception 'administrator permission required' using errcode='42501'; end if;
  select role into old_role from public.profiles where id=p_user_id for update;
  if not found then raise exception 'profile not found'; end if;
  update public.profiles set role=p_role where id=p_user_id;
  insert into public.admin_audit_logs(admin_id,action,target_table,target_id,before_data,after_data)
  values(auth.uid(),'profile_role_changed','profiles',p_user_id,jsonb_build_object('role',old_role),jsonb_build_object('role',p_role));
end $$;
revoke all on function public.admin_set_profile_role(uuid,public.app_role) from public;
grant execute on function public.admin_set_profile_role(uuid,public.app_role) to authenticated;

-- A client may create an NGO organization/request, but cannot pre-approve it.
create or replace function public.force_unverified_organization_on_insert() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then new.verification_status := 'not_submitted'; end if;
  return new;
end $$;
create trigger force_unverified_organization_on_insert before insert on public.organizations for each row execute procedure public.force_unverified_organization_on_insert();

-- Verification submissions always begin pending; review metadata is server-owned.
create or replace function public.guard_ngo_verification_insert() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then new.status := 'pending'; new.reviewer_id := null; new.reviewed_at := null; end if;
  return new;
end $$;
create trigger guard_ngo_verification_insert before insert on public.ngo_verifications for each row execute procedure public.guard_ngo_verification_insert();

-- Volunteer records can only be created for accounts provisioned with the volunteer role.
drop policy "volunteer self create" on public.volunteers;
create policy "volunteer self create" on public.volunteers for insert to authenticated with check(
  user_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='volunteer' and p.is_active)
);

-- Column-level grants are effective only after removing any table-level UPDATE grant.
revoke update on public.profiles from authenticated;
grant update(full_name,phone,avatar_path) on public.profiles to authenticated;

-- Organization identity and legal classification cannot be rewritten by ordinary members.
create or replace function public.guard_organization_identity() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_admin() then
    if new.id<>old.id or new.created_by<>old.created_by or new.type<>old.type then
      raise exception 'organization identity fields cannot be changed' using errcode='42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_organization_identity before update on public.organizations for each row execute procedure public.guard_organization_identity();