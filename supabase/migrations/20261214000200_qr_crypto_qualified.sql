-- Ensure QR cryptography resolves when pgcrypto is installed in Supabase's
-- extensions schema while SECURITY DEFINER functions use a restricted search_path.

create or replace function public.issue_delivery_qr(p_assignment_id uuid, p_stage text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  a public.delivery_assignments%rowtype;
  c public.donation_claims%rowtype;
  d public.food_donations%rowtype;
  raw_token text;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'active account required' using errcode = '42501';
  end if;
  if p_stage not in ('pickup','delivery') then raise exception 'invalid QR stage'; end if;

  select * into a from public.delivery_assignments where id = p_assignment_id;
  if not found then raise exception 'assignment not found'; end if;
  select * into c from public.donation_claims where id = a.claim_id;
  if not found then raise exception 'donation claim not found'; end if;
  select * into d from public.food_donations where id = c.donation_id;
  if not found then raise exception 'food donation not found'; end if;

  if not (
    auth.uid() = d.donor_user_id
    or auth.uid() = c.ngo_user_id
    or exists (select 1 from public.organization_members om where om.organization_id = c.ngo_organization_id and om.user_id = auth.uid())
    or public.is_admin()
  ) then raise exception 'only a donor, involved NGO member or administrator can issue a QR' using errcode = '42501'; end if;

  if p_stage = 'delivery' and not (
    auth.uid() = c.ngo_user_id
    or exists (select 1 from public.organization_members om where om.organization_id = c.ngo_organization_id and om.user_id = auth.uid())
    or public.is_admin()
  ) then raise exception 'only the receiving NGO can issue the delivery QR' using errcode = '42501'; end if;

  if (p_stage = 'pickup' and a.status <> 'accepted')
    or (p_stage = 'delivery' and a.status <> 'picked_up') then
    raise exception 'assignment is not at the required QR stage';
  end if;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.delivery_qr_tokens(assignment_id, stage, token_hash, issued_by, expires_at)
  values (a.id, p_stage, encode(extensions.digest(raw_token, 'sha256'), 'hex'), auth.uid(), now() + interval '15 minutes');
  return raw_token;
end;
$$;
revoke all on function public.issue_delivery_qr(uuid,text) from public, anon;
grant execute on function public.issue_delivery_qr(uuid,text) to authenticated;

create or replace function public.verify_delivery_qr(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.delivery_qr_tokens%rowtype;
  a public.delivery_assignments%rowtype;
  v public.volunteers%rowtype;
  c public.donation_claims%rowtype;
  d public.food_donations%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'volunteer' and is_active) then
    raise exception 'active volunteer account required' using errcode = '42501';
  end if;
  if p_token is null or length(trim(p_token)) < 32 then raise exception 'invalid QR token'; end if;

  select * into t from public.delivery_qr_tokens
    where token_hash = encode(extensions.digest(trim(p_token), 'sha256'), 'hex')
    for update;
  if not found or t.used_at is not null or t.expires_at <= now() then
    raise exception 'QR code is invalid, expired or already used' using errcode = '42501';
  end if;

  select * into a from public.delivery_assignments where id = t.assignment_id for update;
  if not found then raise exception 'delivery assignment not found'; end if;
  select * into v from public.volunteers where id = a.volunteer_id;
  if not found or v.user_id <> auth.uid() then
    raise exception 'this QR is not assigned to your volunteer account' using errcode = '42501';
  end if;
  select * into c from public.donation_claims where id = a.claim_id;
  if not found then raise exception 'donation claim not found'; end if;
  select * into d from public.food_donations where id = c.donation_id for update;
  if not found then raise exception 'food donation not found'; end if;

  if t.stage = 'pickup' and a.status = 'accepted'
    and d.workflow_status in ('accepted','volunteer_assigned','reserved')
    and d.available_until > now()
    and (d.best_before is null or d.best_before > now()) then
    -- The delivery_safety_checks guard trigger requires a passed collection check.
    update public.delivery_assignments set status = 'picked_up', pickup_at = now() where id = a.id;
    update public.food_donations set status = 'picked_up', workflow_status = 'picked_up', updated_at = now() where id = d.id;
    insert into public.donation_events(donation_id, actor_id, event_type, details)
    values (d.id, auth.uid(), 'qr_pickup_verified', jsonb_build_object('assignment_id', a.id));
  elsif t.stage = 'delivery' and a.status = 'picked_up' and d.workflow_status = 'picked_up' then
    -- The delivery_safety_checks guard trigger requires a passed handover check.
    update public.delivery_assignments set status = 'delivered', delivered_at = now() where id = a.id;
    update public.food_donations set status = 'delivered', workflow_status = 'delivered', updated_at = now() where id = d.id;
    update public.volunteers set is_available = true where id = v.id;
    insert into public.donation_events(donation_id, actor_id, event_type, details)
    values (d.id, auth.uid(), 'qr_delivery_verified', jsonb_build_object('assignment_id', a.id));
  else
    raise exception 'QR stage does not match the current delivery status';
  end if;

  update public.delivery_qr_tokens set used_at = now() where id = t.id and used_at is null;
  return jsonb_build_object('success', true, 'stage', t.stage, 'assignment_id', a.id, 'donation_id', d.id);
end;
$$;
revoke all on function public.verify_delivery_qr(text) from public, anon;
grant execute on function public.verify_delivery_qr(text) to authenticated;
