
# MealMitra Database Relationships

## Main relationships

- auth.users 1:1 profiles
- organizations N:N profiles through organization_members
- organizations 1:N ngo_verifications
- cities 1:N organizations
- cities 1:N food_donations
- profiles 1:N food_donations
- food_donations 1:N donation_items
- food_donations 1:N donation_claims
- food_donations 1:N donation_events
- volunteers 1:N delivery_assignments
- profiles 1:N notifications
- profiles 1:N user_preferences
- profiles 1:N reports

## Roles

Application roles:

- donor
- ngo
- volunteer
- administrator

Organization membership roles:

- owner
- manager
- member

NGO verification statuses:

- not_submitted
- pending
- approved
- rejected

## Authorization

RLS is enabled on application tables.

Security helper functions:

- is_admin()
- is_org_member()
- has_org_role()

New users receive the donor role.

Users cannot grant themselves administrator
permissions or approve their own NGO verification.

## Storage

Bucket:

ngo-verification-documents

The bucket must remain private.

Documents are stored under:

organization-uuid/filename

Only authorized organization members and
administrators can access the documents.

## Administrator setup

The first administrator must be provisioned
by a trusted Supabase project owner through
a controlled SQL operation.

Never expose service-role credentials
in frontend code.
