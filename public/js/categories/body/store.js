// @ts-check
// Reads and saves Body data: readings live in the synced day entries, details and goals in the synced settings.
import { entries, saveEntries, saveSettings } from '../../core/data.js';
import { state } from '../../core/state.js';
import { encodeReading, readingDateKey, readingField, readingsFrom, validateReading } from './model/readings.js';
import { normalizeSettings, validateSettings } from './model/settings.js';

/** @import { BodySettings, Reading } from './types.js' */

/** Every reading, newest first. */
export const readings = () => readingsFrom(entries());

export const bodySettings = () => normalizeSettings(state.doc.settings.body);

/** @param {Partial<BodySettings>} patch Null clears a field. */
export async function saveBodySettings(patch) {
  validateSettings(patch);
  await saveSettings({ body: patch });
}

/**
 * The next version of the day entries after storing or removing (null) readings.
 * @param {[dateKey: string, id: string, reading: Reading | null][]} changes
 */
function nextEntries(changes) {
  /** @type {Record<string, Record<string, unknown>>} */
  const next = {};
  for (const [dateKey, id, reading] of changes) {
    const day = (next[dateKey] ??= { .../** @type {Record<string, unknown>} */ (entries()[dateKey]) });
    if (reading) day[readingField(id)] = encodeReading(reading);
    else delete day[readingField(id)];
  }
  return next;
}

/**
 * Saves a new or edited reading.
 * @param {Reading} reading
 * @param {Reading | null} [previous] The reading as it was, to move it when its day changed.
 */
export async function saveReading(reading, previous = null) {
  validateReading(reading, { allowUnknownValues: true });
  const dateKey = readingDateKey(reading);
  const oldDateKey = previous && readingDateKey(previous);
  await saveEntries(
    nextEntries([
      [dateKey, reading.id, reading],
      ...(oldDateKey && oldDateKey !== dateKey
        ? /** @type {[string, string, null][]} */ ([[oldDateKey, reading.id, null]])
        : []),
    ]),
  );
}

/** @param {Reading} reading */
export async function deleteReading(reading) {
  await saveEntries(nextEntries([[readingDateKey(reading), reading.id, null]]));
}

/** @param {readonly Reading[]} imported */
export async function saveImported(imported) {
  await saveEntries(nextEntries(imported.map((r) => [readingDateKey(r), r.id, r])));
}
