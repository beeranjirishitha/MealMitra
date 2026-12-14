MEALMITRA LINT CLEANUP

Replace:
- src/features/explorer/FoodExplorer.jsx
- src/features/impact/ImpactAnalytics.jsx
- src/features/safety/SafetyAndReports.jsx

Add:
- src/features/explorer/distance.js

No database migration is required.

After copying, run:
npm run lint
npm run build
npm test

Changes:
- Moved the pure distance helper into a separate utility module.
- Replaced Date.now() during render with a 30-second clock interval.
- Made the Food Explorer callback depend on the stable userId value.
- Scheduled initial data loading and cleaned up the scheduled task on unmount.
