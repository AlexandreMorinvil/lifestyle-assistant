// @ts-check
// The person's details and goals (synced settings section `body`): defaults, validation and age.
import { isValidDateKey, todayKey } from '../../../core/dates.js';

/** @import { BodySettings } from '../types.js' */

/** Limits of each number a person can enter. */
export const LIMITS = Object.freeze({
  heightCm: { min: 30, max: 300 },
  grams: { min: 1, max: 1_000_000 },
  goalBodyFat: { min: 3, max: 60 },
});

/**
 * @param {unknown} v
 * @param {{ min: number, max: number }} limits
 * @returns {v is number}
 */
export const within = (v, { min, max }) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** @param {unknown} v */
const isBirthDate = (v) => typeof v === 'string' && v >= '1900-01-01' && isValidDateKey(v) && v <= todayKey();

/**
 * The settings with every field present. A missing or invalid field becomes its default, so a bad synced value never
 * breaks a page.
 * @param {unknown} stored
 * @returns {BodySettings}
 */
export function normalizeSettings(stored) {
  const s = /** @type {Record<string, any>} */ (stored && typeof stored === 'object' ? stored : {});
  return {
    birthDate: isBirthDate(s.birthDate) ? s.birthDate : null,
    sex: s.sex === 0 || s.sex === 1 ? s.sex : null,
    heightCm: within(s.heightCm, LIMITS.heightCm) ? s.heightCm : null,
    weightUnit: s.weightUnit === 'lb' ? 'lb' : 'kg',
    goalGrams: within(s.goalGrams, LIMITS.grams) ? s.goalGrams : null,
    goalBodyFat: within(s.goalBodyFat, LIMITS.goalBodyFat) ? s.goalBodyFat : null,
    scaleId: typeof s.scaleId === 'string' ? s.scaleId : null,
  };
}

/**
 * Throws when `patch` holds a value that `normalizeSettings()` would drop. Null clears a field.
 * @param {Partial<BodySettings>} patch
 */
export function validateSettings(patch) {
  const clean = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (normalizeSettings(patch)));
  for (const [key, value] of Object.entries(patch)) {
    if (value != null && clean[key] !== value) throw new Error('Check your date of birth, height and goals.');
  }
}

/**
 * Age in whole years on a date.
 * @param {string} birthDate 'YYYY-MM-DD'
 * @param {number | Date} [at]
 */
export function ageAt(birthDate, at = Date.now()) {
  const [year, month, day] = birthDate.split('-').map(Number);
  const now = new Date(at);
  const beforeBirthday = now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day);
  return now.getFullYear() - year - Number(beforeBirthday);
}
