
# MealMitra Phase 2 Security Test Plan

Use separate test accounts for:

- Donor
- NGO
- Volunteer
- Organization manager
- Administrator

## Authentication tests

- Register a new account.
- Verify email.
- Log in.
- Log out.
- Request password recovery.
- Update password.

## Role security

- Attempt to change your own role.
- Attempt to approve your own NGO.
- Attempt to change your own verification status.
- Attempt administrator-only operations as a donor.

Expected: unauthorized operations must be denied.

## Organization security

- Create an organization.
- Confirm creator receives owner membership.
- Attempt to read another organization's private data.
- Attempt to change membership permissions as a regular member.

Expected: only authorized members can access permitted data.

## NGO verification

- Submit verification documents.
- Confirm submission starts as pending.
- Attempt approval as a non-administrator.
- Approve or reject as an administrator.
- Confirm audit log entry.

## Storage security

- Attempt public access to verification documents.
- Attempt access as a non-member.
- Attempt upload as a regular member.
- Attempt upload as an organization manager.

Expected: private documents remain protected.

## Execution status

These tests must be performed against a real
Supabase staging project.

No test should be marked passed until
it has actually been executed.

## Phase 6–8 additions

### Requested account type / volunteer approval

- Register as `volunteer` and inspect `profiles.role`; expected `donor` until approval.
- Confirm a pending `account_role_requests` row exists.
- Confirm the new account has no `volunteers` row before approval.
- Attempt direct `INSERT` into `public.volunteers` as the applicant; expected denied.
- Attempt `verify_delivery_qr` and `volunteer_accept_assignment` before approval; expected denied.
- Approve through `admin_review_volunteer_request`; confirm profile role, volunteer row, notification and audit record.
- Reject through the same function; confirm role remains donor and no volunteer row is created.
- Attempt to call the approval RPC as donor; expected denied.

### Food safety and reports

- Submit a food-safety check for own donation; expected success.
- Submit a check for another user's donation; expected denied.
- Attempt direct insert/update/delete on `food_safety_checks`; expected denied to authenticated clients.
- Submit a report; confirm submitter can read it and a different user cannot.
- Attempt to update report status or private admin notes as a non-admin; expected denied.
- Update a report as administrator; confirm audit log and admin-only notes record.

### Notifications and realtime

- Create and update claims; verify notifications go to the donor and NGO claimant.
- Update delivery status; verify notifications go to donor and NGO claimant.
- Confirm a user cannot insert/delete notification rows or change notification content.
- Confirm users can update only their own `read_at` field.
- Confirm realtime notification subscription receives only the signed-in user's notifications.

### Impact and public transparency

- Complete delivery through the assigned volunteer's delivery QR.
- Confirm one impact record and one calculation audit record are generated.
- Confirm only quantities explicitly using `kg` are included in weight totals.
- Confirm the estimate factor used is stored on the record and in the audit row.
- Change the factor as admin; confirm `admin_audit_logs` records before/after values.
- Attempt to call `get_admin_impact_analytics` as a non-admin; expected denied.
- Call `get_public_impact_summary` anonymously; confirm it returns aggregate metrics only.

## Execution status

These are required staging checks. They are not marked passed until run against the actual Supabase project.
