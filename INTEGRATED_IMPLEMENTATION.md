# MealMitra integrated implementation

This update combines the food discovery/donation, volunteer/logistics, and notification/food-safety workstreams.

## Existing functionality retained

- NGO Food Explorer already had category, dietary, distance, minimum quantity, pickup deadline, organization and search filters; nearest/expiry/deadline/quantity/newest sorting; and grid/list/map views.
- Donation item quantities and units were already rendered.
- Private food image storage and signed URL retrieval were already present.
- Admin volunteer assignment, volunteer acceptance, assignment routes, QR verification, in-app notifications, donor food-safety records, incident reports and impact analytics were already present.

## Implemented in this update

- QR issuer no longer depends on nested `!inner` embeds. It fetches donor/NGO-owned claims and assignments in separate RLS-scoped queries, and clearly labels donor pickup vs NGO delivery QR generation.
- QR SQL migration explicitly calls `extensions.gen_random_bytes` and `extensions.digest`, retaining restricted `search_path`, short expiry, single-use tokens and volunteer/assignment authorization.
- Food Explorer signed-image URL failures no longer fail the entire listing. A local placeholder image is used when a signed image fails. Added urgent-first sorting and urgent card indicators.
- Added recurring donation schedules based on an existing donor-owned donation. Each recurrence creates a draft for donor review; the system does not auto-publish stale food availability or safety declarations.
- Added volunteer collection and handover safety checklists. Database trigger blocks pickup/delivery status transitions until the corresponding checklist is recorded and passes.
- Added route-distance and indicative travel-time estimates based on straight-line coordinates and transport mode. Google Maps opens the route and traffic view; the in-app estimate is explicitly not live traffic.
- Added completed-delivery history and initial volunteer milestone display.
- Added notification preferences for email, WhatsApp opt-in, pickup reminders and emergency alerts.
- Added server-only notification outbox, Resend email worker, Twilio WhatsApp worker, pickup reminder generator and emergency report notification trigger.
- Added documented food-safety procedures in `docs/FOOD_SAFETY_PROCEDURES.md` and a public help page at `/food-safety-procedures.md`.

## Apply database migrations

Apply the two new migrations in order using the Supabase CLI (`supabase db push`) or the Supabase SQL Editor:

1. `supabase/migrations/20261214000100_integrated_workflows.sql`
2. `supabase/migrations/20261214000200_qr_crypto_qualified.sql`

Do not rerun the older migrations against a database that already has them applied. The QR migration is intentionally included so a fresh project also resolves pgcrypto in the `extensions` schema.

## Deploy scheduled Edge Functions

From the project root:

```bash
supabase functions deploy process-recurring-donations
supabase functions deploy send-notification-outbox
supabase functions deploy generate-delivery-reminders
```

The functions require server-side Supabase URL and service-role secrets. They reject calls that do not present the service-role bearer token. Schedule them from the Supabase Dashboard:

- `process-recurring-donations`: every 15 minutes.
- `send-notification-outbox`: every 1–5 minutes.
- `generate-delivery-reminders`: every 10 minutes.

Never place the service-role key in Vite/client environment variables or commit it to source control.

## Provider configuration

Email uses Resend (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`). WhatsApp uses Twilio (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_CONTENT_SID`). WhatsApp remains opt-in and needs an approved sender and any required WhatsApp templates. Use E.164 phone numbers in user profiles.

In-app notifications continue without either provider. If provider secrets are absent, outbound delivery is retained in the outbox as a failed item with an error for later configuration/retry.

## Validation performed on this artifact

- Existing matching-engine tests: 9 passed.
- TypeScript parser syntax check: 46 JS/JSX/Edge Function files parsed with 0 syntax errors.
- Full `npm run lint` and `npm run build` could not be run in this environment because dependency installation timed out and the project-local `oxlint`/Vite binaries were not installed. Run both locally after extracting the updated ZIP.

## Required end-to-end verification after migration/deployment

1. Donor: create a donation, approve an NGO claim, assign a volunteer, and confirm the donor dashboard shows **Pickup QR generation** after the volunteer accepts.
2. Volunteer: complete the collection checklist, scan the pickup QR, and confirm assignment changes to `picked_up`.
3. NGO: confirm **Delivery QR generation** appears after pickup, issue it, and show it to the assigned volunteer.
4. Volunteer: complete the handover checklist, scan the delivery QR, and confirm assignment changes to `delivered` and volunteer availability is restored.
5. Donor: create a recurring schedule and confirm it appears. After the scheduled function runs, verify a draft donation and notification are created; review and publish the draft manually.
6. Configure provider secrets and schedules, then verify an email and an opt-in WhatsApp message arrive and outbox rows become `sent`.
7. Submit an incident/safety report and confirm administrators receive an emergency in-app notification.
