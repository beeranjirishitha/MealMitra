# MealMitra Phase 5 + Phase 6 patch

This patch is based on the uploaded MealMitra React/Vite/Supabase project.

## Files to replace

- `src/pages/Dashboard.jsx`
- `src/features/explorer/FoodExplorer.jsx`
- `src/features/donations/DonationManager.jsx`
- `src/services/donations.js`
- `package.json`

## New files to add

- `src/components/MealMitraMap.jsx`
- `src/features/matching/MatchingWorkspace.jsx`
- `src/features/matching/matchingEngine.js`
- `src/features/matching/matchingEngine.test.js`
- `src/features/matching/phase5-6.css`
- `src/features/organizations/OrganizationMatchingSettings.jsx`
- `src/features/timeline/DonationTimeline.jsx`
- `src/features/volunteers/VolunteerCoordination.jsx`
- `src/features/workflows/DeliveryQrIssuer.jsx`
- `supabase/migrations/20261212000100_phase5_matching_phase6_qr.sql`

## Safe application order

1. Make a backup / commit of the current project.
2. Copy the replacement files and new files into the matching paths.
3. Run `npm install` from the project root. This installs Leaflet, React Leaflet, QR generation and QR scanning dependencies and updates `package-lock.json`.
4. Run `npm test`.
5. Run `npm run lint` and `npm run build`. Resolve any project-specific lint/build errors before changing the database.
6. Apply `supabase/migrations/20261212000100_phase5_matching_phase6_qr.sql` in the Supabase SQL Editor (preferably in a test project first).
7. Reload the app and test with separate donor, NGO, volunteer and administrator accounts.

Do not apply the migration before updating the frontend. The migration disables the old volunteer pickup/delivery RPC and direct assignment status updates so those actions must use the QR workflow.

## Install dependencies manually (if you do not copy package.json)

```bash
npm install leaflet react-leaflet qrcode.react html5-qrcode
```

## Test commands

```bash
npm test
npm run lint
npm run build
```

## Important setup after migration

- Create an NGO organization, link an active NGO user, and complete administrator verification.
- The NGO owner/manager must open the dashboard's **NGO collection profile** and set capacity, capacity unit, coordinates, food categories, dietary preferences and pickup schedule.
- Donors can optionally use browser location permission or manually enter pickup latitude/longitude. Leaving both blank is allowed, but distance-based matching will be less accurate.
- NGO capacity unit must match the requested donation item unit. For example, a capacity configured in `kg` cannot validate a claim requested in `servings`.
- A donor can choose an NGO from recommendations. An NGO can request a quantity; the server checks the exact unit and available quantity, and the donor must approve the NGO's request.
- Available NGO browsing uses an RPC that returns approximate pickup coordinates (rounded to three decimal places) and does not expose the exact donor pickup address.
- Exact pickup and NGO delivery addresses are returned only to an authorized delivery participant after an assignment exists.
- QR codes expire after 15 minutes, are stored as hashes, are single-use, and can only be verified by the authenticated volunteer assigned to that delivery.
- Maps use OpenStreetMap tiles through Leaflet. Route navigation opens Google Maps in a new tab; no Google Maps API key is required.

## Matching weights

Initial weights are stored in `public.matching_config`:

- Distance: 0.30
- Capacity: 0.25
- Pickup availability and remaining window: 0.25
- Food preferences: 0.20

An administrator can adjust these values in Supabase SQL Editor. They must sum to exactly `1.0`, and `max_distance_km` must be positive. Example:

```sql
update public.matching_config
set distance_weight = 0.35,
    capacity_weight = 0.25,
    pickup_weight = 0.20,
    preference_weight = 0.20,
    max_distance_km = 60,
    updated_at = now()
where id = true;
```

## Current project limitations / verification

- The uploaded project has no `dist`, `node_modules` or `.env.local`; none are included in this patch.
- The existing database history showed zero organizations. Matching results will remain empty until verified active NGOs with a configured collection profile exist.
- The existing project still needs the previously identified Phase 2 / RLS multi-account checks completed before production use.
- The matching engine unit tests cover the client-side scoring and eligibility helpers. Database RPCs, RLS policies, QR scanning and map behavior still require integration testing against your Supabase test project.
- `package-lock.json` is intentionally not included; `npm install` updates it for the new dependencies.
