// Math parity audit between the standalone Pedometer prototype (`pedometer-metrics.js` / `pedometer-calendar.js`)
// and the host Move domain (`public/shared/activity.js` / `public/shared/stats.js`), plus structural validation of
// the shared synthetic fixtures under `tests/fixtures/move/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as Act from '../../public/shared/activity.js';
import * as S from '../../public/shared/stats.js';

const MOVE_FIXTURES_DIR = new URL('../fixtures/move/', import.meta.url);
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

test('math parity: strideCm defaults to 76 cm (not prototype 70/72 cm) and validates [30, 150]', () => {
  assert.equal(Act.activityObjectives({}).strideCm, 76);
  assert.equal(Act.activityObjectives({ objectives: { steps: { strideCm: 29 } } }).strideCm, 76);
  assert.equal(Act.activityObjectives({ objectives: { steps: { strideCm: 30 } } }).strideCm, 30);
  assert.equal(Act.activityObjectives({ objectives: { steps: { strideCm: 150 } } }).strideCm, 150);
  assert.equal(Act.activityObjectives({ objectives: { steps: { strideCm: 151 } } }).strideCm, 76);
  assert.equal(Act.activityObjectives({ objectives: { steps: { strideCm: 76.6 } } }).strideCm, 77);
});

test('math parity: host distance uses continuous km/mi with 1 decimal (<100) and 0 decimals (>=100)', () => {
  // Deliberate host vs prototype difference:
  // - Prototype floors meters/centi-miles and formats 2 decimals (e.g. "7.60 km", "4.72 mi") with default 70 cm stride.
  // - Host Move keeps continuous (steps * strideCm) / 100000 in km (and * 0.621371 for mi), formatted to 1 decimal
  //   below 100 and 0 decimals at/above 100, using configured strideCm (default 76 cm).
  const kmObj = Act.activityObjectives({});
  const miObj = Act.activityObjectives({ objectives: { steps: { distanceUnit: 'mi', strideCm: 76 } } });

  assert.equal(Act.estimateDistance(null, kmObj), null);
  assert.equal(Act.formatDistance(null, kmObj), '—');
  assert.equal(Act.estimateDistance(0, kmObj), 0);
  assert.equal(Act.formatDistance(0, kmObj), '0.0 km');

  assert.ok(Math.abs(Act.estimateDistance(10_000, kmObj) - 7.6) < 1e-12);
  assert.equal(Act.formatDistance(10_000, kmObj), '7.6 km');
  assert.ok(Math.abs(Act.estimateDistance(10_000, miObj) - 7.6 * 0.621371) < 1e-12);
  assert.equal(Act.formatDistance(10_000, miObj), '4.7 mi');

  // At >= 100 distance units, formatDistance drops the fractional digit.
  assert.equal(Act.formatDistance(150_000, kmObj), '114 km');
  assert.equal(Act.formatDistance(250_000, miObj), '118 mi');
});

test('math parity: local date keys and addDays stay calendar-accurate across DST transitions and leap years', (t) => {
  const originalTz = process.env.TZ;
  t.after(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  for (const zone of ['UTC', 'America/New_York', 'Europe/Paris']) {
    process.env.TZ = zone;
    // Spring-forward and fall-back transitions (US: Mar 8 / Nov 1 2026; EU: Mar 29 / Oct 25 2026)
    assert.equal(S.addDays('2026-03-07', 1), '2026-03-08', `${zone} US spring forward`);
    assert.equal(S.addDays('2026-03-08', 1), '2026-03-09', `${zone} day after US spring forward`);
    assert.equal(S.addDays('2026-03-28', 1), '2026-03-29', `${zone} EU spring forward`);
    assert.equal(S.addDays('2026-10-25', 1), '2026-10-26', `${zone} EU fall back`);
    assert.equal(S.addDays('2026-11-01', 1), '2026-11-02', `${zone} US fall back`);
    // Leap year February
    assert.equal(S.addDays('2028-02-28', 1), '2028-02-29', `${zone} leap day`);
    assert.equal(S.addDays('2028-02-29', 1), '2028-03-01', `${zone} after leap day`);
  }
});

test('math parity: host weeks and month calendars are strictly Monday-first (unlike prototype Sunday default)', () => {
  // 2026-06-29 is Monday, 2026-07-05 is Sunday.
  assert.equal(S.weekStart('2026-06-29'), '2026-06-29');
  assert.equal(S.weekStart('2026-07-05'), '2026-06-29');
  assert.equal(S.weekStart('2026-07-06'), '2026-07-06');

  const w = Act.weekSummary({}, '2026-07-05', {}, '2026-07-05');
  assert.equal(w.weekStart, '2026-06-29');
  assert.equal(w.weekEnd, '2026-07-05');
  assert.deepEqual(
    w.days.map((d) => d.dowIndex),
    [0, 1, 2, 3, 4, 5, 6],
  );
  assert.equal(w.days[0].key, '2026-06-29');
  assert.equal(w.days[6].key, '2026-07-05');

  // March 2026 starts on Sunday -> 6 leading blanks in a Monday-first calendar.
  const mar = Act.monthCalendarData({}, 2026, 2, {}, '2026-03-31');
  assert.equal(
    mar.cells.slice(0, 6).every((c) => c.blank),
    true,
  );
  assert.equal(mar.cells[6].blank, false);
  if (!mar.cells[6].blank) {
    assert.equal(mar.cells[6].key, '2026-03-01');
  }
});

test('math parity: explicit 0 steps counts as logged sedentary day while absent stays unlogged', () => {
  const settings = S.mergeSettings({});
  const obj = Act.activityObjectives(settings);

  // Thresholds at default goal=7000, stretch=10000:
  // 0 -> level 0 (quiet), 1749 -> 0, 1750 (25%) -> 1 (moving), 4199 -> 1, 4200 (60%) -> 2 (active),
  // 6999 -> 2, 7000 (100%) -> 3 (goal), 9999 -> 3, 10000 -> 4 (stretch).
  assert.equal(Act.stepIntensityLevel(0, obj), 0);
  assert.equal(Act.stepIntensityLevel(1749, obj), 0);
  assert.equal(Act.stepIntensityLevel(1750, obj), 1);
  assert.equal(Act.stepIntensityLevel(4199, obj), 1);
  assert.equal(Act.stepIntensityLevel(4200, obj), 2);
  assert.equal(Act.stepIntensityLevel(6999, obj), 2);
  assert.equal(Act.stepIntensityLevel(7000, obj), 3);
  assert.equal(Act.stepIntensityLevel(9999, obj), 3);
  assert.equal(Act.stepIntensityLevel(10000, obj), 4);

  const entries = {
    '2026-06-29': { steps: 7000 }, // active day
    '2026-06-30': { steps: 0 }, // explicit zero: logged, not active, counts in avgSteps
    '2026-07-01': { wake: '07:00' }, // sleep-only: unlogged for Move
  };
  assert.equal(Act.daySteps(entries, '2026-06-30'), 0);
  assert.equal(Act.daySteps(entries, '2026-07-01'), null);

  const w = Act.weekSummary(entries, '2026-06-29', settings, '2026-07-01');
  assert.equal(w.loggedDays, 2);
  assert.equal(w.activeDays, 1);
  assert.equal(w.totalSteps, 7000);
  assert.equal(w.avgSteps, 3500);

  const msgZero = Act.activityOverviewMessage(0, w, obj, true);
  assert.ok(msgZero.includes(`${Act.formatSteps(7000)} steps to go`));
  const msgMissing = Act.activityOverviewMessage(null, w, obj, true);
  assert.match(msgMissing, /No steps logged yet today/);
});

test('regression: shared Sleep + Move dates isolate clearing Move vs clearing Sleep', () => {
  const entries = {
    '2026-06-29': { wake: '07:00', bedtime: '23:00', napMin: 0, steps: 8400, customArchived: 'keep' },
    '2026-06-30': { wake: '06:50', outOfBed: '07:00', disrupted: false, napMin: 0, steps: 6200 },
  };

  // Clearing Move preserves all Sleep & archived fields.
  assert.deepEqual(Act.mergeActivityLog(entries, '2026-06-29', { steps: null }), {
    wake: '07:00',
    bedtime: '23:00',
    napMin: 0,
    customArchived: 'keep',
  });

  // Clearing Sleep via mergeNightLog preserves steps & archived fields on both days.
  const { prevEntry, curEntry } = S.mergeNightLog(entries, '2026-06-30', { night: {}, morning: {}, tonight: {} });
  assert.deepEqual(prevEntry, { wake: '07:00', napMin: 0, steps: 8400, customArchived: 'keep' });
  assert.deepEqual(curEntry, { steps: 6200 });
});

test('shared synthetic fixtures under tests/fixtures/move/ are complete and internally consistent', () => {
  const files = readdirSync(MOVE_FIXTURES_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();
  assert.deepEqual(files, [
    'competing-manual-edit.json',
    'correction-sequence.json',
    'midnight-and-reboot.json',
    'phone-transfer.json',
    'zero-vs-clear.json',
  ]);

  for (const file of files) {
    const raw = JSON.parse(readFileSync(new URL(file, MOVE_FIXTURES_DIR), 'utf8'));
    assert.equal(typeof raw.name, 'string');
    assert.equal(typeof raw.description, 'string');
    if (raw.dateKey) assert.match(raw.dateKey, DATE_KEY_RE);
  }

  // Verify both delivery orders in correction-sequence.json converge to the exact same 5,080 state.
  const corr = JSON.parse(readFileSync(new URL('correction-sequence.json', MOVE_FIXTURES_DIR), 'utf8'));
  assert.equal(corr.orders.length, 2);
  assert.deepEqual(corr.orders[0].convergedState, {
    measured: 2080,
    adjustment: 3000,
    editRev: 1,
    publicSteps: 5080,
  });
  assert.deepEqual(corr.orders[0].convergedState, corr.orders[1].convergedState);

  // Verify hardwareSensorSequence arithmetic in midnight-and-reboot.json.
  const mid = JSON.parse(readFileSync(new URL('midnight-and-reboot.json', MOVE_FIXTURES_DIR), 'utf8'));
  let prevRaw = null;
  /** @type {Record<string, number>} */
  const dayTotals = {};
  for (const ev of mid.hardwareSensorSequence) {
    assert.match(ev.dateKey, DATE_KEY_RE);
    let delta = 0;
    if (prevRaw != null && !ev.rebooted && ev.rawCounter >= prevRaw) {
      delta = ev.rawCounter - prevRaw;
    }
    prevRaw = ev.rawCounter;
    dayTotals[ev.dateKey] = (dayTotals[ev.dateKey] || 0) + delta;
    assert.equal(delta, ev.expectedDelta);
    assert.equal(dayTotals[ev.dateKey], ev.expectedDayMeasured);
  }
  assert.deepEqual(dayTotals, { '2026-07-05': 850, '2026-07-06': 150 });
});
