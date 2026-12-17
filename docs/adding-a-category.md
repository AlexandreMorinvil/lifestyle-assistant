# Adding a category

Each tracking category (Sleep, Move, Body, and future ones such as Mood, Work or Habits) is a self-contained module behind
the `CategoryDefinition` contract in [`public/shared/types.js`](../public/shared/types.js). Adding a new category does
**not** require edits to the router, sidebar, home page, theme helper, Data CSV export, settings hub, `index.html`, or
the server.

## What you touch

For a category with id `<id>` (a lowercase slug, for example `mood`):

1. **Shared metadata** — add one entry to `SHARED_CATEGORIES` in [`public/shared/categories.js`](../public/shared/categories.js).
2. **Pure domain logic (optional)** — put scoring, statistics and helpers in `public/shared/<id>.js` (no DOM access, so
   unit tests and the server can import them).
3. **Category folder** — create `public/js/categories/<id>/index.js` (and any page modules next to it) exporting a
   default `CategoryDefinition`.
4. **Client registry** — import the definition and add it to `categories` in
   [`public/js/categories/registry.js`](../public/js/categories/registry.js) in the display order you want.
5. **Offline cache** — list the new file(s) in `SHELL_ASSETS` in [`public/sw.js`](../public/sw.js), then run
   `npm run sync-version`.
6. **Optional stylesheet** — only if the category needs custom layout beyond `base.css`, `components.css` and
   `pages.css`: add `public/css/<id>.css`, link it in `public/index.html`, list it in `public/sw.js` and in
   `tests/unit/sw-assets.test.mjs`, and run `npm run sync-version`.
7. **Tests** — add unit tests for any pure logic in `tests/unit/` and browser tests in `tests/e2e/`.

## Step by step

### 1. Register shared metadata (`public/shared/categories.js`)

The server and the client share one source of truth for category ids, entry field ownership and default objectives:

```js
/** @type {SharedCategory} */
export const MOOD_CATEGORY = Object.freeze({
  id: 'mood',
  fields: Object.freeze(['moodScore', 'moodNote']),
  legacyFields: Object.freeze([]),
  defaultObjectives: Object.freeze({
    moodTarget: Object.freeze({ goal: 4, ideal: 5 }),
  }),
});

export const SHARED_CATEGORIES = Object.freeze([SLEEP_CATEGORY, MOVE_CATEGORY, BODY_CATEGORY, MOOD_CATEGORY]);
```

This single registration automatically enables:

- `mergeSettings()` default objective merging (`public/shared/stats.js`)
- `DELETE /api/v1/entries/:dateKey?category=<id>` on the server
- `{ type: 'entry.delete', dateKey, category: '<id>' }` sync mutations (server and client outbox)
- Field ownership and naming checks in `tests/unit/categories.test.mjs`

### 2. Implement the category (`public/js/categories/<id>/index.js`)

Every file under `public/js/categories/` must start with `// @ts-check` and a one-line description comment, build
markup only through `` html`…` `` and `setHtml()` from `core/dom.js`, and import only from its own folder, `ui/`,
`core/` and `shared/` (enforced by `tests/unit/client-imports.test.mjs` and `tests/unit/client-html.test.mjs`).

```js
// @ts-check
// Mood category definition: metadata, routes, home card and data predicate.
import { MOOD_CATEGORY } from '../../../shared/categories.js';
import { entries, saveEntries } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';

function renderMoodOverview() {
  const today = todayKey();
  const score = entries()[today]?.moodScore ?? '—';
  setHtml(
    main,
    html`
      <div class="page-head"><h1>${ico('sparkles')} Mood</h1></div>
      <section class="card"><p>Today: <strong>${score}</strong></p></section>
    `,
  );
}

/** @type {import('../../../shared/types.js').CategoryDefinition} */
const mood = {
  ...MOOD_CATEGORY,
  name: 'Mood',
  description: 'Daily mood & notes',
  icon: 'sparkles', // any icon key in public/js/ui/icons.js
  theme: {
    accent: '#2d8a68',
    cardBg: 'linear-gradient(135deg, #1f6d52 0%, #2d8a68 100%)',
    className: 'cat-mood',
    themeColor: { light: '#2d8a68', dark: '#1a523e' },
  },
  defaultRoute: 'overview',
  routes: [
    {
      path: 'overview',
      title: 'Overview',
      nav: true,
      icon: 'dashboard',
      pageTitle: 'Mood',
      readOnly: true,
      render: () => renderMoodOverview(),
    },
  ],
  homeCard: {
    metrics: () => {
      const val = entries()[todayKey()]?.moodScore;
      return [{ label: 'Today', value: val == null ? '—' : String(val) }];
    },
    // Optional: add `summary: { subtitle, legendHtml, render }` for the Home Summary tab.
  },
  // Optional: add `settings: { hubTitle, hubDescription, title, render, subPages? }` to get
  // `#/settings/<id>`, a Settings hub card and a Settings tab in the category top bar.
  // Optional: add `csv: { extraColumns, formatField }` for computed CSV columns.
  hasData: (entry) => Boolean(entry && (entry.moodScore != null || entry.moodNote)),
};

export default mood;
```

### 3. Register on the client (`public/js/categories/registry.js`)

```js
import sleep from './sleep/index.js';
import move from './move/index.js';
import body from './body/index.js';
import mood from './mood/index.js';

export const categories = Object.freeze([sleep, move, body, mood]);
```

Everything wires up automatically:

| Consumer | What it gets from your definition |
| --- | --- |
| Hash router (`core/router.js`) | `#/<id>/<route.path>`, bare `#/<id>` redirect, breadcrumb, top nav tabs, tab titles, resize & remote-change re-renders |
| Sidebar (`ui/sidebar.js`) | Navigation item with `name`, `description`, `icon`, `theme.accent` and active highlight |
| Home page (`views/home.js`) | Category card (`homeCard.metrics`, `theme.cardBg`) and optional Summary card (`homeCard.summary`) |
| Theme (`ui/theme.js`) | `data-category="<id>"`, `--accent`, and `<meta name="theme-color">` for light/dark modes |
| Settings (`views/settings/`) | `#/settings/<id>` (and `subPages`) plus a Settings hub card whenever `settings` is defined |
| Data export (`views/data.js`) | Logged-day count (`hasData`) and CSV columns (`fields`, plus any `csv.extraColumns`) |

### 4. Update the offline cache and verify

Add every new client file under `public/` to `SHELL_ASSETS` in `public/sw.js`, then run:

```bash
npm run sync-version
npm run check
npm run test:e2e
```

## Categories with their own records

[Training](../modules/training/README.md) is an example of a category where sessions, exercises and plans have
independent identities. Its shared definition declares `separateRecords: true` and owns no daily fields.
The daily entry delete API rejects such a category. Use this pattern only when a daily entry cannot represent
the data. The registry can inject a narrow read-only interface from another category, as it does for Body readings.

## Data conventions

Entries are stored as one flat JSON object per calendar day (`YYYY-MM-DD`), shared by every category:

- **Field names must be camelCase and specific** (`moodScore`, not `score`). `tests/unit/categories.test.mjs` fails if
  two categories claim the same field (active or legacy) or the same default objective key.
- **Several records per day** get one field each, so that records added on different devices merge instead of replacing
  each other. Declare the prefix in `fieldPrefixes` (Body uses `bodyReading_<id>`, see [body.md](body.md)) and leave
  those fields out of `fields`. Per-category delete clears every field that starts with the prefix.
- **Preserve unknown fields.** When writing a day's entry, merge only the fields owned by your category (like
  `mergeNightLog` and `mergeActivityLog` do) so fields from other or removed categories stay untouched.
- **Never change the meaning of an existing field.** If a field's unit or semantics must change, introduce a new field
  name, keep reading the old one as a fallback, and list the old name in `legacyFields` so per-category delete still
  clears it.
- **Database changes.** Most categories need no SQLite schema changes because entries and settings are JSON documents.
  If a category ever needs a new table or column, append a new numbered migration in `src/server/storage/schema.js`
  (never edit version 1); see *Changing the server* in the [README](../README.md#changing-the-server).
