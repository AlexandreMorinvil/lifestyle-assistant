// Body readings and numbers: storage form, validation, trends, scores, goals and range bars.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METRICS, fromGrams, metricUnit, toGrams } from '../../../public/js/categories/body/model/metrics.js';
import {
  decodeReading,
  encodeReading,
  lastPerDay,
  newReadingId,
  readingDateKey,
  readingField,
  readingsFrom,
  readingsOf,
  roundValues,
  series,
  summarize,
  usedDevices,
  usedTags,
  validateReading,
  valueAt,
} from '../../../public/js/categories/body/model/readings.js';
import {
  bodyFatGoal,
  goalProgress,
  rangeBounds,
  recompDetails,
  weightGoal,
  zoneFor,
} from '../../../public/js/categories/body/model/scores.js';
import { normalizeSettings, validateSettings } from '../../../public/js/categories/body/model/settings.js';
import { trendLinesFor } from '../../../public/js/categories/body/model/trend-lines.js';
import { provenance } from '../../../public/js/categories/body/provenance.js';
import { deviceName } from '../../../public/js/categories/body/scales/registry.js';

const kg = normalizeSettings({ weightUnit: 'kg', sex: 1 });
/** @returns {import('../../../public/js/categories/body/types.js').Reading} */
const reading = (patch = {}) => ({
  id: 'one',
  at: new Date(2026, 5, 10, 7, 30).getTime(),
  grams: 75_000,
  heightCm: 180,
  source: 'manual',
  values: {},
  note: '',
  tags: [],
  ...patch,
});

test('a reading survives being stored, without empty fields', () => {
  const full = reading({
    values: { bodyFat: 20.1 },
    note: 'Hi',
    tags: ['Before bed'],
    scale: 'x',
    device: 'InBody 570',
  });
  for (const r of [reading(), full]) {
    const stored = JSON.parse(JSON.stringify(encodeReading(r)));
    assert.equal(stored.id, undefined);
    assert.deepEqual(decodeReading(r.id, stored, '2026-06-10'), { ...r, dateKey: '2026-06-10' });
    assert.deepEqual(encodeReading({ ...r, dateKey: '2026-06-10' }), encodeReading(r));
  }
  assert.equal('note' in encodeReading(reading()), false);
  assert.equal('tags' in encodeReading(reading()), false);
});

test('readings are collected from every day, newest first, and unusable ones are skipped', () => {
  const later = reading({ id: 'two', at: new Date(2026, 5, 10, 22).getTime() });
  const entries = {
    '2026-06-09': { steps: 4000 },
    '2026-06-10': {
      steps: 5000,
      [readingField('one')]: encodeReading(reading()),
      [readingField('two')]: encodeReading(later),
      [readingField('bad')]: { at: 'never' },
      [readingField('none')]: null,
    },
    '2026-06-11': { [readingField('three')]: encodeReading(reading({ id: 'three', at: later.at + 86_400_000 })) },
  };
  assert.deepEqual(
    readingsFrom(entries).map((r) => r.id),
    ['three', 'two', 'one'],
  );
  assert.deepEqual(
    readingsOf(entries['2026-06-10'], '2026-06-10').map((r) => r.id),
    ['two', 'one'],
  );
  assert.deepEqual(readingsOf(undefined, '2026-06-10'), []);
  assert.equal(readingDateKey(later), '2026-06-10');
  // Stored under another day, for example measured in another time zone.
  const [abroad] = readingsOf(entries['2026-06-10'], '2026-06-09');
  assert.equal(readingDateKey(abroad), '2026-06-09');
});

test('a measurement from a newer version is kept but cannot be saved by this one as its own', () => {
  const stored = encodeReading(reading({ values: { bodyFat: 20, futureMetric: 3 } }));
  assert.equal(decodeReading('one', stored, '2026-06-10')?.values.futureMetric, 3);
  assert.throws(() => validateReading(reading({ values: { futureMetric: 3 } })));
});

test('invalid readings are refused', () => {
  validateReading(reading({ id: newReadingId(), values: { weightChange: -3 } }));
  for (const bad of [
    { id: 'a/b' },
    { id: '' },
    { at: NaN },
    { grams: 0 },
    { grams: 70.5 },
    { heightCm: 10 },
    { source: 'sample' },
    { values: { bodyFat: -1 } },
    { values: { bodyFat: 101 } },
    { values: { constructor: 2 } },
    { note: 'a'.repeat(501) },
    { tags: ['a', 'a'] },
    { tags: [''] },
    { tags: ['a\nline'] },
    { tags: [1] },
    { tags: ['a'.repeat(33)] },
    { tags: Array.from({ length: 11 }, (_, i) => String(i)) },
    { device: '' },
    { device: ' InBody' },
    { device: 'a'.repeat(61) },
    { model: { revision: 1 } },
    { display: { value: 'heavy', unit: 'kg' } },
  ])
    assert.throws(() => validateReading(/** @type {any} */ (reading(bad))), undefined, JSON.stringify(bad));
});

test('the device is the one typed in, or the scale that measured the reading', () => {
  const measured = reading({ source: 'scale', scale: 'sampo-bf-z2401bl' });
  const typed = reading({ device: 'InBody 570' });
  assert.equal(deviceName(measured), 'SAMPO BF-Z2401BL');
  assert.equal(deviceName(typed), 'InBody 570');
  assert.equal(deviceName(reading()), null);
  assert.match(provenance(measured), /^Weight measured with SAMPO BF-Z2401BL\./);
  assert.match(provenance(typed), /^Measured with InBody 570\. Entered manually\./);
  assert.match(provenance(reading()), /^Entered manually\./);
  assert.deepEqual(usedDevices([measured, typed, reading({ device: 'Gym scale' }), typed]), [
    'InBody 570',
    'Gym scale',
  ]);
});

test('units: pounds round-trip and only weight follows the unit', () => {
  assert.equal(toGrams(fromGrams(64_000, 'lb'), 'lb'), 64_000);
  assert.equal(valueAt(reading(), 'weight', { ...kg, weightUnit: 'lb' })?.toFixed(1), '165.3');
  assert.equal(metricUnit('weight', { weightUnit: 'lb' }), 'lb');
  assert.equal(metricUnit('fatMass', { weightUnit: 'lb' }), 'kg');
  assert.deepEqual(roundValues({ a: 1.234567 }), { a: 1.2346 });
  assert.equal(METRICS.bodyFat.max, 100);
});

test('a trend covers whole days, skips missing values and is oldest first', () => {
  const day = (/** @type {number} */ d, patch = {}) =>
    reading({ id: `d${d}`, at: new Date(2026, 5, d, 8).getTime(), grams: 70_000 + d * 100, ...patch });
  const list = [day(12, { values: { bodyFat: 18 } }), day(11), day(10, { values: { bodyFat: 20 } }), day(1)];
  const points = series(list, 'weight', kg, '2026-06-10');
  assert.deepEqual(
    points.map((p) => p.value),
    [71, 71.1, 71.2],
  );
  const { average, low, high, change } = summarize(points);
  assert.deepEqual([average?.toFixed(1), low, high, change?.toFixed(1)], ['71.1', 71, 71.2, '0.2']);
  assert.equal(series(list, 'bodyFat', kg).length, 2);
  assert.equal(summarize([]).average, null);
  assert.equal(summarize(points.slice(0, 1)).change, null);
  const evening = { at: new Date(2026, 5, 12, 22).getTime(), value: 72 };
  assert.equal(lastPerDay([...points, evening]).get('2026-06-12'), 72);
  assert.deepEqual(usedTags([day(2, { tags: ['b', 'a'] }), day(1, { tags: ['a'] })]), ['b', 'a']);
});

test('recomp score, zones and goals for a known body composition', () => {
  const before = reading({
    grams: 78_000,
    heightCm: 178,
    values: { bodyFat: 19.7, fatMass: 15.366, lean: 62.634, visceral: 6, score: 87 },
  });
  const fmi = Number(valueAt(before, 'fmi', kg));
  const ffmi = Number(valueAt(before, 'ffmi', kg));
  assert.ok(Math.abs(fmi + ffmi - Number(valueAt(before, 'bmi', kg))) < 1e-9);
  assert.equal(valueAt(before, 'recomp', { ...kg, sex: null }), null);
  assert.equal(valueAt(null, 'weight', kg), null);
  assert.equal(zoneFor('fmi', fmi, null), null);
  assert.equal(recompDetails(before, 1)?.score, 54);
  assert.equal(zoneFor('fmi', fmi, 1)?.label, 'Soft');
  assert.equal(zoneFor('ffmi', ffmi, 1)?.label, 'Active');

  // Losing 5 kg of fat only.
  const after = reading({
    ...before,
    id: 'two',
    grams: 73_000,
    values: { fatMass: 10.366, lean: 62.634, visceral: 6 },
  });
  assert.equal(recompDetails(after, 1)?.score, 74);

  const goals = normalizeSettings({ sex: 1, goalGrams: 72_000, goalBodyFat: 13 });
  assert.equal(((bodyFatGoal([before], before, goals)?.fatLeftGrams ?? 0) / 1000).toFixed(2), '6.01');
  assert.equal(weightGoal([before], before, goals)?.leftGrams, 6000);
  assert.equal(weightGoal([after, before], after, goals)?.percent, 83);
  const reached = normalizeSettings({ sex: 1, goalGrams: 78_000, goalBodyFat: 20 });
  assert.equal(bodyFatGoal([before], before, reached)?.reached, true);
  assert.equal(weightGoal([before], before, reached)?.percent, 100);
  assert.equal(weightGoal([before], before, kg), null);
  assert.equal(bodyFatGoal([reading()], reading(), goals), null);
});

test('goal progress works for losing and gaining', () => {
  assert.equal(goalProgress(50_000, 54_000, 60_000), 40);
  assert.equal(goalProgress(60_000, 54_000, 50_000), 60);
  assert.equal(goalProgress(50_000, 52_000, 50_000), 0);
  assert.equal(goalProgress(50_000, null, 50_000), null);
});

test('range bars use typical ranges, widened by values outside them', () => {
  assert.deepEqual(rangeBounds('weight', [70.4, null], kg), [30, 150]);
  assert.deepEqual(rangeBounds('weight', [155.2], { ...kg, weightUnit: 'lb' }), [70, 330]);
  assert.deepEqual(rangeBounds('fmi', [6.1], { ...kg, sex: 0 }), [2, 12]);
  assert.deepEqual(rangeBounds('weight', [25.4, 162.3], kg), [25, 163]);
});

test('settings drop invalid values when read and refuse them when saved', () => {
  const clean = normalizeSettings({ birthDate: '1990-02-30', sex: 2, heightCm: 5, weightUnit: 'stone', goalGrams: -1 });
  assert.deepEqual(clean, normalizeSettings(undefined));
  assert.equal(clean.weightUnit, 'kg');
  validateSettings({ birthDate: '1990-06-15', sex: 0, heightCm: null, goalBodyFat: 13 });
  for (const bad of [{ birthDate: '2999-01-01' }, { heightCm: 400 }, { goalBodyFat: 2 }, { goalBodyFat: 65 }])
    assert.throws(() => validateSettings(bad));
});

test('trend lines: goals show on their own metric, and custom lines can be levels or series', () => {
  const settings = normalizeSettings({ goalGrams: 68_000, goalBodyFat: 13 });
  const lines = (/** @type {string} */ key, /** @type {any} */ definitions) =>
    trendLinesFor({ key, settings, readings: [] }, definitions);
  assert.deepEqual(
    lines('weight').map((l) => [l.id, l.shape.value]),
    [['goalWeight', 68]],
  );
  assert.deepEqual(
    lines('bodyFat').map((l) => l.id),
    ['goalBodyFat'],
  );
  assert.deepEqual(lines('bmi'), []);
  const custom = { id: 'x', chip: 'X', label: 'x', color: 'red' };
  assert.equal(lines('bmi', [{ ...custom, resolve: () => ({ points: [{ at: 1, value: 2 }] }) }]).length, 1);
  assert.equal(lines('bmi', [{ ...custom, resolve: () => ({ points: [] }) }]).length, 0);
});
