// @ts-check
// Shared JSDoc type definitions for the data model. This file holds types only: it exports nothing at runtime.
// Use them from another file with:  /** @import { Entry, Settings } from './types.js' */
//
// Conventions used below:
// - Date keys are local calendar days written 'YYYY-MM-DD'.
// - Clock times are 24-hour local times written 'HH:MM'.
// - Timestamps sent to or stored by the server are ISO 8601 strings ('2026-12-12T09:30:00.000Z').

/**
 * One day of tracked data, stored under its date key. Every field is optional: a day may hold only sleep fields,
 * only activity fields, or both. Fields not listed here (archived data from older versions) are kept untouched.
 *
 * Night fields describe the night that *starts* on this day; morning fields describe the morning *of* this day.
 * So the sleep of one night is split across two entries: `bedtime` on day D, `wake` on day D + 1.
 *
 * @typedef {object} Entry
 * @property {string} [bedtime] Night: time the user went to bed, 'HH:MM'. Times before noon belong to the
 *   following calendar day (01:30 means 01:30 on D + 1).
 * @property {number} [screenInBedMin] Night: minutes of screen use in bed.
 * @property {boolean} [screenInBedPending] Night: bedtime was stamped and the screen time is still to be asked.
 * @property {string} [screenNote] Night: free-text note about screen use.
 * @property {string} [wake] Morning: wake-up time, 'HH:MM'.
 * @property {string} [outOfBed] Morning: time the user got out of bed, 'HH:MM'.
 * @property {number} [napMin] Morning: nap duration of the day, in minutes.
 * @property {number} [napHours] Legacy nap duration in hours, replaced by `napMin`. Read-only.
 * @property {boolean} [disrupted] Morning: the previous night was interrupted.
 * @property {number} [disruptedMin] Morning: minutes of sleep lost to interruptions (only when `disrupted`).
 * @property {string} [sleepNote] Morning: free-text note about the night.
 * @property {number} [steps] Activity: step count for the day (0 counts as logged).
 */

/**
 * All entries, keyed by date key ('YYYY-MM-DD').
 * @typedef {Record<string, Entry>} EntriesByDate
 */

/**
 * The thresholds of one objective, as the user sets them. `T` is `number` for amounts (hours, minutes) and
 * `string` ('HH:MM') for clock times.
 * @template T
 * @typedef {object} Thresholds
 * @property {T} ideal Best value: scores 100.
 * @property {T} goal Acceptable value: scores 75.
 * @property {T} critical Worst value: scores 0.
 */

/**
 * Thresholds of one metric converted to numbers (clock times become minutes since midnight), as returned by
 * `tiers()`. Scores are interpolated between them.
 * @typedef {object} Tier
 * @property {number} ideal
 * @property {number} goal
 * @property {number} critical
 * @property {boolean} lowerIsBetter True for metrics where a smaller value is better (bedtime, screen time…).
 */

/**
 * Step goals of the Move category, as stored in settings.
 * @typedef {object} StepObjectives
 * @property {number} goal Daily step goal.
 * @property {number} ideal Daily stretch ("peak") goal.
 * @property {number} weeklySteps Weekly step target.
 * @property {number} activeDaysPerWeek Days per week that should reach the daily goal (1 to 7).
 * @property {boolean} showDistance Show the estimated walking distance.
 * @property {'km' | 'mi'} distanceUnit Unit of the estimated distance.
 * @property {number} strideCm Stride length used for the distance estimate, in centimetres.
 */

/**
 * How naps count, as stored in settings. A nap always counts toward the day's total sleep when the night is logged.
 * @typedef {object} NapOptions
 * @property {boolean} inScore The sleep score's duration part includes the nap (otherwise it scores the night alone).
 * @property {boolean} withoutNight A day with a nap but no complete night (bedtime or wake time missing) counts the
 *   nap alone as its total sleep, instead of counting as a day without sleep data.
 */

/**
 * All objectives (settings section `objectives`).
 * @typedef {object} Objectives
 * @property {Thresholds<number>} sleepHours Hours of sleep per night.
 * @property {number} sleepNeed Hours of sleep needed per night, used for the sleep debt.
 * @property {Thresholds<string>} bedtime Bedtime, 'HH:MM'.
 * @property {Thresholds<string>} wake Wake-up time, 'HH:MM'.
 * @property {Thresholds<number>} outOfBed Minutes between waking up and getting out of bed.
 * @property {Thresholds<number>} screenInBed Minutes of screen use in bed.
 * @property {NapOptions} naps How naps count toward sleep duration and the sleep score.
 * @property {StepObjectives} steps Move category goals.
 */

/**
 * @typedef {object} Profile
 * @property {string} name Display name used in greetings. May be empty.
 */

/**
 * Settings with every default filled in, as returned by `mergeSettings()`.
 * @typedef {object} Settings
 * @property {Profile} profile
 * @property {Objectives} objectives
 */

/**
 * Settings as stored or synced: any section or field may be missing, and unknown sections are kept.
 * @typedef {{ profile?: Partial<Profile>, objectives?: { [K in keyof Objectives]?: Partial<Objectives[K]> },
 *   [section: string]: unknown }} StoredSettings
 */

/**
 * Feature flags advertised by the server in `/api/v1/health` and `/api/v1/sync`.
 * @typedef {object} ServerCapabilities
 * @property {boolean} moveDays Server stores tracked Move day state (`move_days`) and accepts `move.snapshot`,
 *   `move.correct`, and `move.clear`.
 * @property {boolean} moveTransfer Server supports `move.transfer` and active counting-phone epochs.
 * @property {boolean} [precision] Server stores per-date minute/hourly precision detail (`minute_buckets`),
 *   accepts `move.precisionPut`, and serves `GET /api/v1/precision/:dateKey`.
 */

/**
 * Sparse 1-minute passive step bucket: `[minuteOfDay (0..1439), steps (> 0), activeDurationMs (>= 0)]`.
 * @typedef {[number, number, number]} MinuteBucket
 */

/**
 * 24-hour measured rollup derived from sparse minute buckets (or hourly-only storage).
 * @typedef {object} HourlyRollup
 * @property {number[]} steps 24 elements, one per local clock hour (`0..23`).
 * @property {number[]} activeDurationMs 24 elements, active duration in ms per local clock hour.
 */

/**
 * Per-date measured precision record (`minute_buckets`), lazy-fetched on demand via `GET /api/v1/precision/:dateKey`.
 * @typedef {object} PrecisionDayRecord
 * @property {string} dateKey 'YYYY-MM-DD'.
 * @property {number} generation Matches `move_days.generation` at capture; stale generations are dropped.
 * @property {number} rev Server revision of the last update.
 * @property {MinuteBucket[]} buckets Sparse sorted non-zero 1-minute buckets.
 * @property {HourlyRollup} hourly 24-element hourly rollup (`sum(minutes) === sum(hours)` when buckets present).
 * @property {MoveDayCoverage | null} coverage Capture coverage metadata.
 * @property {string} updatedAt UTC ISO 8601 timestamp.
 * @property {string | null} deletedAt UTC ISO 8601 timestamp when cleared/tombstoned, otherwise null.
 */

/**
 * Compact capture coverage metadata for a tracked Move day.
 * @typedef {object} MoveDayCoverage
 * @property {'complete' | 'partial' | 'total_only'} kind
 * @property {string} [tz] IANA timezone name captured with the reading.
 * @property {string} [lastCapturedAt] UTC ISO 8601 timestamp of the latest capture.
 */

/**
 * Companion reconciliation state for a tracked Move day (`move_days`).
 * Public `entries[dateKey].steps` is computed from `priorMeasured + currentMeasured + adjustment`.
 * @typedef {object} MoveDayState
 * @property {string} dateKey 'YYYY-MM-DD'.
 * @property {number} generation Increments on every confirmed day clear; suppresses stale snapshots.
 * @property {number} sourceEpoch Counting epoch owning `currentMeasured`.
 * @property {number} lastSeq Highest monotonic snapshot sequence accepted for `(dateKey, generation, sourceEpoch)`.
 * @property {number} priorMeasured Frozen measured subtotal from earlier counting epochs on this date.
 * @property {number} currentMeasured Cumulative measured subtotal from `sourceEpoch`.
 * @property {number} adjustment Signed manual offset (`desired - observedMeasured`).
 * @property {boolean} hasExplicitValue Distinguishes a blank day from an explicit logged `0` or active tracking.
 * @property {number} editRev Increments on every manual edit, clear, or transfer to detect competing edits.
 * @property {MoveDayCoverage | null} coverage
 * @property {string | null} clearedAt UTC ISO 8601 timestamp when cleared, or null when active.
 * @property {number} [rev] Server revision of the last change.
 * @property {string} [updatedAt] UTC ISO 8601 timestamp of the last update.
 */

/**
 * Active automatic counting phone state (`move_sources`).
 * @typedef {object} MoveSourceState
 * @property {string | null} installationId Active counting installation id, or null if none configured.
 * @property {number} countingEpoch Monotonic server-issued counting epoch (0 before first activation).
 * @property {string | null} deviceLabel Optional display label of the active counting phone.
 * @property {string | null} transferredAt UTC ISO 8601 timestamp of the last activation/transfer.
 * @property {number} [rev] Server revision of the last change.
 * @property {string | null} [updatedAt] UTC ISO 8601 timestamp of the last update.
 */

/**
 * Recoverable Move conflict returned in `rejectedMutations` when a manual edit or transfer clashes with server state.
 * @typedef {object} MoveConflict
 * @property {string} id Mutation id.
 * @property {string} error Human-readable message.
 * @property {true} conflict
 * @property {'generation_conflict' | 'source_epoch_conflict' | 'edit_rev_conflict' | 'epoch_mismatch'} reason
 * @property {Record<string, unknown> | null} [serverState] Current day summary on the server.
 * @property {number | null} [currentEpoch] Current counting epoch on the server (for `epoch_mismatch`).
 */

/**
 * One offline change queued by a client and sent to `POST /api/v1/sync`.
 * @typedef {object} SyncMutation
 * @property {string} id Client-generated UUID, so a retried mutation is applied only once.
 * @property {'entry.patch' | 'entry.delete' | 'settings.patch' | 'move.snapshot' | 'move.correct' | 'move.clear' | 'move.transfer' | 'move.precisionPut'} type
 * @property {string} [dateKey] Entry to change ('YYYY-MM-DD'); for `entry.*` and day-scoped `move.*` mutations.
 * @property {string} [category] Category id whose fields to clear; for `entry.delete` (defaults to `'sleep'`).
 * @property {Record<string, unknown> | string[]} [fields] Entry fields to set (`entry.patch`, `null` clears) or
 *   field names to clear (`entry.delete`).
 * @property {Record<string, unknown>} [sections] Settings sections to merge. For `settings.patch`.
 * @property {number} [generation] Day generation for `move.snapshot` / `move.correct` / `move.clear` / `move.precisionPut`.
 * @property {number} [sourceEpoch] Counting epoch for `move.snapshot` / `move.correct`.
 * @property {number} [seq] Monotonic snapshot sequence for `move.snapshot`.
 * @property {number} [measuredSteps] Cumulative measured steps for `move.snapshot`.
 * @property {MoveDayCoverage | null} [coverage] Capture coverage metadata for `move.snapshot` / `move.precisionPut`.
 * @property {MinuteBucket[]} [buckets] Sparse 1-minute buckets for `move.precisionPut`.
 * @property {HourlyRollup} [hourly] Optional 24-hour rollup for `move.precisionPut` when buckets are omitted.
 * @property {number} [desiredSteps] Target total steps for `move.correct`.
 * @property {number} [observedMeasured] Measured steps seen by the editor for `move.correct`.
 * @property {boolean} [resetAdjustment] When true on `move.correct`, resets adjustment to 0 ("Use phone count").
 * @property {number} [baseEditRev] Expected `editRev` for `move.correct` / `move.clear`.
 * @property {string} [installationId] Target counting installation id for `move.transfer`.
 * @property {string | null} [deviceLabel] Optional device label for `move.transfer`.
 * @property {number} [expectedEpoch] Expected `countingEpoch` for `move.transfer`.
 * @property {string} clientUpdatedAt When the change was made on the client (ISO 8601). Used for last-write-wins.
 * @property {number} [createdAt] Client outbox only (epoch milliseconds, for ordering); never sent to the server.
 */

/**
 * @typedef {object} SyncRequest
 * @property {string} [clientId] Identifies the sending device, so it can ignore its own change notifications.
 * @property {number} [lastSyncedRev] Highest server revision the client already has; 0 for a full pull.
 * @property {SyncMutation[]} [mutations]
 */

/**
 * An entry as sent by the server.
 * @typedef {object} EntryRecord
 * @property {string} dateKey 'YYYY-MM-DD'.
 * @property {Entry} data Empty when the entry was deleted.
 * @property {number} rev Server revision of the last change.
 * @property {string} updatedAt ISO 8601.
 * @property {string | null} deletedAt ISO 8601 when the entry no longer holds any field, otherwise null.
 */

/**
 * A settings section as sent by the server.
 * @typedef {object} SettingsRecord
 * @property {string} section Section name, for example `profile` or `objectives`.
 * @property {unknown} value
 * @property {number} rev
 * @property {string} updatedAt ISO 8601.
 */

/**
 * Rejected mutation entry returned by `POST /api/v1/sync`.
 * @typedef {{
 *   id: string | null,
 *   error: string,
 *   conflict?: boolean,
 *   reason?: string,
 *   serverState?: Record<string, unknown> | null,
 *   currentEpoch?: number | null,
 * }} RejectedMutation
 */

/**
 * Response of `POST /api/v1/sync`.
 * @typedef {object} SyncResponse
 * @property {number} serverRev Current server revision; the client's next `lastSyncedRev`.
 * @property {ServerCapabilities} [capabilities] Server feature flags.
 * @property {MoveSourceState} [moveSource] Current active counting phone state.
 * @property {string[]} appliedMutationIds Mutations applied now or earlier; remove them from the outbox.
 * @property {RejectedMutation[]} rejectedMutations Mutations refused, with the reason (and conflict details when recoverable).
 * @property {{ entries: EntryRecord[], settings: SettingsRecord[], moveDays?: MoveDayState[], changedPrecisionDates?: string[] }} changes Everything newer than `lastSyncedRev`.
 */

/**
 * Full data export (`GET /api/v1/export`), also accepted by `POST /api/v1/import`.
 * @typedef {object} ExportDocument
 * @property {number} version Format version, currently 1.
 * @property {number} rev Server revision at export time.
 * @property {string} updatedAt ISO 8601 time of the most recent change.
 * @property {StoredSettings} settings
 * @property {EntriesByDate} entries
 */

/**
 * Shared metadata of one tracking category, used by both client and server (no UI or DOM references).
 * @typedef {object} SharedCategory
 * @property {string} id Stable lowercase slug (for example `'sleep'`, `'move'`). Used in `#/<id>/<path>` routes and
 *   `?category=<id>` API queries.
 * @property {boolean} [separateRecords] Stored outside the daily entry API.
 * @property {readonly string[]} fields Entry fields owned by this category. Must not overlap any other category.
 * @property {readonly string[]} [fieldPrefixes] Prefixes of the fields of a category that stores several records per
 *   day, one field each (`<prefix><record id>`), so records merge independently. Must not match any other field.
 * @property {readonly string[]} legacyFields Deprecated read-only fields still cleared when deleting this category.
 * @property {Record<string, unknown>} defaultObjectives Default values merged into `settings.objectives`.
 */

/**
 * One route inside a category (`#/<categoryId>/<path>`).
 * @typedef {object} CategoryRoute
 * @property {string} path Segment after `<categoryId>/` (for example `'dashboard'`, `'overview'`, `'trends'`).
 * @property {string} title Label in the category's navigation bar (and fallback page title).
 * @property {boolean} [nav] True to show this route in the category's top navigation bar.
 * @property {string} [icon] Icon name from `ui/icons.js` (used when `nav` is true).
 * @property {string} [navTarget] Nav tab `path` to mark active instead of this route's own `path`.
 * @property {string} [pageTitle] Explicit browser tab title before ` · Lifestyle Assistant`. Defaults to the category
 *   name.
 * @property {boolean} [dateInTitle] When true and the route arg is a valid past date key, prefixes the tab title with
 *   that short date.
 * @property {boolean} [readOnly] Re-render in place when another device or the Android app changes data.
 * @property {boolean} [rerenderOnResize] Re-render when the window resizes (for SVG charts).
 * @property {(arg?: string) => unknown} render Draws the page.
 * @property {(arg?: string) => boolean} [canRerenderOnRemoteChange] Optional guard overriding `readOnly` dynamically.
 * @property {(arg?: string, meta?: Record<string, any> | null) => unknown} [rerenderOnRemoteChange] Optional custom re-render on remote data updates.
 */

/**
 * A category's settings pages (`#/settings/<categoryId>` and optional sub-pages `#/settings/<categoryId>/<sub>`).
 * @typedef {object} CategorySettings
 * @property {string} [navLabel] Label on the Settings tab in the category's top bar (default `'Settings'`).
 * @property {string} [navIcon] Icon name on the Settings tab (default `'settings'`).
 * @property {string} hubTitle Heading on the Settings hub card.
 * @property {string} hubDescription Short description on the Settings hub card.
 * @property {() => unknown} [hubBadge] Optional SafeHtml badge shown on the Settings hub card.
 * @property {string} title Browser tab title before ` · Lifestyle Assistant` for `#/settings/<id>`.
 * @property {boolean} [readOnly] Re-render in place on remote changes when true (default false).
 * @property {() => unknown} render Draws `#/settings/<id>`.
 * @property {Record<string, { title: string, readOnly?: boolean, render: () => unknown }>} [subPages] Sub-pages keyed
 *   by the segment after `#/settings/<id>/`.
 */

/**
 * One metric tile shown on a category's Home page card.
 * @typedef {object} HomeCardMetric
 * @property {string} label
 * @property {string} value
 * @property {{ direction: 'up' | 'down' | 'flat', title?: string } | null} [trend]
 */

/**
 * Optional compact status line shown on a category's Home page card (e.g., Move's `Counting`, `Paused`,
 * `Updated 10:42`, or `Waiting for phone`).
 * @typedef {object} HomeCardStatus
 * @property {string} text
 * @property {'active' | 'paused' | 'muted'} [tone]
 */

/**
 * Home page presentation for a category: metrics card in Categories view plus an optional Summary-view card.
 * @typedef {object} CategoryHomeCard
 * @property {() => HomeCardMetric[]} metrics Returns the metrics for the category card.
 * @property {() => HomeCardStatus | null} [status] Optional live/synced status line shown in the card header.
 * @property {{ subtitle: string, legendHtml?: unknown, render: (container: HTMLElement | null) => void }} [summary]
 *   Optional Summary-view card (for example a 12-month heatmap).
 */

/**
 * Theme tokens for a category.
 * @typedef {object} CategoryTheme
 * @property {string} accent CSS colour or custom property (for example `'var(--sleep-accent)'` or `'#2d8a68'`).
 * @property {string} [cardBg] CSS background for the home card, summary header and settings icon.
 * @property {string} className CSS class added to the home card (for example `'cat-sleep'`).
 * @property {{ light: string, dark: string }} [themeColor] Browser `<meta name="theme-color">` values.
 */

/**
 * Optional CSV export hooks for a category (by default `fields` are exported as-is).
 * @typedef {object} CategoryCsvConfig
 * @property {Array<{ header: string, value: (entries: EntriesByDate, key: string, settings: Settings) => unknown }>} [extraColumns]
 *   Computed columns placed before the category's raw fields.
 * @property {(field: string, entry: Entry) => unknown} [formatField] Custom value formatter for a raw field.
 */

/**
 * Full client-side definition of a tracking category (`public/js/categories/<id>/index.js`).
 * @typedef {SharedCategory & {
 *   name: string,
 *   description: string,
 *   icon: string,
 *   theme: CategoryTheme,
 *   routes: CategoryRoute[],
 *   defaultRoute?: string,
 *   settings?: CategorySettings,
 *   homeCard: CategoryHomeCard,
 *   hasData: (entry: Entry | undefined) => boolean,
 *   onStartup?: (ctx: { getRoute: () => any, refreshHome: () => void }) => void,
 *   csv?: CategoryCsvConfig,
 *   legacyAliases?: Record<string, string>,
 * }} CategoryDefinition
 */

export {};
