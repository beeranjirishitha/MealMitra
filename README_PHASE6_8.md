# MealMitra Phases 6–8 implementation package

This package extends the uploaded React/Vite/Supabase project. It is a code and migration update, not a claim that the hosted Supabase project has been changed or that production deployment is complete.

## Phase 6 — maps, volunteers and delivery tracking

The uploaded project already contained map rendering, route details, volunteer coordination, assignment workflows and one-time QR pickup/delivery verification. This update adds/strengthens volunteer approval:

- Public signup records the requested account type as untrusted metadata.
- The auth trigger always creates the profile with its default `donor` role.
- NGO and volunteer account selections create pending `account_role_requests`; they do not grant either role.
- An administrator approves a volunteer request through `admin_review_volunteer_request`.
- Only approval grants the volunteer role and provisions the volunteer row.
- Authenticated clients can no longer insert their own volunteer rows.
- Delivery assignment checks that the linked profile is still active and has the approved `volunteer` role.
- Existing QR verification remains the only pickup/delivery completion path.

## Phase 7 — food safety, incident reporting and notifications

- Donors can record a food-safety checklist against their own donations through `submit_food_safety_check`.
- The checklist stores packaging and hygiene observations plus an optional temperature reading. It does not claim that one universal temperature threshold is suitable for all food types.
- Users can submit incident, safety, platform or other reports.
- Administrators can update report status and private review notes through `admin_update_report`; review notes are held in an admin-only table and actions are written to `admin_audit_logs`.
- Database triggers create notifications for new/updated claims and delivery status changes.
- Notification clients can read their own rows and update only `read_at`; they cannot create or delete notification rows.
- The migration adds `public.notifications` to `supabase_realtime` when that publication exists. The dashboard subscribes to the current user's notification changes.

## Phase 8 — admin management, impact analytics and transparency

- Administrator dashboard includes the volunteer approval queue and report queue.
- Delivered assignments generate an impact record automatically.
- Meal counts are taken from donor-entered estimated servings.
- Food weight is included only for donation item quantities explicitly entered in `kg`; other units are not silently converted.
- CO₂e is labelled as an estimate and uses an administrator-configurable factor. The default factor is a planning placeholder and must be validated/documented before external use.
- Each automatic calculation stores its source values and factor in `impact_calculation_audit`.
- Changes to the CO₂e factor are written to `admin_audit_logs`.
- `/transparency` and `/impact` expose aggregate totals only; no donor, NGO, volunteer, address or donation identifiers are returned by the public summary RPC.

## Files changed / added

- `src/pages/Register.jsx`
- `src/App.jsx`
- `src/pages/Dashboard.jsx`
- `src/pages/Home.jsx`
- `src/pages/ComingSoon.jsx`
- `src/pages/Unauthorized.jsx`
- `src/features/organizations/NGORegistration.jsx`
- `src/features/organizations/AccountRequestStatus.jsx` (new)
- `src/features/volunteers/VolunteerCoordination.jsx`
- `src/features/workflows/WorkflowPanels.jsx`
- `src/features/safety/SafetyAndReports.jsx` (new)
- `src/features/impact/PublicTransparency.jsx` (new)
- `src/features/impact/ImpactAnalytics.jsx` (new)
- `src/features/matching/phase5-6.css`
- `supabase/migrations/20261213000100_phases6_8_approvals_safety_impact.sql` (new)

Other listed authentication and organization files were reviewed and left unchanged where no functional change was required. Existing NGO registration and verification remain the authoritative NGO approval workflow.

## Apply steps

1. Back up the current repository and Supabase database.
2. Install the updated project dependencies from the project root with `npm ci`.
3. Run `npm test`, `npm run lint` and `npm run build`. Resolve any environment-specific issues before database changes.
4. Apply `supabase/migrations/20261213000100_phases6_8_approvals_safety_impact.sql` to a staging Supabase project first.
5. Confirm the migration succeeds and inspect the affected RLS policies, grants, functions and triggers.
6. Test donor, NGO, volunteer applicant, approved volunteer and administrator accounts separately.
7. Only after staging tests pass, apply the migration to the intended production project.

## Important staging tests

### Signup and role approval

- Register as donor: profile role must be `donor`, with no privileged request.
- Register as NGO: profile role remains `donor`; a pending NGO request is created; NGO verification still requires organization creation, document submission and admin review.
- Register as volunteer: profile role remains `donor`; a pending volunteer request is created; no volunteer row exists and volunteer RPCs are denied.
- Approve volunteer request as admin: role becomes `volunteer`, volunteer row is created, audit log and notification are written.
- Reject volunteer request as admin: role remains `donor`, no volunteer row is created, audit log and notification are written.
- Attempt direct volunteer-row insert as authenticated donor: denied.
- Attempt volunteer assignment to an inactive/non-volunteer profile: denied.

### Phase 6 delivery

- Admin assigns an approved claim to an approved active volunteer.
- Volunteer accepts assignment.
- Pickup QR is one-use, expires and can only be verified by the assigned volunteer.
- Delivery QR is one-use and can only be verified by the assigned volunteer after pickup.
- Direct status updates cannot bypass QR verification.

### Phase 7 safety and notifications

- Donor can submit a safety checklist only for their own donation.
- A different donor cannot submit a checklist for another donor's donation.
- Users can submit reports and read only their own reports; administrators can review all reports.
- Only administrators can update report status and private review notes.
- Claim and delivery events create notifications for the correct parties.
- Users cannot insert/delete notification rows or update fields other than `read_at`.
- Realtime notification events arrive for the signed-in user.

### Phase 8 impact and transparency

- A completed QR delivery creates exactly one impact record.
- Meals use the donor-entered estimated servings field.
- Only explicitly `kg`-unit donation items contribute to weight and CO₂e estimates.
- Audit row retains the source values and factor used.
- Factor changes are admin-only and create an audit-log entry.
- Public transparency RPC returns aggregate values only and no personal/organization identifiers.

## Verification status and limitations

- Existing matching-engine tests passed before modifications: 9/9.
- A full Vite build/lint could not be completed in this environment because the dependency installation timed out and left an incomplete `node_modules` directory.
- No live Supabase connection was available for applying the migration or testing RLS/RPC behavior.
- Therefore, this package is **not yet integration-tested or production-ready**. Apply to staging and complete the tests above before production deployment.
