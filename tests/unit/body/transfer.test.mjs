// Files in and out of Body: the CSV, Weighline backups and converted body reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VALUE_METRICS } from '../../../public/js/categories/body/model/metrics.js';
import { normalizeSettings } from '../../../public/js/categories/body/model/settings.js';
import { newReadings, parseImport, readingsCsv } from '../../../public/js/categories/body/model/transfer.js';
import { readFixture } from '../../helpers/scale-packets.mjs';

const entry = {
  id: '3b241101-e2bb-4255-8caf-4136c566a962',
  at: Date.UTC(2026, 0, 2, 7),
  grams: 70_000,
  cm: 175,
  source: 'estimate',
  note: '=2,"3"',
  tags: ['=test', 'Before bed'],
  values: { bodyFat: 14.2584961, score: 92 },
  display: { value: '70.00', unit: 'kg' },
  model: { revision: 'type2-2.2.2-r1', substitutions: ['fat1'] },
};
const profile = {
  id: 'p',
  name: 'Alex',
  unit: 'lb',
  cm: 175,
  birth: '1990-06-15',
  sex: 1,
  goal: 68_000,
  fatGoal: 13,
  entries: [
    entry,
    { id: 'm', at: 1000, grams: 71_000, cm: null, source: 'manual', note: '', values: {} },
    { id: 'r', at: 2000, grams: 71_500, cm: 175, source: 'import', originalSource: 'report', note: '', values: {} },
  ],
};
const backup = (patch = {}) => JSON.stringify({ format: 'weighline/1', profile: { ...profile, ...patch } });

test('a Weighline backup keeps ids, sources, notes, tags, estimates and the profile', () => {
  const { kind, readings, settings } = parseImport(backup());
  assert.equal(kind, 'weighline');
  assert.deepEqual(readings[0], {
    id: entry.id,
    at: entry.at,
    grams: 70_000,
    heightCm: 175,
    source: 'scale',
    scale: 'sampo-bf-z2401bl',
    values: { bodyFat: 14.2585, score: 92 },
    note: entry.note,
    tags: entry.tags,
    display: entry.display,
    model: entry.model,
  });
  assert.deepEqual(
    readings.map((r) => r.source),
    ['scale', 'manual', 'report'],
  );
  assert.deepEqual(settings, {
    birthDate: '1990-06-15',
    sex: 1,
    heightCm: 175,
    weightUnit: 'lb',
    goalGrams: 68_000,
    goalBodyFat: 13,
  });
});

test('importing the same readings again adds nothing', () => {
  const { readings } = parseImport(backup());
  assert.equal(newReadings(readings, []).length, 3);
  assert.equal(newReadings(readings, readings).length, 0);
  assert.equal(newReadings(readings, [{ ...readings[0], id: 'other' }]).length, 2);
});

test('broken files are refused as a whole, with a reason', () => {
  for (const [text, reason] of /** @type {[string, RegExp][]} */ ([
    ['nope', /not a JSON file/],
    ['null', /not a Weighline backup/],
    ['{"entries":{}}', /not a Weighline backup/],
    ['{"format":"weighline/1"}', /no entries/],
    [backup({ entries: [entry, { ...entry, id: 'x', grams: -1 }] }), /nothing was imported/],
    [backup({ entries: [{ ...entry, values: { unknown: 1 } }] }), /nothing was imported/],
  ]))
    assert.throws(() => parseImport(text), reason);
});

test('a body report keeps only known fields and checks itself', () => {
  const { expected } = readFixture('composition');
  const report = (patch = {}) =>
    JSON.stringify({
      kg: 70,
      cm: 175,
      measuredAt: '2026-01-01T01:23:00+08:00',
      bodyInfo: { ...expected, heartRate: 0, resistance: 'private' },
      ...patch,
    });
  const { kind, readings } = parseImport(report());
  const [reading] = readings;
  assert.equal(kind, 'report');
  assert.equal(reading.at, Date.UTC(2025, 11, 31, 17, 23));
  assert.equal(reading.source, 'report');
  assert.equal(reading.values.bodyFat, 14.2585);
  assert.equal(reading.values.fatRef0, 67.7842);
  assert.equal(reading.values.fraction0, 10.16);
  assert.equal(reading.values.pulse, undefined);
  assert.doesNotMatch(JSON.stringify(reading), /private/);
  assert.throws(() => parseImport(report({ kg: 80 })), /BMI/);
  assert.throws(() => parseImport(report({ measuredAt: 'today' })), /measuredAt/);
  assert.throws(() => parseImport(report({ bodyInfo: { x: 1 } })), /no supported/);
});

test('the CSV has one row per reading, every measurement, and never runs as a formula', () => {
  const { readings } = parseImport(backup());
  const csv = readingsCsv(readings, normalizeSettings({ sex: 1 }));
  const [header, first, ...rest] = csv.split('\r\n');
  assert.equal(rest.length, 2);
  assert.equal(header.split(',').length, 15 + Object.keys(VALUE_METRICS).length);
  assert.match(first, /"2026-01-02T07:00:00.000Z","70000","175","22.86"/);
  assert.match(first, /"SAMPO BF-Z2401BL","sampo-bf-z2401bl"/);
  assert.match(
    readingsCsv([{ ...readings[1], device: 'InBody 570' }], normalizeSettings({})),
    /"manual","InBody 570",""/,
  );
  assert.match(first, /"'=2,""3"""/);
  assert.match(first, /"'=test \| Before bed"/);
});
