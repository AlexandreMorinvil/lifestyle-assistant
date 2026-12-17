// @ts-check
// Readings: how they are stored in the synced entries, validation, and the value of any metric over time.
import { BODY_CATEGORY } from '../../../../shared/categories.js';
import { toKey } from '../../../../shared/stats.js';
import { ACCEPTED_VALUES, fromGrams } from './metrics.js';
import { compositionMasses, recompDetails } from './scores.js';
import { LIMITS, within } from './settings.js';

/** @import { BodySettings, Reading } from '../types.js' */
/** @typedef {{ at: number, value: number, dateKey?: string }} Point */

const PREFIX = /** @type {readonly string[]} */ (BODY_CATEGORY.fieldPrefixes)[0];
const VALID_ID = /^[\w-]{1,64}$/;
const SOURCES = ['scale', 'manual', 'report'];
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 32;
export const MAX_NOTE_LENGTH = 500;
export const MAX_DEVICE_LENGTH = 60;

/**
 * The entry field that stores a reading.
 * @param {string} id
 */
export const readingField = (id) => PREFIX + id;

/**
 * The day a reading belongs to: the one it is stored under, or the local day of a new one.
 * @param {{ at: number, dateKey?: string }} reading
 */
export const readingDateKey = ({ at, dateKey }) => dateKey ?? toKey(new Date(at));

/** randomUUID() only exists on HTTPS and localhost, and the app can also be opened over plain HTTP. */
export function newReadingId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Four decimals is far below what any scale resolves, and keeps the synced entries small.
 * @param {Record<string, number>} values
 * @returns {Record<string, number>}
 */
export const roundValues = (values) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v * 10_000) / 10_000]));

/**
 * The stored form of a reading: no id or day (the field name and the entry hold them) and no empty note or tags.
 * @param {Reading} reading
 * @returns {Record<string, unknown>}
 */
export function encodeReading({ id: _id, dateKey: _dateKey, note, tags, ...rest }) {
  return { ...rest, ...(note ? { note } : {}), ...(tags.length ? { tags } : {}) };
}

/**
 * Reads a stored reading, or returns null for one this version cannot show. The stored data is left untouched.
 * @param {string} id
 * @param {any} record
 * @param {string} dateKey
 * @returns {Reading | null}
 */
export function decodeReading(id, record, dateKey) {
  if (!record || typeof record !== 'object') return null;
  /** @type {Reading} */
  const reading = {
    ...record,
    id,
    dateKey,
    heightCm: record.heightCm ?? null,
    note: record.note ?? '',
    tags: record.tags ?? [],
  };
  try {
    validateReading(reading, { allowUnknownValues: true });
    return reading;
  } catch {
    return null;
  }
}

/** @param {Reading[]} readings */
const newestFirst = (readings) => readings.sort((a, b) => b.at - a.at);

/**
 * The readings of one day's entry, newest first.
 * @param {Record<string, unknown> | undefined} entry
 * @param {string} dateKey
 * @returns {Reading[]}
 */
export function readingsOf(entry, dateKey) {
  /** @type {Reading[]} */
  const found = [];
  for (const [field, record] of Object.entries(entry ?? {})) {
    const reading = field.startsWith(PREFIX) ? decodeReading(field.slice(PREFIX.length), record, dateKey) : null;
    if (reading) found.push(reading);
  }
  return newestFirst(found);
}

/**
 * Every reading of the synced entries, newest first.
 * @param {Record<string, object>} entries
 * @returns {Reading[]}
 */
export const readingsFrom = (entries) =>
  newestFirst(
    Object.entries(entries).flatMap(([dateKey, entry]) =>
      readingsOf(/** @type {Record<string, unknown>} */ (entry), dateKey),
    ),
  );

/**
 * One line of text without spaces around it.
 * @param {unknown} text
 * @param {number} maxLength
 */
const validLabel = (text, maxLength) =>
  typeof text === 'string' && text !== '' && text.trim() === text && text.length <= maxLength && !/\p{Cc}/u.test(text);

/** @param {unknown} tags */
function validTags(tags) {
  return (
    Array.isArray(tags) &&
    tags.length <= MAX_TAGS &&
    new Set(tags).size === tags.length &&
    tags.every((t) => validLabel(t, MAX_TAG_LENGTH))
  );
}

/** @param {any} model */
const validModel = (model) =>
  typeof model?.revision === 'string' &&
  Array.isArray(model.substitutions) &&
  model.substitutions.every((/** @type {unknown} */ s) => typeof s === 'string');

/** @param {any} display */
const validDisplay = (display) =>
  typeof display?.value === 'string' &&
  /^\d{1,4}(\.\d{1,2})?$/.test(display.value) &&
  (display.unit === 'kg' || display.unit === 'lb');

/**
 * Throws unless every field of a reading is usable.
 * @param {Reading} r
 * @param {{ allowUnknownValues?: boolean }} [options] Accept measurements this version does not know, such as those
 *   of a newer version on another device. They are kept but not shown.
 */
export function validateReading(r, { allowUnknownValues = false } = {}) {
  const ok =
    VALID_ID.test(r.id) &&
    Number.isInteger(r.at) &&
    r.at >= 0 &&
    Number.isInteger(r.grams) &&
    within(r.grams, LIMITS.grams) &&
    (r.heightCm === null || within(r.heightCm, LIMITS.heightCm)) &&
    SOURCES.includes(r.source) &&
    typeof r.note === 'string' &&
    r.note.length <= MAX_NOTE_LENGTH &&
    validTags(r.tags) &&
    (r.device === undefined || validLabel(r.device, MAX_DEVICE_LENGTH)) &&
    (r.model === undefined || validModel(r.model)) &&
    (r.display === undefined || validDisplay(r.display)) &&
    Boolean(r.values) &&
    typeof r.values === 'object' &&
    Object.entries(r.values).every(([key, v]) =>
      Object.hasOwn(ACCEPTED_VALUES, key) ? within(v, ACCEPTED_VALUES[key]) : allowUnknownValues && Number.isFinite(v),
    );
  if (!ok) throw new Error('Check the date, weight and measurements.');
}

/** @param {Pick<Reading, 'grams' | 'heightCm'>} reading */
export const bmiOf = ({ grams, heightCm }) => (heightCm ? (grams * 10) / heightCm ** 2 : null);

/**
 * The value of a metric in a reading, stored or computed, or null when the reading does not have it or is missing.
 * @param {Reading | null | undefined} reading
 * @param {string} key
 * @param {Pick<BodySettings, 'weightUnit' | 'sex'>} settings
 * @returns {number | null}
 */
export function valueAt(reading, key, settings) {
  if (!reading) return null;
  if (key === 'weight') return fromGrams(reading.grams, settings.weightUnit);
  if (key === 'bmi') return bmiOf(reading);
  if (key === 'recomp') return recompDetails(reading, settings.sex)?.score ?? null;
  if (key === 'fmi' || key === 'ffmi') {
    const masses = compositionMasses(reading);
    if (!masses || !reading.heightCm) return null;
    return (key === 'fmi' ? masses.fatMass : masses.lean) / (reading.heightCm / 100) ** 2;
  }
  return reading.values[key] ?? null;
}

/**
 * A metric over time, oldest first. Readings without it are left out.
 * @param {readonly Reading[]} readings
 * @param {string} key
 * @param {Pick<BodySettings, 'weightUnit' | 'sex'>} settings
 * @param {string | null} [from] First day included ('YYYY-MM-DD').
 * @returns {Point[]}
 */
export function series(readings, key, settings, from = null) {
  return readings
    .filter((r) => !from || readingDateKey(r) >= from)
    .flatMap((r) => {
      const value = valueAt(r, key, settings);
      return value === null ? [] : [{ at: r.at, value, dateKey: readingDateKey(r) }];
    })
    .sort((a, b) => a.at - b.at);
}

/**
 * One value per day: the day's last point.
 * @param {readonly Point[]} points Oldest first.
 * @returns {Map<string, number>}
 */
export const lastPerDay = (points) => new Map(points.map((p) => [readingDateKey(p), p.value]));

/**
 * @param {readonly Point[]} points Oldest first.
 * @returns {{ average: number | null, low: number | null, high: number | null, change: number | null }}
 */
export function summarize(points) {
  if (!points.length) return { average: null, low: null, high: null, change: null };
  const values = points.map((p) => p.value);
  return {
    average: values.reduce((a, b) => a + b, 0) / values.length,
    low: Math.min(...values),
    high: Math.max(...values),
    change: values.length > 1 ? values[values.length - 1] - values[0] : null,
  };
}

/**
 * Every tag in use, most recently used first.
 * @param {readonly Reading[]} readings
 */
export const usedTags = (readings) => [...new Set(readings.flatMap((r) => r.tags))];

/**
 * Every device typed in, most recently used first.
 * @param {readonly Reading[]} readings
 */
export const usedDevices = (readings) => [...new Set(readings.flatMap((r) => r.device ?? []))];
