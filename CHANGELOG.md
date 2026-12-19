# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html) as described in the README (*Versions and releases*).

## [Unreleased]

### Added

- Sleep: a day's nap now counts toward its total sleep (history, dashboard, charts, sleep debt, insights and the
  sleep score). Two switches on the Sleep objectives page, stored as `objectives.naps`, choose whether the score
  includes naps (on by default) and whether a nap on a day without a logged night counts on its own (off by default).
- Training category with workouts, plans, routines, progress charts, Body weight integration, offline sync and Sports Tracker backup compatibility. SQLite migration 4 adds the Training tables.

- Database schema migrations. The server records the schema version and, at startup, applies the changes a new
  version brings, after copying the database to `data/backups/pre-schema-v<N>-<timestamp>.db`. It refuses to start
  on a database written by a newer version instead of changing it.
- `LOG_LEVEL` (`error`, `warn`, `info`, `debug`) and `LOG_FORMAT` (`text`, `json`) settings. Log lines now carry a
  timestamp and a level; at `debug`, each API request is logged with its method, path, status and duration.
- `.env.example` lists every setting with its default.
- Category architecture: Sleep and Move are now defined through the `CategoryDefinition` contract in
  `public/shared/categories.js` and `public/js/categories/registry.js`, driving the router, sidebar, home page, theme,
  settings hub and CSV export without category-specific branches. See `docs/adding-a-category.md`.
- API: `DELETE /api/v1/entries/:dateKey` now accepts `?category=<id>` (for example `sleep` or `move`) or
  `?fields=a,b`, and the `entry.delete` sync mutation accepts optional `category` or `fields`.
- Automatic daily step counting on Android (opt-in, zero location permissions): native hardware step counter with
  accelerometer fallbacks (`com.lifestyleassistant.app.pedometer`), durable snapshot handoff, SQLite schema `v2`
  (`move_days`, `move_sources`), daily `.db.gz` full SQLite backups, capability-gated `move.*` sync operations,
  manual corrections that preserve future steps, tracked-day clear confirmations, recoverable conflict review,
  phone counting transfer, Home card status, Move Settings, and Move permission grouping in Android Permissions.
- Move activity timeline (Phase C): SQLite schema `v3` (`minute_buckets`), protected lazy `GET`/`PUT /api/v1/precision/:dateKey`
  endpoints, `move.precisionPut` sync mutation & `changedPrecisionDates` delta invalidation, IndexedDB `v3`
  (`precision_cache`), Android native precision export & bounded history backfill, collapsible **Activity today** /
  **Activity breakdown** SVG timeline (`1h`, `15m`, `1m`) with keyboard navigation, accessible interval readouts,
  detected walking intervals, and explicit manual adjustment / partial coverage / total-only messaging.
- Body category: weight and body composition from a SAMPO BF-Z2401BL scale (Android app or Web Bluetooth) or entered by
  hand, with trends, goals, a comparison report, history with tags, CSV export and import of Weighline backups. Readings
  sync and are backed up like the rest of the data. It is a self-contained module that supports more scales through
  drivers: see `docs/body.md`. On Android it asks for the Nearby devices permission at the first measurement (Android 11
  and older: location, which they require to find any Bluetooth device).
- Body pages show all of their sections before there is any data, with dashes and empty bars where the values will be,
  and a message in place of empty lists. The report does the same for what a reading lacks, such as body composition after a weight-only reading.
- Body readings say which device they come from: filled in by itself for a Bluetooth scale, and an optional Device field
  for readings entered by hand or imported from a body report. It shows in the history, the reading details, the report
  and the CSV export.
- Categories can store several records per day, one field each (`fieldPrefixes`), so records from different devices merge.

### Changed

- Move is renamed Walk on screen and gets an orange theme. Training takes the red that Move used. Addresses
  (`#/move/...`, `#/settings/move`), stored data and the sync protocol still use `move`.
- Training opens on Progress, under a banner like the other categories' with this week's and the last 30 days'
  sessions and a button to start or resume a session. Its tabs are now Progress, History, Exercises, Today and
  Settings. While a session is open, Training opens on Today instead. The sidebar's category links now open each
  category's current landing tab.
- Training progress periods add 7 days and 1 month, and 1 month is the new default. The Training chart now covers
  the chosen period, grouped by day, week, month or year as suits it (3 months offers weeks or months), instead of
  its own twelve weeks or months. Session mix is replaced by a folded *Share by type* under that chart, which follows
  the chart's measure. A period of months that starts on the 31st now begins on the last day of a shorter month, not
  early the month after.
- Body cards in Overview, History and Body report now remember their open or closed state on each device.
  All measurements starts collapsed.
- The Android app uses Capacitor 9 and requires Android 8.0 (API 26) or newer. Building it now takes
  Node.js 24+ and the Android 37 SDK. Java and JavaScript now share sleep reminder
  test cases, and the Android workflow runs lint.

- The systemd service is now called `lifestyle-assistant` (was `habit-tracker`), and deploys restart it by that name.
  An existing VM must rename its service first: see `docs/deployment.md`, *Renaming an older `habit-tracker`
  service*.
- Windows helper scripts moved out of the project root: `start.bat` is now `scripts/windows/start.bat`, and
  `deploy-android.bat`, `deploy-android-release.bat` and `deploy-android.ps1` are now in `mobile/scripts/`.
- `DEPLOY.md` moved to `docs/deployment.md`, and `docs/FUTURE_FEATURES.md` to `docs/roadmap.md`. `docs/README.md`
  lists the documentation.
- The web client builds every page with an `html` tagged template that escapes each value it is given, and writes
  markup only through one function that accepts nothing else. Before, each page had to remember to escape user text
  itself. The pages look the same.
- API: a known path called with an unsupported method now answers 405 with an `Allow` header (it was 404 for most
  paths). `docs/openapi.yaml` documents every status code, and a test keeps it in step with the server's routes.
- The server forgets the ids of applied sync mutations after 30 days, at startup and then daily. A retried
  mutation is recognised for that long; before, the ids were kept forever.
- The web client's stylesheet `public/app.css` is now five files in `public/css/` (base, components, pages, sleep,
  move), loaded in that order. Rules for classes that no page uses were removed. The pages look the same.
- Sleep pages now live under `#/sleep/<page>` (`#/sleep/dashboard`, `#/sleep/stats`, `#/sleep/history`, `#/sleep/log`,
  `#/sleep/assist`), matching Move (`#/move/overview`, `#/move/trends`). Every previous address (`#/dashboard`,
  `#/stats`, `#/history`, `#/log`, `#/assist`, `#/goals`, `#/activity/*`, `#/move/stats`, `#/move/history`,
  `#/settings/activity`) still works and redirects cleanly to its canonical address.

### Deprecated

- The `ht.serverUrl`, `ht.apiToken` and `ht.clientId` browser storage keys from the Habit Tracker era. They are still
  copied to the `la.*` keys on first read; this migration will be removed after 2027-12-11.
- Calling `DELETE /api/v1/entries/:dateKey` (or the `entry.delete` sync mutation) without `category` or `fields`. It
  still clears `sleep` fields for backwards compatibility; pass `?category=sleep` (or `category: "sleep"`) explicitly
  instead.

### Fixed

- The Body header now fills the rounded top of its home summary card, matching the other categories.
- Sleep Guard sends the original UTC edit time, preserves pending sessions until the web outbox accepts
  them and replays an unanswered write without adding its interruption minutes twice.

- Move overview: a week a little behind pace (at least 60% of the steps expected so far) shows the amber "behind
  pace" pill and bar again. Every week 500 or more steps behind was shown in red.
- Move quick entry (`#/move/log/:date`): closing the steps dialog no longer reopens it when a remote sync update
  arrives.
- Move goals: turning off "Show approximate walking distance" hides the unit and stride fields again.
- Backend connection settings: no more "Updated from another device" message when the page is opened on a new
  device. That page shows none of the synced data.
- An impossible date in the address, such as `#/dashboard/2026-02-30`, now opens today instead of showing a day that
  does not exist (the app showed it as "Mon, Mar 2"). The app and the server now share one date check.

### Security

- Short messages (toasts) are shown as plain text. A sync error message from the server, shown after "Sync now",
  was inserted into the page as HTML.
- Chart tooltips escape series names and values.

## [2.1.0] - 2026-12-12

A release about safety, tests and predictable deploys. The app looks and works as in 2.0.0, apart from the fixes
below.

### Added

- `npm run demo` starts the app with fictional demo data in a temporary folder.
- `npm run dev` restarts the server when a file changes. `npm start` and `npm run dev` read an optional `.env` file.
- Each deploy backs up the database first (`data/backups/pre-deploy-*.db`) and `scripts/backup-db.mjs` makes such a
  copy while the server runs.
- A manual run of the deploy workflow can deploy an earlier tag or commit, to roll back a release.
- MIT license, `SECURITY.md`, this changelog.

### Changed

- **Node.js 22.13 or later is required** (the first 22.x where `node:sqlite` needs no flag).
- The server refuses to start with an unsafe or invalid configuration, for example a non-loopback `HOST` without
  `API_TOKEN`, or an invalid `PORT`. Set `ALLOW_NO_TOKEN=1` to accept the risk.
- CORS only allows the Android app, `localhost` and the origins listed in `CORS_ORIGINS`.
- API writes must be sent as `application/json`, and dates must be real calendar dates.
- Deploys run the exact commit that CI tested and fail unless `/api/v1/health` reports the new version.
- The Android app's version now follows the app (`versionName` 2.1.0, `versionCode` 20100), so it installs over
  the 2.0.0 build (`versionCode` 1).
- The offline cache is named after the version and a hash of the client files, so each change refreshes it.

### Removed

- The legacy `GET /api/data` and `PUT /api/data` endpoints. Use `GET /api/v1/export` and `POST /api/v1/import`.

### Fixed

- The Move steps dialog threw when opened, so steps could not be saved from it.
- Sync changes that the server rejects are dropped and reported in the backend settings, instead of being resent
  forever.
- A malformed stored threshold falls back to its default instead of giving wrong or `NaN` sleep scores.
- A request body over the size limit gets a 413 answer instead of a dropped connection.

### Security

- Static files are sent with security headers and a Content-Security-Policy.
- Unexpected server errors are logged on the server and answered with a generic 500, without internal details.
- A replace-mode import first saves the current data to `data/backups/pre-import-*.json`.
- Android backup of the app's data is disabled.
- CI runs a dependency audit, and Dependabot proposes weekly updates.

## [2.0.0] - 2026-12-11

The first tagged version, as deployed before the December 2026 audit. Earlier history (a habit tracker with JSON
storage, from 2026-12-04) was not released separately.

### Added

- Offline-first sync: a Node.js server storing data in SQLite (`node:sqlite`) with field-level last-write-wins
  merging across devices, live updates over server-sent events, and the `/api/v1` API described in
  `docs/openapi.yaml`.
- Android app (Capacitor) with a bedtime wind-down notification, a full-screen bedtime alert, the overnight Sleep
  Guard and a Permissions page.
- Move category: daily steps around a weekly rhythm, with goals, records and 1-week to multi-week trends.
- Landing page with categories and a Summary view with the sleep score calendar; Settings, Profile and Data pages.
- Sleep: guided check-in (assisted fill), time-aware quick stamps, statistics with full-page graphs, history, and a
  weekly summary with a graph mode.

### Changed

- Renamed from Habit Tracker to Lifestyle Assistant, and refocused on sleep (removed features are listed in
  `docs/FUTURE_FEATURES.md`). Data from `data/data.json` and `data/habits.db` is migrated on first start.

[Unreleased]: https://github.com/AlexandreMorinvil/lifestyle-assistant/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/AlexandreMorinvil/lifestyle-assistant/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/AlexandreMorinvil/lifestyle-assistant/releases/tag/v2.0.0
