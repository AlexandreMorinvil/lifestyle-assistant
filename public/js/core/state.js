// @ts-check
// The single mutable UI state object shared by every view: the synced document, merged settings and UI flags.

/** @typedef {import('../../shared/types.js').Settings} Settings */
/** @typedef {import('../../shared/types.js').EntriesByDate} EntriesByDate */
/** @typedef {import('../../shared/types.js').StoredSettings} StoredSettings */
/** @typedef {import('../../shared/types.js').MoveDayState} MoveDayState */
/** @typedef {import('../../shared/types.js').MoveSourceState} MoveSourceState */

/**
 * An open stamp or steps dialog: its element, what to call if cancelled, and optional unconditional cleanup.
 * @typedef {{ el: HTMLElement, onCancel: (() => void) | null | undefined, onCleanup?: (() => void) | null }} ActiveModal
 */

/**
 * The confirmation card shown after a quick stamp, with its timers.
 * @typedef {{ el: HTMLElement, hideTimer: ReturnType<typeof setTimeout>, removeTimer: any }} ActiveConfirm
 */

/**
 * @typedef {object} UiState
 * @property {{ entries: EntriesByDate, settings: StoredSettings, [key: string]: any }} doc
 *   The synced document from the store. Set by load() (core/data.js) before the first render.
 * @property {Settings} settings `doc.settings` with every default filled in. Set together with `doc`.
 * @property {string} statsRange
 * @property {string} weeklySummaryMode
 * @property {string} weeklySummaryMetric
 * @property {'categories' | 'summary'} homeView Read from localStorage by loadPrefs() (core/prefs.js).
 * @property {Record<string, boolean>} cardOpen Collapsed or expanded cards, read by loadPrefs().
 * @property {string | null} activityWeekStart
 * @property {number | null} activityCalYear
 * @property {number | null} activityCalMonth
 * @property {string} activityTrendsRange
 * @property {string | null} expandedChart
 * @property {boolean} sidebarOpen
 * @property {ActiveModal | null} activeStampModal
 * @property {ActiveConfirm | null} activeStampConfirm
 * @property {(() => void) | null} onSaveShortcut
 *   Set by a page with a form to save on Ctrl/Cmd+S; cleared on every route change.
 */

/** @type {UiState} */
export const state = {
  doc: /** @type {any} */ (null),
  settings: /** @type {any} */ (null),
  statsRange: '30',
  weeklySummaryMode: 'table',
  weeklySummaryMetric: 'score',
  homeView: 'categories',
  cardOpen: {},
  activityWeekStart: null,
  activityCalYear: null,
  activityCalMonth: null,
  activityTrendsRange: '12w',
  expandedChart: null,
  sidebarOpen: false,
  activeStampModal: null,
  activeStampConfirm: null,
  onSaveShortcut: null,
};
