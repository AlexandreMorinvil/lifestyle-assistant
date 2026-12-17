// @ts-check
// Files in and out of Body: the CSV of every reading, Weighline backups and converted body reports.
import { BODY_PARTS, VALUE_METRICS } from './metrics.js';
import { bmiOf, newReadingId, roundValues, validateReading, valueAt } from './readings.js';
import { normalizeSettings } from './settings.js';
import { deviceName } from '../scales/registry.js';

/** @import { BodySettings, Reading, ReadingSource } from '../types.js' */

/** @param {unknown} value */
function csvCell(value) {
  let s = String(value ?? '');
  // A spreadsheet would run text that starts like a formula.
  if (typeof value === 'string' && /^\s*[=+@-]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

/**
 * Every reading with every measurement, newest first.
 * @param {readonly Reading[]} readings
 * @param {BodySettings} settings
 */
export function readingsCsv(readings, settings) {
  const keys = Object.keys(VALUE_METRICS);
  const header = [
    'Time (UTC)',
    'Weight (g)',
    'Height (cm)',
    'BMI',
    'Fat mass index (kg/m²)',
    'Fat-free mass index (kg/m²)',
    'Recomp score (pts)',
    'Source',
    'Device',
    'Scale',
    'Scale display',
    'Calculation model',
    'Substitutions',
    'Note',
    'Tags',
    ...keys.map((k) => `${VALUE_METRICS[k].label} ${VALUE_METRICS[k].unit}`.trim()),
  ];
  const rows = readings.map((r) => [
    new Date(r.at).toISOString(),
    r.grams,
    r.heightCm,
    bmiOf(r)?.toFixed(2),
    valueAt(r, 'fmi', settings)?.toFixed(2),
    valueAt(r, 'ffmi', settings)?.toFixed(2),
    valueAt(r, 'recomp', settings),
    r.source,
    deviceName(r),
    r.scale,
    r.display ? `${r.display.value} ${r.display.unit}` : '',
    r.model?.revision,
    r.model?.substitutions.join(' '),
    r.note,
    r.tags.join(' | '),
    ...keys.map((k) => r.values[k]),
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/**
 * Field names of a vendor body report, by metric key. Only these can enter a reading.
 * @type {Record<string, string>}
 */
export const REPORT_FIELDS = {
  bodyFat: 'bhBodyFatRate',
  fatMass: 'bhBodyFatKg',
  lean: 'bhBodyFatFreeMassKg',
  water: 'bhWaterRate',
  waterMass: 'bhWaterKg',
  muscle: 'bhMuscleRate',
  muscleMass: 'bhMuscleKg',
  skeletal: 'bhSkeletalMuscleRate',
  skeletalMass: 'bhSkeletalMuscleKg',
  protein: 'bhProteinRate',
  proteinMass: 'bhProteinKg',
  minerals: 'bhMineralKg',
  mineralRate: 'bhMineralRate',
  bone: 'bhBoneRate',
  boneMass: 'bhBoneKg',
  subcutaneous: 'bhBodyFatSubCutRate',
  subcutaneousMass: 'bhBodyFatSubCutKg',
  visceral: 'bhVFAL',
  storage: 'bhMuscleStorageLevel',
  bmr: 'bhBMR',
  amr: 'bhAMR',
  age: 'bhBodyAge',
  type: 'bhBodyType',
  score: 'bhBodyScore',
  pulse: 'heartRate',
  cardiac: 'bhCI',
  suggested: 'bhIdealWeightKg',
  weightChange: 'bhWeightKgCon',
  fatChange: 'bhBodyFatKgCon',
  muscleChange: 'bhMuscleKgCon',
  smi: 'bhSMI',
  whr: 'bhWHR',
  ecw: 'bhWaterECWKg',
  icw: 'bhWaterICWKg',
  cellMass: 'bhCellMassKg',
  relative: 'bhObesity',
  lowerPulse: 'bhFatBurningHeartRateLow',
  upperPulse: 'bhFatBurningHeartRateHigh',
  liverCode: 'bhFattyLiverLevel',
  // "Left arm" is written LeftArm in the report's field names.
  ...Object.fromEntries(
    BODY_PARTS.map((part) => part.replace(/ (.)/, (_, letter) => letter.toUpperCase())).flatMap((part, i) => [
      [`fat${i}`, `bhBodyFatKg${part}`],
      [`fatRef${i}`, `bhBodyFat${part}StandardRatio`],
      [`muscle${i}`, `bhMuscleKg${part}`],
      [`muscleRef${i}`, `bhMuscle${part}StandardRatio`],
      [`fraction${i}`, `bhBodyFatRate${part}`],
    ]),
  ),
};

/**
 * @typedef {object} ImportedFile
 * @property {'weighline' | 'report'} kind
 * @property {Reading[]} readings
 * @property {Partial<BodySettings>} settings Details and goals found in the file.
 */

/**
 * Reads a Weighline backup or a converted body report. Throws, with a message for the person, on anything else.
 * @param {string} text
 * @returns {ImportedFile}
 */
export function parseImport(text) {
  /** @type {any} */
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error('This is not a JSON file.');
  }
  if (doc?.format === 'weighline/1') return parseWeighline(doc.profile);
  if (doc?.bodyInfo && typeof doc.bodyInfo === 'object') {
    return { kind: 'report', readings: [parseReport(doc)], settings: {} };
  }
  throw new Error('This is not a Weighline backup or a body report.');
}

/**
 * @param {any} row
 * @returns {ReadingSource}
 */
function weighlineSource(row) {
  if (row.model) return 'scale';
  const source = row.source === 'import' ? row.originalSource : row.source;
  return source === 'scale' || source === 'report' ? source : 'manual';
}

/**
 * Keeps each entry's own id, so importing the same backup twice never duplicates a reading.
 * @param {any} row
 * @returns {Reading}
 */
function weighlineReading(row) {
  const { model, display } = row;
  const source = weighlineSource(row);
  const reading = {
    id: row.id,
    at: row.at,
    grams: row.grams,
    heightCm: row.cm ?? null,
    source,
    // Weighline supported this one scale only.
    ...(source === 'scale' ? { scale: 'sampo-bf-z2401bl' } : {}),
    values: row.values,
    note: row.note ?? '',
    tags: row.tags ?? [],
    ...(display ? { display: { value: display.value, unit: display.unit } } : {}),
    ...(model ? { model: { revision: model.revision, substitutions: model.substitutions } } : {}),
  };
  validateReading(reading);
  return { ...reading, values: roundValues(reading.values) };
}

/**
 * @param {any} profile
 * @returns {ImportedFile}
 */
function parseWeighline(profile) {
  if (!Array.isArray(profile?.entries)) throw new Error('This Weighline backup has no entries.');
  /** @type {Reading[]} */
  let readings;
  try {
    readings = profile.entries.map(weighlineReading);
  } catch {
    throw new Error('This Weighline backup holds an invalid entry, so nothing was imported.');
  }
  const found = normalizeSettings({
    birthDate: profile.birth,
    sex: profile.sex,
    heightCm: profile.cm,
    weightUnit: profile.unit,
    goalGrams: profile.goal,
    goalBodyFat: profile.fatGoal,
  });
  return {
    kind: 'weighline',
    readings,
    settings: Object.fromEntries(Object.entries(found).filter(([, v]) => v != null)),
  };
}

/**
 * @param {any} doc
 * @returns {Reading}
 */
function parseReport({ kg, cm, measuredAt, bodyInfo }) {
  if (
    !Number.isFinite(kg) ||
    !Number.isFinite(cm) ||
    typeof measuredAt !== 'string' ||
    !/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(measuredAt)
  ) {
    throw new Error('The report needs kg, cm, measuredAt and bodyInfo.');
  }
  /** @type {Record<string, number>} */
  const values = {};
  for (const [key, field] of Object.entries(REPORT_FIELDS)) {
    const v = bodyInfo[field];
    // The vendor writes 0 for a pulse it did not measure.
    if (v == null || (v === 0 && (key === 'pulse' || key === 'cardiac'))) continue;
    if (!Number.isFinite(v)) throw new Error('The report holds an invalid value.');
    values[key] = v;
  }
  if (!Object.keys(values).length) throw new Error('The report holds no supported measurement.');
  const bmi = bodyInfo.bhBMI;
  if (bmi != null && !(Math.abs(bmi - (kg * 10_000) / cm ** 2) <= 0.11)) {
    throw new Error('The BMI in the report does not match its height and weight.');
  }
  /** @type {Reading} */
  const reading = {
    id: newReadingId(),
    at: Date.parse(measuredAt),
    grams: Math.round(kg * 1000),
    heightCm: cm,
    source: 'report',
    values: roundValues(values),
    note: '',
    tags: [],
  };
  validateReading(reading);
  return reading;
}

/**
 * The imported readings that are not already there, by id or by exact time and weight.
 * @param {readonly Reading[]} imported
 * @param {readonly Reading[]} existing
 */
export function newReadings(imported, existing) {
  const ids = new Set(existing.map((r) => r.id));
  const moments = new Set(existing.map((r) => `${r.at}/${r.grams}`));
  return imported.filter((r) => !ids.has(r.id) && !moments.has(`${r.at}/${r.grams}`));
}
