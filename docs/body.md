# The Body module

Body tracks weight and body composition, measured with a Bluetooth scale or entered by hand. It started as a separate
prototype, Weighline, and is now a category like Sleep and Move. This page says what belongs to it, how it stores data,
and how to extend it, mainly with other scales.

## What belongs to it

Almost everything is in one folder, `public/js/categories/body/`:

| Path | What it holds |
| --- | --- |
| `index.js` | The category definition: pages, home card, settings, CSV columns. The only file the rest of the app imports |
| `types.js` | The types of the module, including the contract of a scale (`ScaleDriver`) |
| `model/` | Pure logic, no page access: metrics and units, readings, scores and goals, trend lines, import and export |
| `scales/` | Everything about scales: `registry.js` lists them, `transport.js` talks Bluetooth, `measure.js` runs a measurement |
| `scales/<id>/` | One folder per scale model: how it is found, how its packets are decoded, its body composition equations |
| `store.js` | The only file that reads and saves the app's synced data |
| the other files | Pages (`overview.js`, `history.js`, `report.js`, `settings-page.js`), dialogs, and the parts they share |

The parts outside that folder, because the app or Android needs them elsewhere:

| Path | What it holds |
| --- | --- |
| `public/css/body.css` | All of its styles, including its colours |
| `public/js/body-bridge.js` | The link to the Android plugin, also used by the Permissions page |
| `mobile/android/app/src/main/java/com/lifestyleassistant/app/body/` | The Android plugin: Bluetooth sessions, the permission, saving files |
| `tests/unit/body/`, `tests/e2e/body.spec.mjs`, `tests/fixtures/body/`, `tests/helpers/scale-packets.mjs` | Its tests and synthetic scale packets |

The app knows about Body only through these lines: `BODY_CATEGORY` in `public/shared/categories.js`, the import in
`public/js/categories/registry.js`, the stylesheet link in `public/index.html`, the file list in `public/sw.js`, the
permission group in `public/shared/permissions.js`, the permission status in `public/js/permissions.js`,
`registerPlugin(BodyPlugin.class)` in `MainActivity`, and the Bluetooth permissions in `AndroidManifest.xml`. The demo
data (`scripts/seed-demo.mjs`) also uses its model.

## How data is stored

- **Readings** are fields of the day entry, one field per reading: `bodyReading_<id>`. Two devices that each add a
  reading on the same day therefore both keep theirs, and deleting one never touches another. The server needs no
  table or migration for it.
- **Details, goals and units** are the settings section `body` (see `BodySettings` in `types.js`).
- Both sync like the rest of the app, and are part of its JSON backups and server backups.
- Weight is stored in grams. A reading keeps the height it was measured with, so a later change of height never
  changes old results.
- Every reading can say which device it comes from. One measured over Bluetooth stores the id of its scale (`scale`);
  for one typed in or imported, the person can enter a name (`device`). `deviceName()` in `scales/registry.js` gives the
  name to show for both.
- A measurement that is missing stays absent. It is never stored as zero.
- The raw electrical values of the scale are used once to estimate the body composition, and are never stored.

## Pages without data

Every section is drawn by the same code with or without readings, so an empty page has the shape it will have later.
`valueAt()` and `valueHtml()` accept a missing reading and give a dash, and an empty list says so in a short
message. A new section should do the same instead of hiding itself, and must never show made-up values.

## Adding a scale

1. Create `scales/<id>/index.js` that exports a `ScaleDriver`:
   - `bluetooth`: the manufacturer id and data that identify the scale, its service, and the characteristics to listen
     to. The same profile drives Web Bluetooth and the Android plugin, so **no Java is needed** for a scale that only
     has to be listened to.
   - `createDecoder()`: turns packets into `live` and `settled` weights, and into raw body composition inputs.
   - `composition`: who the equations cover and how to estimate from the raw inputs, or `null` for a scale that only
     weighs.
   - `instructions`: what to tell the person on the scale.
2. List it in `scales/registry.js`. With more than one scale, Body settings shows a choice of model.
3. Add the new files to `SHELL_ASSETS` in `public/sw.js` and run `npm run sync-version`.
4. Test the decoder with recorded or synthetic packets, as in `tests/unit/body/scale-sampo.test.mjs`.

The app only listens. A scale that needs commands sent to it, pairing, or a history download needs additions to
`scales/transport.js` and `ScaleSession.java`.

## Other extensions

- **Another line on the trend chart**, such as a projection: add it to `TREND_LINES` in `model/trend-lines.js`. It can
  be a level or a series of points, and gets its own on/off button.
- **Another measurement**: add it to `SECTIONS` in `model/metrics.js`. Forms, trends, the report list and the CSV
  export pick it up. Never change the unit or meaning of an existing key, because old readings use it.

## The SAMPO BF-Z2401BL

The decoder and equations are an independent implementation based on the owner's own research (packet layout,
composition equations and the vendor comparison), which stays in the Weighline prototype folder, outside this
repository. No vendor code, library or cloud service is used.

- A body composition result is accepted only when it matches the settled weight, unit and display of the same session.
  Records stored in the scale are ignored. Otherwise only the weight is kept, and the screen says why.
- The equations cover adults from 18 to 120 years who are at least 140 cm tall. The scale does not say which version of
  the algorithm it uses: version 2.2.2 is assumed, and saved with each reading (`model.revision`).
- Values marked *Approximate* come from fixed proportions, because the equations gave an implausible result.
- The estimates have no clinical validation.

If a measurement fails, **Technical details** in the dialog shows packet counts and the reason. It never contains
readings or device identifiers.

## Moving from Weighline

In Weighline, open **Manage data → Back up profile (JSON)**. Then choose that file in **Body settings → Import from
Weighline**. Each reading keeps its id, so importing a newer backup later only adds what is new. Weighline's profiles
became one history here: import only your own.
