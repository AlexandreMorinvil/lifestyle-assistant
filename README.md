# 🌙 Lifestyle Assistant

A self-hosted, offline-first personal tracker for **sleep, movement, body measurements and training**. It began as a replacement for a
personal habits spreadsheet and grew into a small full-stack app: a zero-dependency Node.js server with SQLite, a
progressive web app, and an Android app (Capacitor) with native bedtime reminders. Changes sync
across devices with field-level conflict resolution.

It is a single-user project, meant to run on your own machine or on a private server reachable only from your own
devices (see [docs/deployment.md](docs/deployment.md)).

## Features

### Sleep

| Page | What it does |
| --- | --- |
| **Dashboard** | Daily sleep score, last night's sleep, sleep debt, logging streak, today at a glance, weekly progress, insights and a score calendar. Past days can be opened from the calendar |
| **Log** | Log a day: wake-up and out-of-bed times, night disruptions, nap, bedtime, screen time in bed and notes. Includes a guided step-by-step fill, quick "stamp now" actions, a live score preview, and `Ctrl+S` to save |
| **Statistics** | Period summary against your objectives, charts with ideal/goal/critical lines and 7-day averages, a weekly summary (table or graph) and a calendar heatmap |
| **History** | All logged days, searchable by note or date. Click a row to edit that day |
| **Settings** | Objectives (ideal / goal / critical thresholds, nightly sleep need) and Android sleep reminders |

### Move

Daily step tracking: a weekly overview with daily and stretch goals, weekly pace and streaks, trends from
1 week to 1 year (or all time), personal records, optional distance estimates, step goals, and opt-in automatic
daily step counting on Android (zero location permissions) with manual corrections, offline recovery, and phone
transfer.

### Body

Weight and body composition, measured with a Bluetooth scale (SAMPO BF-Z2401BL) in the Android app or a browser with Web
Bluetooth, or entered by hand: trends of more than 60 measurements, weight and body fat goals, a report that compares two
readings with range bars and body maps, history with tags and notes, CSV export and import from Weighline. The module is
self-contained and made to support more scales: see [docs/body.md](docs/body.md).

### Training

Start or resume a workout, log sets and rest times, plan sessions on the calendar, and review personal bests
and exercise charts. The Training card shows the last session and recent counts. Training uses Body weight
readings when available. For Sports Tracker backups, open **Training → Settings → Export & import**.
See [the module guide](modules/training/README.md) for backups, sync and development.

### Across the app

- **Offline-first sync:** every client keeps its data in IndexedDB and queues changes while offline. Changes sync
  as field-level diffs (plus capability-gated Move counting operations), and other devices are notified live over
  Server-Sent Events.
- **Installable PWA** with an offline app shell, light and dark themes.
- **Android app** (Capacitor) with native wind-down and bedtime notifications, an optional overnight "sleep
  guard" that notices when the screen is turned on during your sleep window, and opt-in automatic daily step
  counting using the hardware step counter or accelerometer fallbacks without location permissions.
- **Data:** JSON backup and restore, CSV export, and automatic daily server-side JSON + gzipped full SQLite
  snapshot backups (last 30 kept).
- **Optional Bearer-token auth** on the API.

Features that existed in earlier versions (work and focus, mood, habits, gamification) are **not implemented** at the moment. Their former design is documented in
[docs/roadmap.md](docs/roadmap.md).

## Architecture

```text
 Browser / PWA ─┐                                    ┌──────────── Node.js server ────────────┐
                ├─ IndexedDB cache + outbox          │ node:http · REST API + static files    │
 Android app ───┘        │                           │ field-level last-write-wins merge      │
 (Capacitor WebView      │  POST /api/v1/sync  ───►  │ idempotent mutations (by mutation id)  │
  + native Java          │  ◄─── changes since rev   │ node:sqlite (WAL) · data/lifestyle.db  │
  reminder plugin)       │  ◄─── SSE "sync" events   │ daily JSON backups · data/backups/     │
                                                     └────────────────────────────────────────┘
```

- **Server** (`src/server/`): plain `node:http`, no npm dependencies. Each entry field and settings property carries
  its own timestamp, so concurrent edits from two devices merge per field instead of overwriting whole days. A global
  revision counter lets clients pull only what changed since their last sync. The API is a route table
  (`routes.js`) of small handlers (`handlers/`); the database schema is a list of numbered migrations applied at
  startup (`storage/schema.js`).
- **Shared domain logic** (`public/shared/`): scoring, statistics, insights, reminders, activity calculations and
  date-key validation are pure ES modules with no DOM access. The browser and the server both import them, and the unit tests run them under
  `node --test`.
- **Client shell** (`public/`) uses vanilla ES modules and runs directly from the checkout. Charts are hand-rolled SVG. Each
  tracking category (`js/categories/<id>/`) exports a `CategoryDefinition` assembled in `js/categories/registry.js`
  (with shared field metadata in `shared/categories.js`), which drives the router, sidebar, home page, theme, settings
  and CSV export. Imports only point down the layers: `js/app.js` and `js/startup/` (startup) → `js/core/router.js` →
  pages (`js/views/`, `js/categories/`) → `js/ui/` (widgets) → `js/core/` (state, data, dates) → `shared/`; views, the
  router and `app.js` reach categories only through `js/categories/registry.js`. A test checks this and that there are
  no import cycles. The stylesheets in `css/` follow the same split and load in cascade order: `base.css`,
  `components.css` (for `js/ui/`), `pages.css` (for `js/views/`), then one file per category.
- **Training** (`modules/training/`) has an isolated React and TypeScript client and a record-based sync protocol.
  The compiled browser and server modules are checked in. The normal server and Android builds need no extra setup.
  Daily JSON exports omit Training. Full SQLite snapshots include it.
- **HTML escapes by construction**: pages build markup with the `` html`…` `` tagged template of
  `public/js/core/dom.js`, which escapes every value it is given unless it is itself `html` output (or `raw()` markup,
  used only for the icons). `setHtml()` is the one place that writes `innerHTML`, and accepts nothing else, so
  typed text cannot become markup by accident. A test parses the client to keep it that way.
- **Android** (`mobile/`): Capacitor wraps `public/` as is. A custom Java plugin schedules exact alarms, shows
  full-screen bedtime alerts and runs the optional sleep-guard foreground service.

The REST and sync API is described in [docs/openapi.yaml](docs/openapi.yaml).

## Tech stack

| Area | Technology |
| --- | --- |
| Server | Node.js ≥ 22.13 (`node:http`, `node:sqlite`, `node:test`). No runtime dependencies |
| Web client | HTML, CSS, JavaScript ES modules, IndexedDB, Service Worker. Training uses React, TypeScript, Vite and Dexie |
| Android | Capacitor 9, Java (alarms, notifications, foreground service) |
| Tooling | Development only: ESLint, Prettier, TypeScript (JSDoc checks and Training types), Playwright and fake-indexeddb for tests. Python 3 (standard library only) for the spreadsheet importer |
| CI/CD | GitHub Actions: lint, type check, tests with coverage on Node 22 and 24, browser and Python tests, Android build, dependency audit; then deploy of the tested commit over Tailscale SSH with a health check. Dependabot for updates |

## Getting started

**Requirements:** Node.js **22.13 or later** (the first 22.x where the built-in `node:sqlite` module needs no
flag); `.nvmrc` selects 22. CI also tests Node 24. Running the app needs nothing from npm: the server has no runtime
dependencies.

```bash
git clone https://github.com/AlexandreMorinvil/lifestyle-assistant.git
cd lifestyle-assistant
npm start            # or: node server.js   (on Windows you can also double-click scripts\windows\start.bat)
npm run dev          # the same, restarting when a server file changes
```

Then open <http://localhost:4321>. The server creates `data/lifestyle.db` on first start. `data/` is git-ignored.

Node prints `ExperimentalWarning: SQLite is an experimental feature` at startup. This is expected with `node:sqlite`
on Node 22.

To try the app with fictional data instead of your own, run `npm run demo`. It starts the server on a temporary data
folder filled with 120 nights of generated sleep and step data for "Alex" (ending on 2026-06-30), and deletes the
folder when you stop it with Ctrl+C. Your `data/` folder is never touched.

### Development setup

To change the code, run `npm install` once. It installs the development tools only (ESLint, Prettier, TypeScript,
Playwright and fake-indexeddb, listed under `devDependencies`); the app itself still runs without them.

| Command | What it does |
| --- | --- |
| `npm run check` | Lint, formatting check, type check, and tests with coverage minimums. Run it before pushing |
| `npm run dev` | Starts the server and restarts it when a server file changes (`node --watch`) |
| `npm run sync-version` | Copies the version from `package.json` into the other files that state it, and renames the offline cache. Run it after changing any file in `public/` (a test reminds you) |
| `npm run lint` / `npm run lint:fix` | ESLint (`eslint.config.js`); `lint:fix` fixes what it can |
| `npm run format` / `npm run format:check` | Prettier (`.prettierrc.json`). Markdown files are not formatted |
| `npm run typecheck` | TypeScript checks the JavaScript through JSDoc comments; nothing is compiled |

Type checking is opt-in per file: a file is checked when it starts with `// @ts-check`. All of `public/shared/`, the
client's `public/js/app.js` and every module in `public/js/startup/`, `core/`, `ui/`, `views/` and `categories/`, and
the server are. The data model (entries, settings, sync messages) is described in
[public/shared/types.js](public/shared/types.js). The older client modules directly in `public/js/` (store, sync
engine, API client, charts, Android bridges) are not checked yet.

The one-time Prettier reformat is listed in `.git-blame-ignore-revs`. GitHub skips it in blame views; to do the same
locally, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

### Configuration

All settings are optional environment variables. `npm start` and `npm run dev` also read them from a `.env` file in
the project folder, if there is one (one `NAME=value` per line; variables already set in the environment win). This
works the same on every platform, unlike `PORT=8080 npm start`, which only works in Unix shells. `.env` is
git-ignored: keep `API_TOKEN` there, never in the repository. [`.env.example`](.env.example) lists every variable
with its default; copy it to `.env` to start.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4321` | HTTP port, an integer from 1 to 65535. Any other value stops the server at startup |
| `HOST` | `127.0.0.1` | Bind address. The default only accepts connections from this machine |
| `API_TOKEN` | *(unset)* | When set, `/api/v1/*` requires `Authorization: Bearer <token>`. Enter the same token in the app under **Settings → Backend connection**. **Required** when `HOST` is not a loopback address. Use at least 32 random characters (`openssl rand -hex 32`) |
| `ALLOW_NO_TOKEN` | *(unset)* | Set to `1` to start on a non-loopback `HOST` without `API_TOKEN`. Anyone who can reach the address can then read and change your data |
| `DATA_DIR` | `./data` | Folder for the database and backups |
| `DB_FILE` | `$DATA_DIR/lifestyle.db` | SQLite database path |
| `LEGACY_DB_FILE` | `$DATA_DIR/habits.db` | Database from before the rename to `lifestyle.db` (v2.0.0). If it exists, it is migrated once at startup |
| `KEEP_BACKUPS` | `30` | Number of daily JSON backups to keep |
| `MAX_BODY` | `20971520` | Maximum request body size, in bytes |
| `CORS_ORIGINS` | *(unset)* | Comma-separated extra origins allowed to call the API from another site, matched exactly (for example `https://dev.example:5173`). This is the only way to add origins: by default only the Android app (`https://localhost`, `capacitor://localhost`) and `http://localhost`, `ionic://localhost` are allowed. The web app served by the server itself is same-origin and needs nothing here |
| `CORS_ALLOW_ANY` | *(unset)* | Set to `1` to allow **every** origin. Dangerous: any web page open in your browser could then call the API. For debugging only. `*` in `CORS_ORIGINS` is ignored |
| `LOG_LEVEL` | `info` | `error`, `warn`, `info` or `debug`. `debug` adds one line per API request: method, path, status and duration (never bodies, query strings or headers) |
| `LOG_FORMAT` | `text` | `text` writes one line per message with a timestamp and level; `json` writes one JSON object per line, for log tools |

The server checks these settings at startup and refuses to start, with a message, when they are unsafe or invalid.
The recommended setups are `HOST=127.0.0.1` behind `tailscale serve`, or a non-loopback `HOST` with `API_TOKEN`.
Before a **replace** import, the server saves the current data to `data/backups/pre-import-<timestamp>.json` (the
newest 10 are kept).

See [SECURITY.md](SECURITY.md) for the threat model and how to report a problem.

### Upgrading from older versions

On startup the server migrates older data automatically, once: a `data/data.json` file (v1, first start only,
backed up to `data/backups/data-pre-sqlite-migration.json`) and a `data/habits.db` database (the project's previous
name).

## How the sleep score works

Each metric gets 100 points at **ideal**, 75 at **goal**, and 0 at **critical** or worse. Values in between are
interpolated linearly. The daily score is the weighted average of the metrics you logged:

| Metric | Weight |
| --- | --- |
| Sleep duration | 40% |
| Bedtime | 20% |
| Wake-up | 15% |
| Screen in bed | 15% |
| Out of bed | 10% |

**Night convention:** the *bedtime* logged on day D is for the night that starts on D, and can be after midnight
(for example `01:30`). Sleep duration runs from the bedtime of day D to the wake-up time of day D+1.

## Importing the original spreadsheet

`tools/import_excel.py` imports the sleep columns of a workbook in the original "Habits Template" layout. Use
`--server` to send the result to a running server:

```bash
python tools/import_excel.py "path/to/Habits Template.xlsx" --server http://localhost:4321
python tools/import_excel.py "path/to/Habits Template.xlsx" --server http://localhost:4321 --token <API_TOKEN>
```

Without `--server`, the script only writes `data/data.json`. The server reads that file **only on its very first
start**, when the database is still empty. `--force` overwrites the sleep fields of days already in that JSON file.

## Android app

Building the APK requires Node.js 24 or later, JDK 21 and the Android 37 SDK. The app runs on Android 8.0
and newer. See [mobile/README.md](mobile/README.md) for setup, reminders, tests and server connection.

## Deployment

[docs/deployment.md](docs/deployment.md) explains how to host the server 24/7 on a Google Cloud *Always Free* VM, reachable only
from your own devices through Tailscale, with automatic deploys from GitHub Actions.

## Tests

```bash
npm test               # unit, integration and client tests (fast, no browser)
npm run test:coverage  # the same with a coverage report; fails below the minimums
npm run test:e2e       # browser tests (Playwright, Chromium)
npm run test:all       # npm test, then the browser tests
npm run test:py        # spreadsheet importer tests (Python standard library)
npm run check          # lint, formatting, types and tests with coverage, as in CI
```

The browser tests need Chromium once: `npx playwright install chromium`. If that download is not possible, run them
in the installed Chrome with `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`.

| Folder | What it tests | Runner |
| --- | --- | --- |
| `tests/unit/` | Pure logic: scoring and statistics, insights, assisted fill, reminders, activity, dates, charts, demo data, and the Body module (`body/`: scale packets, measurements, scores, import and export). Also the client's module structure (no import cycles, layered imports) and its HTML rules (markup only through `html` and `setHtml()`). The server logger, and that `docs/openapi.yaml`, the README settings table and `.env.example` match the code | `node:test` |
| `tests/integration/` | Server, SQLite and HTTP: storage, schema and legacy migrations, routing (404, 405), housekeeping, request logging, sync, auth, SSE, imports, security headers, CORS, static files, body limits, backups | `node:test` |
| `tests/client/` | The browser-side store (`public/js/db.js`, `sync.js`) against a real server, with IndexedDB from fake-indexeddb; the page title of every route; day headings, the `html` template and the shared HTML helpers of `public/js/ui/` | `node:test` |
| `tests/e2e/` | The app in Chromium: every route, logging, guided fill, offline sync, two devices, export/import, theme, steps, sidebar, collapsible cards, bedtime stamp, Sleep statistics and expanded charts, past days, history search, objectives, Move overview, steps dialog, calendar and trends, goals, home, profile, settings and backend connection, CSV export, names and notes containing markup, Body with a simulated scale | Playwright |
| `tools/tests/` | The spreadsheet importer, with synthetic workbooks | `unittest` |

Shared helpers live in `tests/helpers/` (`startTestServer()` starts the app on a random port with its own temporary
data folder) and fixtures in `tests/fixtures/`. `tests/fixtures/demo.json` is generated by
`node scripts/seed-demo.mjs --out tests/fixtures/demo.json`; a test fails if it no longer matches the generator.

Two tests guard the release files: `tests/unit/version.test.mjs` fails when a file disagrees with the version in
`package.json`, and `tests/unit/sw-assets.test.mjs` fails when a client script is missing from the service worker's
offline list (`SHELL_ASSETS` in `public/sw.js`) or the list names a file that does not exist.

Each browser test starts its own server, seeded with the demo data, and freezes the browser clock at
2026-06-30 20:00 UTC, so "today" always matches the data. A test fails if the page logs a console error or throws.
CI uploads the Playwright report and traces when a browser test fails.

Coverage is measured on `src/`, `public/shared/` and the client store. The rest of `public/js/` is covered mainly by the
browser tests, which do not measure coverage. Android CI runs JUnit, lint and a debug build. JavaScript and
Java share the cases in `tests/fixtures/reminders/` for alarm times and overnight screen sessions.

## Project structure

```text
server.js              Server entry point
src/server/            HTTP server, route table and router, config, logger, sync, SSE hub
  handlers/            One module per API area: health, sync, events, entries, settings, export/import
  storage/             SQLite: schema migrations, repository, backups, migrations from the Habit Tracker era
public/                Web client (served as is, also packaged into the Android app)
  css/                 Stylesheets: base (tokens, layout), components (ui/ widgets), pages (views/), sleep, move, body
  js/                  app.js (startup), IndexedDB store, sync engine, API client, charts, Android bridges
    startup/           Startup wiring split out of app.js: the Android app integration
    core/              Shared state, data helpers, dates, UI preferences and the hash router
    ui/                Reusable widgets: icons, toasts, sidebar, collapsible cards, dialogs, segmented controls,
                       period navigation, progress bars, theme
    categories/        Category registry (registry.js) plus one self-contained folder per category
      sleep/           The Sleep category definition and pages: dashboard, log, guided fill, stats, history, settings
      move/            The Move category definition and pages: overview, steps dialog, calendar and trends, goals
      body/            The Body module: pages, model/ (pure logic) and scales/ (one folder per scale). See docs/body.md
    views/             The other pages: home, profile, data, and settings (hub, backend connection, Android)
  shared/              Pure domain logic and category metadata (categories.js) shared by client, server and tests
tests/                 unit, integration, client (node:test) and e2e (Playwright) tests
scripts/               Demo data, version sync, release notes, database backup and the server-side deploy script
  windows/             Windows shortcut to start the server
modules/training/      Training source, tests and generated server module
mobile/                Capacitor Android project
  scripts/             Android build-and-install scripts (Windows)
tools/                 Spreadsheet importer and its Python tests
docs/                  Deployment guide, OpenAPI spec, module guides and roadmap (index: docs/README.md)
.github/               CI and deployment workflows, Dependabot, pull request and issue templates
```

## Contributing

- One branch per change (`step-NN-short-name` while the improvement plan is in progress). Open a pull request into
  `main` and merge once CI is green. Merging to `main` deploys to the server.
- Commit messages are short imperative sentences, for example "Add …" or "Fix …".
- Never commit `data/`, `.env*` files, keystores or real data exports.
- Record user-visible changes under *Unreleased* in [CHANGELOG.md](CHANGELOG.md).

### Adding a category and data conventions

See [docs/adding-a-category.md](docs/adding-a-category.md) for the full walkthrough. Three rules keep the shared
per-day entry document safe as categories are added:

- **Field names are camelCase and specific** (`moodScore`, not `score`), enforced by `tests/unit/categories.test.mjs`,
  which also checks that no field or default objective key belongs to two categories.
- **Fields from removed or unknown categories are kept untouched** by every client and by per-category deletes.
- **Never change the meaning of an existing field.** Add a new field and migrate or fall back to the old one (listed in
  `legacyFields`).

### Changing the server

- **A new API endpoint**: write the handler in `src/server/handlers/` (it receives `{ req, res, url, params, body,
  ctx }` and returns the JSON body, or throws `HttpError`), add one line to `src/server/routes.js`, and document it in
  `docs/openapi.yaml` with its handler's name as `operationId`. `tests/unit/openapi-parity.test.mjs` fails until the
  route table and the spec agree, including the status codes each route can return.
- **A database schema change**: append a migration with the next version number to `migrations` in
  `src/server/storage/schema.js`, and test it on a database that has data. Never edit, reorder or remove a released
  migration: databases that already ran it will not run it again. Each migration runs in a transaction at startup,
  after the server backs up the database; an older build then refuses to open the migrated database, so mention the
  change in the CHANGELOG.
- **A new setting**: read it in `createConfig()` (the only code that reads `process.env`), check it in
  `validateConfig()`, and add it to the configuration table above and to `.env.example`. A test checks all three.

### Windows helper scripts

The `.bat` files are shortcuts for Windows; double-click them or run them from any folder. Every one has a
command that works anywhere:

| Windows shortcut | Same thing on any platform |
| --- | --- |
| `scripts/windows/start.bat` | `npm start`, then open <http://localhost:4321> |
| `mobile/scripts/deploy-android.bat` | In `mobile/`: `npm run cap:sync`, then `./gradlew installDebug` in `mobile/android/` (see [mobile/README.md](mobile/README.md)) |
| `mobile/scripts/deploy-android-release.bat` | The same with `installRelease`, after the release signing setup |

### Versions and releases

The version lives in `package.json`; `npm run sync-version` copies it to the Android app, the mobile package, the
OpenAPI file and the offline cache name. Versions follow [semantic versioning](https://semver.org):

- **major**: a breaking change to the sync protocol or the API, or a data migration that older clients cannot read
- **minor**: new features, categories or endpoints
- **patch**: fixes

To release, like any change, through a pull request:

1. On a branch `release-X.Y.Z` from an up-to-date `main`: in [CHANGELOG.md](CHANGELOG.md), add a
   `## [X.Y.Z] - <date>` heading under *Unreleased*, so the entries move into it, and update the links at the bottom.
2. `npm version minor --no-git-tag-version` (or `major` / `patch`). It updates `package.json`, its lockfile and,
   through `npm run sync-version`, every other version file. Commit everything as "Release X.Y.Z".
3. Open the pull request and merge it when CI is green. The merge deploys.
4. Tag the merge commit and publish the release, with the CHANGELOG section as notes:

   ```bash
   git switch main && git pull
   git tag -a vX.Y.Z -m "Release X.Y.Z" && git push origin vX.Y.Z
   node scripts/release-notes.mjs > notes.md
   gh release create vX.Y.Z --title vX.Y.Z --notes-file notes.md
   ```

A test fails if CHANGELOG.md has no section for the version in `package.json`. Without `--no-git-tag-version`,
`npm version` also commits and tags on the branch; that works too, but the tag then points to the branch commit
rather than to the merge commit that was deployed.

Container images (Docker) are not provided; the server needs only Node.js, so one would be easy to add.

## License

[MIT](LICENSE)
