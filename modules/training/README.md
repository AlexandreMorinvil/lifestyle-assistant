# Training

Open **Training** from Home. **Today** starts and resumes workouts. **History** includes a calendar,
session planning and manual entry. **Progress** and **Exercises** show comparisons, bests and trends.
**Settings** manages session types, routines, the rest timer, sync and recovery.

## Data and recovery

- **Training → Settings → Export & import** accepts Sports Tracker JSON backups. The restore preview shows
  the records in each copy. Confirming a replacement affects Training and syncs to other devices.
  A separate import option adds sessions without replacing the whole library. Filter CSV exports here too.
- Training exports use the Sports Tracker format (currently 6). Body readings belong to the app's daily
  JSON backup. Keep both JSON files for a portable backup. The server's full SQLite snapshots include both.
- New weight measurements belong in **Body**. The last Body reading up to the end of the workout's local day
  supplies the weight. Before the first Body reading, calculations use the latest eligible Training weight.
  Measurements stay in their original category.
- The app stores a device copy in IndexedDB (`lifestyle-training`). The Training screens load on first opening
  the category. Check **Training → Settings → Sync** for pending edits and replaced versions. Reopen Training
  after reconnecting if you closed the app with unsent changes. The top bar shows the host's daily sync status.
- The original standalone tracker remains independent. Its browser storage and future edits do not automatically
  follow the backup. Keep private backups, converted notes and source material outside Git.

### First import on a local server

For an existing database with an empty Training store, stop the server and run this from the repository root
before opening Training on any device. The app seeds starter exercises on first sync.

```sh
node scripts/import-training.mjs /path/to/backup.json data/lifestyle.db
```

The script runs the host schema migrations, snapshots the database, validates the backup, writes one transaction,
compares every record and saves a compressed snapshot. It refuses to replace existing Training records.
Use the restore preview for an already initialized Training store. Schema 4 requires an updated server.
For rollback, use the pre-schema snapshot with the corresponding older code and a separate data directory.

## Module boundary

| Location | Responsibility |
| --- | --- |
| `public/js/categories/training/` | Category definition, lazy loading, route arguments, Home metrics and summary |
| `public/js/categories/registry.js` | Supplies a read-only Body function returning only timestamps and grams |
| `src/main.tsx`, `src/App.tsx`, `src/ui/router.ts` here | Mount, update and unmount the shadow tree, render screens and construct links |
| `src/features/`, `src/domain/` | Screens and calculations. Weight selection lives in `domain/bodyWeight.ts` |
| `src/db/`, `src/sync/` | Dexie tables, backups, validation, offline queue and sync protocol |
| `server/` | SQLite tables, request checks, merge rules and recovery history |
| `src/server/handlers/training.js` at repository root | Adapts the authenticated host router and existing SQLite connection |

The host owns the top bar, settings hub, theme, API address and token, and the only service worker.
The tracker uses its own version cursor under `/api/v1/training/`. The summary endpoint returns completed
session start times and an active flag. Training uses tables prefixed with `training_`. Keep the schema
creation for migration 4 stable. Add later changes as new numbered migrations in the host.

## Development

Run from the repository root. On Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
npm ci --prefix modules/training
npm run test:training
npm run build:training
npm run check
npm run test:e2e
```

Edit the TypeScript and CSS here. The build generates `public/training/client.js` for the web and Android,
`modules/training/dist/server.js` for Node, and refreshes the service worker cache key. Include generated files
with the source changes. CI verifies the build. The deployed Node service requires no package installation.
