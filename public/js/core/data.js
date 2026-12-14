// @ts-check
// The offline sync store and the data helpers built on it: load and save, logged days, Move state, insight context, day links.
import * as S from '../../shared/stats.js';
import * as Act from '../../shared/activity.js';
import * as I from '../../shared/insights.js';
import * as R from '../../shared/reminders.js';
import { createSyncStore } from '../sync.js';
import * as Reminders from '../reminders.js';
import * as AndroidPermissions from '../permissions.js';
import { state } from './state.js';
import { todayKey, isValidDateKey } from './dates.js';

/** @import { MoveDayState, MoveSourceState, ServerCapabilities } from '../../shared/types.js' */

export const store = createSyncStore();

/** @type {string | null} */
let lastSleepReminderSig = null;

/**
 * Computes a deterministic signature of all inputs that affect Android Sleep reminders and Sleep Guard.
 * Move step counts, Move goals, and Move companion day records are deliberately excluded so live step ticks
 * never trigger Sleep alarm rescheduling.
 * @param {any} settings
 * @param {Record<string, any>} entriesMap
 * @returns {string}
 */
export function computeSleepReminderSignature(settings, entriesMap) {
  const prefs = Reminders.getReminderPrefs();
  const schedule = R.computeReminderSchedule(settings?.objectives, prefs);
  const nightBedtimes = R.recentLoggedNightBedtimes(entriesMap);
  const morningWakes = R.recentLoggedMorningWakeKeys(entriesMap);
  const conn = store.getConnectionConfig();
  return JSON.stringify({
    schedule,
    nightBedtimes,
    morningWakes,
    serverUrl: conn.serverUrl || '',
    apiToken: conn.apiToken || '',
  });
}

export function resetSleepReminderSignature() {
  lastSleepReminderSig = null;
}

/**
 * Syncs Android Sleep reminders when Sleep-relevant entries, objectives, reminder prefs, or backend config changed.
 * @param {{ force?: boolean }} [options]
 * @returns {boolean} True when a native sync was dispatched, false when skipped.
 */
export function syncAndroidRemindersSoon({ force = false } = {}) {
  if (!state.doc || !state.settings || !Reminders.isAndroidRemindersSupported()) return false;
  const sig = computeSleepReminderSignature(state.settings, state.doc.entries);
  if (!force && sig === lastSleepReminderSig) return false;
  lastSleepReminderSig = sig;
  Reminders.syncAndroidReminders({ settings: state.settings, entries: state.doc.entries })
    .then((status) => {
      if (status) AndroidPermissions.setCachedPermissionsStatus(status);
    })
    .catch(() => {});
  return true;
}

export function refreshStateFromStore() {
  state.doc = store.doc;
  state.doc.entries ||= {};
  state.doc.settings ||= {};
  state.doc.moveDays ||= {};
  state.settings = S.mergeSettings(state.doc.settings);
  syncAndroidRemindersSoon();
}

export async function load() {
  await store.init();
  refreshStateFromStore();
}

/** @param {Record<string, any>} updatedEntriesByKey */
export async function saveEntries(updatedEntriesByKey) {
  await store.commitEntries(updatedEntriesByKey);
  refreshStateFromStore();
}

/** @param {Record<string, any>} sectionsPatch */
export async function saveSettings(sectionsPatch) {
  await store.commitSettings(sectionsPatch);
  refreshStateFromStore();
}

export const entries = () => state.doc.entries;
/** @param {string} key */
export const isLogged = (key) => S.hasSleepData(entries()[key]);
export const loggedKeys = () => Object.keys(entries()).filter(isLogged).sort();
export const activityLoggedKeys = () => Act.activityLogKeys(entries());

/** @returns {Record<string, MoveDayState>} */
export const moveDays = () => state.doc?.moveDays || {};
/**
 * @param {string} key
 * @returns {MoveDayState | null}
 */
export const moveDay = (key) => moveDays()[key] || null;
/** @returns {MoveSourceState} */
export const moveSource = () => state.doc?.moveSource || store.getMoveSource();
export const moveConflicts = () => store.getMoveConflicts();
/** @returns {ServerCapabilities | null} */
export const serverCapabilities = () => store.getServerCapabilities();

/**
 * Commits a live or drained native step snapshot without touching Sleep reminder scheduling.
 * @param {Record<string, any>} snapshot
 * @param {{ handoffMeta?: Record<string, unknown> | null, schedule?: boolean }} [options]
 */
export async function saveMoveSnapshot(snapshot, options) {
  const res = await store.commitMoveSnapshot(snapshot, options);
  state.doc = store.doc;
  return res;
}

/**
 * Commits a batch of native step snapshots atomically without touching Sleep reminder scheduling.
 * @param {Record<string, any>[]} snapshots
 * @param {{ handoffMeta?: Record<string, unknown> | null, schedule?: boolean }} [options]
 */
export async function saveMoveSnapshotsBatch(snapshots, options) {
  const res = await store.commitMoveSnapshotsBatch(snapshots, options);
  state.doc = store.doc;
  return res;
}

/** @param {Record<string, any>} op */
export async function saveMoveCorrection(op) {
  const m = await store.commitMoveCorrection(op);
  refreshStateFromStore();
  return m;
}

/** @param {Record<string, any>} op */
export async function clearMoveDay(op) {
  const m = await store.commitMoveClear(op);
  refreshStateFromStore();
  return m;
}

/**
 * Commits sparse 1-minute / 24-hour precision detail for one local date without touching Sleep reminder scheduling.
 * @param {Record<string, any>} op
 * @param {{ schedule?: boolean }} [options]
 */
export async function saveMovePrecision(op, options) {
  return store.commitMovePrecision(op, options);
}

/**
 * Lazy-loads one date's precision detail from IndexedDB cache or `GET /api/v1/precision/:dateKey`.
 * @param {string} dateKey
 * @param {{ forceRefresh?: boolean }} [options]
 */
export async function loadDayPrecision(dateKey, options) {
  return store.getDayPrecision(dateKey, options);
}

/** @param {Record<string, any>} [op] */
export async function transferMoveSource(op) {
  const m = await store.commitMoveTransfer(op);
  refreshStateFromStore();
  return m;
}

/**
 * @param {string} id
 * @param {'keep_server' | 'apply_mine'} [resolution]
 */
export async function resolveMoveConflict(id, resolution = 'keep_server') {
  const ok = await store.resolveMoveConflict(id, resolution);
  refreshStateFromStore();
  return ok;
}

/** @param {string} id */
export async function dismissMoveConflict(id) {
  const ok = await store.dismissMoveConflict(id);
  refreshStateFromStore();
  return ok;
}

/**
 * Subscribes to scoped Move updates (live step ticks, corrections, clears, transfers, remote Move deltas, conflicts).
 * Returns an unsubscribe function to call on view navigation.
 * @param {(event: {
 *   doc: any,
 *   changedDates: string[],
 *   changedPrecisionDates?: string[],
 *   deferPrecisionRefresh?: boolean,
 *   sourceChanged: boolean,
 *   conflictsChanged: boolean,
 *   reason: 'local' | 'remote' | 'conflict',
 * }) => void} fn
 */
export function onMoveLiveUpdate(fn) {
  return store.onMoveChange((event) => {
    state.doc = event.doc;
    fn(event);
  });
}

/** @param {string | undefined} key A date key, or anything else for today. */
export const dashboardHash = (key) =>
  !isValidDateKey(key) || key >= todayKey() ? '#/sleep/dashboard' : `#/sleep/dashboard/${key}`;
/** @param {string | undefined} key A date key, or anything else for today. */
export const activityOverviewHash = (key) =>
  !isValidDateKey(key) || key >= todayKey() ? '#/move/overview' : `#/move/overview/${key}`;
export const context = (asOf = todayKey()) => I.buildContext(entries(), state.settings, asOf);
