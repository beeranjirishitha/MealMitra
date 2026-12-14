# MealMitra

MealMitra is a React + Vite food-rescue workflow application backed by Supabase.

## Implemented application workflows

- Donors can create, edit, cancel, and track eligible food donations.
- Donors can approve or reject NGO reservation claims.
- Verified NGO users can discover food and cancel their pending or approved reservations before volunteer assignment.
- Volunteers can maintain a transport profile, accept assignments, and confirm pickup and delivery.
- Administrators can review NGO verification requests, volunteer applications, reports, change user roles, activate/deactivate profiles, and assign approved claims to available volunteers.
- Food safety checklists, incident reporting, event-driven notifications and realtime notification updates are included.
- Completed QR deliveries generate auditable impact estimates and aggregate public transparency metrics.
- Workflow RPCs write status changes, notifications, audit events and impact history on the database side.

## Local setup

1. Install Node.js (use the current LTS release).
2. Open this project folder in a terminal.
3. Run `npm install`.
4. Copy `.env.example` to `.env.local` and set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Run `npm run dev`.
6. Run `npm run lint` and `npm run build` before deployment.

Never put a Supabase service-role key in a Vite `VITE_` variable or frontend source code. Keep your existing `.env.local` private; it is intentionally not included in the project archive.

## Supabase migrations

Apply the SQL files in `supabase/migrations/` in filename order. If using the Supabase CLI:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

The workflow/admin functions are in `20261210000300_workflow_admin_tools.sql`. The coordinated Phase 6–8 approval, food safety, notification and impact migration is `20261213000100_phases6_8_approvals_safety_impact.sql`. Apply migrations in filename order after backing up and testing in staging.

The first administrator account must be provisioned by a trusted Supabase project owner using a controlled SQL operation. Do not expose service-role credentials.

## Testing status

Implementation notes and apply instructions for Phases 6–8 are in `README_PHASE6_8.md`. The security test plan is in `docs/SECURITY_TEST_PLAN.md`. It includes separate-account tests for donor, NGO, volunteer, organization manager, and administrator roles. These checks require a real staging Supabase project and have **not** been marked as passed. Complete multi-account RLS tests and end-to-end testing before production use.

The source archive intentionally excludes `node_modules`, generated `dist` output, local environment secrets, and Supabase CLI link metadata. Run `npm install` after extracting it.


## Integrated feature notes

The NGO explorer includes filters, urgency sorting and cards/list/map modes. Volunteer
coordination includes assignment acceptance, map-based pickup/delivery context, QR
verification and safety checks. Recurring schedules are confirmation-oriented and require
a trusted scheduled worker for actual occurrence creation.

Notification preferences are available in the dashboard. Email and WhatsApp preferences
are stored, but delivery is intentionally not claimed until a server-side provider worker
is configured. See `docs/NOTIFICATION_DELIVERY.md`.

For a source-based architecture review, implemented changes, remaining work and the
honest launch decision, see `docs/PRODUCTION_READINESS.md`. Apply the new notification
preference migration after the existing migrations and test it in staging first.
