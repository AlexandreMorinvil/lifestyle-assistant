// @ts-check
// The offline sync store and the data helpers built on it: load and save, logged days, insight context, day links.
import * as S from '../../shared/stats.js';
import * as Act from '../../shared/activity.js';
import * as I from '../../shared/insights.js';
import { createSyncStore } from '../sync.js';
import * as Reminders from '../reminders.js';
import * as AndroidPermissions from '../permissions.js';
import { state } from './state.js';
import { todayKey, isValidDateKey } from './dates.js';

export const store = createSyncStore();

export function syncAndroidRemindersSoon() {
  if (!state.doc || !state.settings || !Reminders.isAndroidRemindersSupported()) return;
  Reminders.syncAndroidReminders({ settings: state.settings, entries: state.doc.entries })
    .then((status) => {
      if (status) AndroidPermissions.setCachedPermissionsStatus(status);
    })
    .catch(() => {});
}

export function refreshStateFromStore() {
  state.doc = store.doc;
  state.doc.entries ||= {};
  state.doc.settings ||= {};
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
/** @param {string | undefined} key A date key, or anything else for today. */
export const dashboardHash = (key) =>
  !isValidDateKey(key) || key >= todayKey() ? '#/sleep/dashboard' : `#/sleep/dashboard/${key}`;
/** @param {string | undefined} key A date key, or anything else for today. */
export const activityOverviewHash = (key) =>
  !isValidDateKey(key) || key >= todayKey() ? '#/move/overview' : `#/move/overview/${key}`;
export const context = (asOf = todayKey()) => I.buildContext(entries(), state.settings, asOf);
