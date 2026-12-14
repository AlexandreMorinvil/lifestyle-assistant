// Unit tests for public/shared/pedometer-precision.js and pure timeline geometry in timeline-chart.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MINUTE_DURATION_MS,
  MAX_MINUTE_STEPS,
  aggregateMinuteBins,
  emptyHourlyArray,
  emptyHourlyRollup,
  evaluatePrecisionCoverage,
  extractWalkingBouts,
  formatActiveDuration,
  formatMinuteOfDay,
  mergeHourlyRollups,
  mergeMinuteBuckets,
  rollupMinutesToHourly,
  sanitizeHourlyRollup,
  sanitizeMinuteBuckets,
  validatePrecisionPayload,
} from '../../public/shared/pedometer-precision.js';
import {
  describeTimelineBin,
  niceYAxis,
  prepareTimelineGeometry,
} from '../../public/js/categories/move/timeline-chart.js';

test('formatMinuteOfDay and formatActiveDuration format boundary values cleanly', () => {
  assert.equal(formatMinuteOfDay(0), '00:00');
  assert.equal(formatMinuteOfDay(495), '08:15');
  assert.equal(formatMinuteOfDay(1440), '24:00');
  assert.equal(formatMinuteOfDay(-5), '00:00');
  assert.equal(formatMinuteOfDay(2000), '24:00');

  assert.equal(formatActiveDuration(0), '0 min');
  assert.equal(formatActiveDuration(45_000), '45s');
  assert.equal(formatActiveDuration(14 * 60_000), '14 min');
  assert.equal(formatActiveDuration(60 * 60_000), '1h');
  assert.equal(formatActiveDuration(72 * 60_000), '1h 12m');
});

test('sanitizeMinuteBuckets normalizes tuples and objects, merges duplicates, clamps bounds, and sorts', () => {
  const clean = sanitizeMinuteBuckets([
    [500, 120, 45_000],
    { minute: 480, steps: 95, activeDurationMs: 40_000 },
    [480, 450, 35_000], // merges with minute 480 -> clamped to 500 steps, 60000 ms
    [-1, 50, 10_000], // out of bounds
    [1440, 50, 10_000], // out of bounds
    [600, 0, 10_000], // zero steps dropped
    [601, -5, 10_000], // negative dropped
    'bad',
    null,
  ]);
  assert.deepEqual(clean, [
    [480, MAX_MINUTE_STEPS, MAX_MINUTE_DURATION_MS],
    [500, 120, 45_000],
  ]);
  assert.deepEqual(sanitizeMinuteBuckets(null), []);
});

test('mergeMinuteBuckets is commutative and idempotent union-max preserving both epochs', () => {
  const morning = [
    [480, 100, 50_000],
    [481, 110, 55_000],
  ];
  const afternoon = [
    [481, 125, 58_000],
    [900, 90, 42_000],
  ];
  const ab = mergeMinuteBuckets(morning, afternoon);
  const ba = mergeMinuteBuckets(afternoon, morning);
  assert.deepEqual(ab, ba);
  assert.deepEqual(ab, [
    [480, 100, 50_000],
    [481, 125, 58_000],
    [900, 90, 42_000],
  ]);
  assert.deepEqual(mergeMinuteBuckets(ab, ab), ab);
});

test('rollupMinutesToHourly satisfies sum(minutes) === sum(hours)', () => {
  const buckets = [
    [60, 80, 30_000],
    [119, 120, 50_000],
    [540, 95, 45_000],
    [1439, 55, 25_000],
  ];
  const rolled = rollupMinutesToHourly(buckets);
  assert.equal(rolled.hourlySteps.length, 24);
  assert.equal(rolled.hourlySteps[1], 200);
  assert.equal(rolled.hourlySteps[9], 95);
  assert.equal(rolled.hourlySteps[23], 55);
  const sumHours = rolled.hourlySteps.reduce((a, b) => a + b, 0);
  const sumMinutes = buckets.reduce((a, [, s]) => a + s, 0);
  assert.equal(rolled.totalSteps, sumMinutes);
  assert.equal(sumHours, sumMinutes);
  assert.equal(rolled.totalDurationMs, 150_000);
});

test('sanitizeHourlyRollup and mergeHourlyRollups normalize and union-max 24-element arrays', () => {
  assert.equal(emptyHourlyArray().length, 24);
  const a = emptyHourlyRollup();
  a.steps[8] = 500;
  a.activeDurationMs[8] = 300_000;
  const b = sanitizeHourlyRollup({
    hourlySteps: [0, 0, 0, 0, 0, 0, 0, 0, 300, 900],
    hourlyDurationMs: [0, 0, 0, 0, 0, 0, 0, 0, 120_000, 450_000],
  });
  const merged = mergeHourlyRollups(a, b);
  assert.equal(merged.steps[8], 500);
  assert.equal(merged.steps[9], 900);
  assert.equal(merged.activeDurationMs[9], 450_000);
});

test('validatePrecisionPayload validates bounds and rejects malformed inputs', () => {
  const valid = validatePrecisionPayload({
    dateKey: '2026-07-01',
    generation: 2,
    buckets: [
      [510, 110, 55_000],
      [511, 90, 45_000],
    ],
    coverage: { kind: 'complete', tz: 'UTC' },
  });
  assert.equal(valid.generation, 2);
  assert.equal(valid.hourly.steps[8], 200);
  assert.equal(valid.coverage?.kind, 'complete');

  const hourlyOnly = validatePrecisionPayload({
    dateKey: '2026-07-01',
    generation: 0,
    buckets: [],
    hourly: { steps: emptyHourlyArray().map((v, i) => (i === 10 ? 450 : v)), activeDurationMs: emptyHourlyArray() },
  });
  assert.deepEqual(hourlyOnly.buckets, []);
  assert.equal(hourlyOnly.hourly.steps[10], 450);

  assert.throws(() => validatePrecisionPayload(null), /object/);
  assert.throws(() => validatePrecisionPayload({ dateKey: '2026-02-30' }), /Invalid dateKey/);
  assert.throws(() => validatePrecisionPayload({ dateKey: '2026-07-01', generation: -1 }), /generation/);
  assert.throws(() => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: 'bad' }), /array/);
  assert.throws(
    () =>
      validatePrecisionPayload({
        dateKey: '2026-07-01',
        buckets: Array.from({ length: 1441 }, (_, i) => [i % 1440, 1, 1000]),
      }),
    /maximum length/,
  );
  assert.throws(() => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: [[10]] }), /Invalid bucket tuple/);
  assert.throws(
    () => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: [[1440, 10, 1000]] }),
    /Invalid bucket minute/,
  );
  assert.throws(
    () => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: [[10, 501, 1000]] }),
    /Invalid bucket steps/,
  );
  assert.throws(
    () => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: [[10, 10, 60_001]] }),
    /Invalid bucket duration/,
  );
  assert.throws(
    () => validatePrecisionPayload({ dateKey: '2026-07-01', buckets: [], hourly: { steps: [1, 2, 3] } }),
    /24-element/,
  );
});

test('evaluatePrecisionCoverage verifies complete invariant, adjusted days, and uncovered gaps', () => {
  const buckets = [
    [480, 120, 55_000],
    [481, 130, 58_000],
  ];
  const rolled = rollupMinutesToHourly(buckets);
  const complete = evaluatePrecisionCoverage(
    {
      buckets,
      hourly: { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs },
      coverage: { kind: 'complete' },
    },
    {
      dateKey: '2026-07-01',
      generation: 0,
      sourceEpoch: 1,
      lastSeq: 1,
      priorMeasured: 0,
      currentMeasured: 250,
      adjustment: 500,
      hasExplicitValue: true,
      editRev: 1,
      coverage: { kind: 'complete' },
      clearedAt: null,
    },
  );
  assert.equal(complete.invariantHolds, true);
  assert.equal(complete.measuredSteps, 250);
  assert.equal(complete.adjustment, 500);
  assert.equal(complete.hasUncoveredGap, false);

  const partial = evaluatePrecisionCoverage(
    {
      buckets,
      hourly: { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs },
      coverage: { kind: 'partial' },
    },
    {
      dateKey: '2026-07-01',
      generation: 0,
      sourceEpoch: 1,
      lastSeq: 2,
      priorMeasured: 0,
      currentMeasured: 650,
      adjustment: 0,
      hasExplicitValue: true,
      editRev: 0,
      coverage: { kind: 'partial' },
      clearedAt: null,
    },
  );
  assert.equal(partial.invariantHolds, false);
  assert.equal(partial.hasUncoveredGap, true);
  assert.equal(partial.uncoveredSteps, 400);
});

test('aggregateMinuteBins supports 60m, 15m, 1m, cumulative mode, and hourly fallback', () => {
  const buckets = [
    [60, 100, 45_000],
    [65, 120, 50_000],
    [76, 80, 40_000],
  ];
  const hourlyBins = aggregateMinuteBins(buckets, 60);
  assert.equal(hourlyBins.length, 24);
  assert.equal(hourlyBins[1].steps, 300);

  const qtrBins = aggregateMinuteBins(buckets, 15, { cumulative: true });
  assert.equal(qtrBins.length, 96);
  assert.equal(qtrBins[4].steps, 220);
  assert.equal(qtrBins[5].steps, 80);
  assert.equal(qtrBins[5].value, 300);

  const minBins = aggregateMinuteBins(buckets, 1);
  assert.equal(minBins.length, 1440);
  assert.equal(minBins[65].steps, 120);

  const hourlyOnly = emptyHourlyRollup();
  hourlyOnly.steps[14] = 900;
  const fallback = aggregateMinuteBins([], 60, { hourly: hourlyOnly });
  assert.equal(fallback[14].steps, 900);

  assert.throws(() => aggregateMinuteBins(buckets, 10), /Invalid binSizeMin/);
});

test('extractWalkingBouts groups near-contiguous active minutes and skips tiny micro-bursts', () => {
  const buckets = [
    [480, 10, 5_000], // below minSteps=30 threshold
    [510, 95, 55_000],
    [511, 105, 58_000],
    // 1-minute gap (<= maxGapMinutes=2) should merge into same bout
    [513, 100, 57_000],
    // 10-minute gap starts a new bout
    [524, 110, 60_000],
    [525, 90, 50_000],
  ];
  const bouts = extractWalkingBouts(buckets, { minSteps: 30, maxGapMinutes: 2 });
  assert.equal(bouts.length, 2);
  assert.equal(bouts[0].startMinute, 510);
  assert.equal(bouts[0].endMinute, 513);
  assert.equal(bouts[0].steps, 300);
  assert.ok(bouts[0].avgCadenceSpm > 90);
  assert.equal(bouts[1].startMinute, 524);
  assert.equal(bouts[1].endMinute, 525);
  assert.equal(bouts[1].steps, 200);
  assert.deepEqual(extractWalkingBouts([]), []);
});

test('prepareTimelineGeometry builds 60m, 15m, and 1m geometry with future masking and edge-clamped tooltips', () => {
  const buckets = [
    [0, 120, 50_000],
    [485, 210, 60_000],
    [1380, 150, 55_000],
  ];
  const g60 = prepareTimelineGeometry({ buckets, resolution: '60m', selectedIndex: 0, width: 500 });
  assert.equal(g60.bins.length, 24);
  assert.equal(g60.bins[0].steps, 120);
  assert.equal(g60.bins[8].steps, 210);
  assert.ok(g60.tooltip);
  assert.ok(g60.tooltip.x >= g60.pad.l, 'left edge clamped');
  assert.equal(describeTimelineBin(g60.selectedBin), '00:00–01:00 · 120 steps · 50s active');

  const gRight = prepareTimelineGeometry({ buckets, resolution: '60m', selectedIndex: 23, width: 500 });
  assert.ok(gRight.tooltip);
  assert.ok(gRight.tooltip.x + gRight.tooltip.width <= gRight.width - gRight.pad.r + 0.5, 'right edge clamped');

  const g15 = prepareTimelineGeometry({ buckets, resolution: '15m', maxMinute: 600, selectedIndex: 40 });
  assert.equal(g15.bins.length, 96);
  assert.equal(g15.bins[40].isFuture, true);
  assert.equal(g15.selectedIndex, null, 'future bin is not selectable');

  const g1 = prepareTimelineGeometry({ buckets, resolution: '1m', selectedIndex: 485 });
  assert.equal(g1.bins.length, 1440);
  assert.equal(g1.selectedBin?.rangeLabel, '08:05');
  assert.equal(g1.selectedBin?.steps, 210);

  const axis = niceYAxis(0);
  assert.equal(axis.yMin, 0);
  assert.ok(axis.yMax > 0);
});
