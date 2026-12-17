// @ts-check
// Numbers derived from body composition: recomp score, range bars and zones, and what is left to reach a goal.

/** @import { BodySettings, Reading } from '../types.js' */
/** @typedef {0 | 1 | null} Sex */

/**
 * @param {number} x
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Fat and fat-free mass, filled in from each other when only one is recorded. Null without a usable value.
 * @param {Reading} reading
 */
export function compositionMasses(reading) {
  const kg = reading.grams / 1000;
  const { fatMass: fat, bodyFat: rate, lean: fatFree } = reading.values;
  const fatMass = fat ?? (rate != null ? (kg * rate) / 100 : null);
  if (fatMass == null || !(fatMass > 0 && fatMass < kg)) return null;
  const lean = fatFree ?? kg - fatMass;
  if (!(lean > 0)) return null;
  return { kg, fatMass, lean, bodyFat: rate ?? (100 * fatMass) / kg };
}

/**
 * Recomp score, 0 to 100: leanness (up to 72 points, from body fat and the fat mass index) plus height-normalised
 * muscle (up to 28, from the fat-free mass index). Null without a height, body fat and sex: it never guesses.
 * @param {Reading} reading
 * @param {Sex} sex
 */
export function recompDetails(reading, sex) {
  const masses = compositionMasses(reading);
  if (!reading.heightCm || sex === null || !masses) return null;
  const h2 = (reading.heightCm / 100) ** 2;
  const fmi = masses.fatMass / h2;
  const ffmi = masses.lean / h2;
  const best = sex
    ? { bodyFat: 10, fmi: 2.3, ffmiBase: 16.5, ffmiPeak: 22.5 }
    : { bodyFat: 18, fmi: 4.0, ffmiBase: 13.0, ffmiPeak: 18.5 };
  const leanness = clamp(
    72 - 2.3 * Math.max(0, masses.bodyFat - best.bodyFat) - 4.2 * Math.max(0, fmi - best.fmi),
    0,
    72,
  );
  const muscle = 28 * clamp((ffmi - best.ffmiBase) / (best.ffmiPeak - best.ffmiBase), 0, 1);
  const visceralPenalty = Math.max(0, (reading.values.visceral ?? 0) - 9) * 1.5;
  return { score: clamp(Math.round(leanness + muscle - visceralPenalty), 0, 100), fmi, ffmi };
}

/**
 * Typical range `[min, max]` shown by each range bar.
 * @type {Record<string, (unit: string, sex: Sex) => [number, number]>}
 */
const TYPICAL_RANGES = {
  weight: (unit) => (unit === 'lb' ? [70, 330] : [30, 150]),
  skeletalMass: () => [15, 55],
  fatMass: () => [4, 60],
  ffmi: (_, sex) => (sex === 0 ? [12, 21] : sex === 1 ? [15, 25] : [13, 25]),
  bmi: () => [15, 40],
  bodyFat: () => [5, 50],
  fmi: (_, sex) => (sex === 0 ? [2, 12] : sex === 1 ? [1, 9] : [1, 10]),
  visceral: () => [1, 20],
};

/**
 * The ends of a range bar: the typical range, widened when a value falls outside it.
 * @param {string} key
 * @param {(number | null)[]} values
 * @param {Pick<BodySettings, 'weightUnit' | 'sex'>} settings
 * @returns {[number, number]}
 */
export function rangeBounds(key, values, { weightUnit, sex }) {
  const [typicalLow, typicalHigh] = TYPICAL_RANGES[key](weightUnit, sex);
  const present = values.filter((v) => v !== null);
  return [Math.min(typicalLow, ...present.map(Math.floor)), Math.max(typicalHigh, ...present.map(Math.ceil))];
}

/** @typedef {{ label: string, max: number, tone: 'good' | 'neutral' | 'warn' | 'high' }} Zone */

/**
 * @param {number} lean
 * @param {number} fit
 * @param {number} soft
 * @returns {Zone[]}
 */
const fatZones = (lean, fit, soft) => [
  { label: 'Lean', max: lean, tone: 'good' },
  { label: 'Fit', max: fit, tone: 'good' },
  { label: 'Soft', max: soft, tone: 'warn' },
  { label: 'High', max: Infinity, tone: 'high' },
];

/**
 * @param {number} light
 * @param {number} active
 * @param {number} athletic
 * @returns {Zone[]}
 */
const muscleZones = (light, active, athletic) => [
  { label: 'Light', max: light, tone: 'warn' },
  { label: 'Active', max: active, tone: 'neutral' },
  { label: 'Athletic', max: athletic, tone: 'good' },
  { label: 'Peak', max: Infinity, tone: 'good' },
];

/** Zones of each index, as `[female, male]`. @type {Record<string, [Zone[], Zone[]]>} */
const ZONES = {
  fmi: [fatZones(5.0, 6.5, 8.2), fatZones(3.0, 4.2, 5.5)],
  ffmi: [muscleZones(14.5, 16.5, 18.0), muscleZones(18.0, 20.0, 22.0)],
};

/**
 * The zones of a metric, or null when it has none or the sex is unknown.
 * @param {string} key
 * @param {Sex} sex
 */
export const zonesOf = (key, sex) => (sex === null ? null : (ZONES[key]?.[sex] ?? null));

/**
 * @param {string} key
 * @param {number | null} value
 * @param {Sex} sex
 * @returns {Zone | null}
 */
export function zoneFor(key, value, sex) {
  const zones = zonesOf(key, sex);
  if (!zones || value == null) return null;
  return zones.find((z) => (key === 'fmi' ? value <= z.max : value < z.max)) ?? null;
}

/**
 * How far `current` is from `start` to `target`, 0 to 100, for gaining or losing. Null when one is missing.
 * @param {number | null | undefined} start
 * @param {number | null | undefined} current
 * @param {number | null | undefined} target
 */
export function goalProgress(start, current, target) {
  if (!start || !current || !target) return null;
  if (target === start) return current === target ? 100 : 0;
  return Math.round(clamp((current - start) / (target - start), 0, 1) * 100);
}

/**
 * What is left to reach the weight goal. Null without one.
 * @param {readonly Reading[]} readings Newest first; progress is counted from the last one.
 * @param {Reading} reading
 * @param {Pick<BodySettings, 'goalGrams'>} settings
 */
export function weightGoal(readings, reading, { goalGrams }) {
  if (goalGrams == null) return null;
  const leftGrams = reading.grams - goalGrams;
  const reached = Math.abs(leftGrams) <= 50;
  return {
    goalGrams,
    reached,
    leftGrams,
    percent: reached ? 100 : goalProgress(readings.at(-1)?.grams, reading.grams, goalGrams),
  };
}

/**
 * What is left to reach the body fat goal, assuming only fat is lost. Progress is counted from the first recorded fat
 * mass, or from a typical starting body fat when the history shows no loss yet. Null without a goal or body fat.
 * @param {readonly Reading[]} readings Newest first.
 * @param {Reading} reading
 * @param {Pick<BodySettings, 'goalBodyFat' | 'sex'>} settings
 */
export function bodyFatGoal(readings, reading, { goalBodyFat, sex }) {
  const masses = compositionMasses(reading);
  if (goalBodyFat == null || !masses) return null;
  const goalWeightKg = masses.lean / (1 - goalBodyFat / 100);
  const goalFatKg = goalWeightKg - masses.lean;
  const fatLeftKg = masses.fatMass - goalFatKg;
  const reached = fatLeftKg <= 0.05;
  const first = [...readings].reverse().map(compositionMasses).find(Boolean);
  const typicalStart = Math.max(sex === 0 ? 34 : 26, masses.bodyFat + 4);
  const startFatKg =
    first && first.fatMass > masses.fatMass && first.fatMass > goalFatKg
      ? first.fatMass
      : masses.lean * (typicalStart / (100 - typicalStart));
  return {
    goalBodyFat,
    reached,
    bodyFat: masses.bodyFat,
    fatLeftGrams: fatLeftKg * 1000,
    goalWeightGrams: goalWeightKg * 1000,
    percent: reached ? 100 : (goalProgress(startFatKg, masses.fatMass, goalFatKg) ?? 0),
  };
}
