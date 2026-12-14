-- MealMitra integrated notification preferences.
-- Delivery providers are deliberately configured server-side; never store provider secrets in client settings.
alter table public.user_preferences
  add column if not exists notification_whatsapp boolean not null default false,
  add column if not exists pickup_reminders boolean not null default true,
  add column if not exists emergency_alerts boolean not null default true,
  add column if not exists donation_updates boolean not null default true,
  add column if not exists volunteer_updates boolean not null default true;

comment on column public.user_preferences.notification_whatsapp is
  'User opt-in only; actual delivery requires a configured server-side WhatsApp provider and verified phone.';
comment on column public.user_preferences.pickup_reminders is
  'Controls scheduled pickup and delivery reminder dispatch.';
comment on column public.user_preferences.emergency_alerts is
  'Controls urgent food-safety and incident notification dispatch.';

-- Keep preference rows self-service, without granting access to another user's preferences.
alter table public.user_preferences enable row level security;
drop policy if exists "Users manage own preferences" on public.user_preferences;
create policy "Users manage own preferences" on public.user_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
