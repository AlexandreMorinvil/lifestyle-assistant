// @ts-check
// Pure sparse 1-minute passive step precision domain module.
// Zero DOM, SQLite, or Android imports — shared by both server and client.
//
// Canonical wire / storage shape for a local day's minute buckets:
//   Sorted, strictly non-zero triples: [minuteOfDay (0..1439), steps (> 0), activeDurationMs (>= 0)]
import { isValidDateKey } from './dates.js';
import { computeMeasuredSteps, normalizeCoverage } from './move-reconcile.js';

/** @import { HourlyRollup, MinuteBucket, MoveDayCoverage, MoveDayState, PrecisionDayRecord } from './types.js' */

export const MINUTES_PER_DAY = 1440;
export const HOURS_PER_DAY = 24;
export const MAX_MINUTE_STEPS = 500;
export const MAX_MINUTE_DURATION_MS = 60_000;
export const MAX_HOUR_STEPS = 30_000;
export const MAX_HOUR_DURATION_MS = 3_600_000;
export const MAX_BUCKETS_PER_DAY = 1440;
export const VALID_BIN_SIZES = Object.freeze([1, 5, 15, 60]);

/**
 * Returns a fresh 24-element zero array for hourly step or duration rollups.
 * @returns {number[]}
 */
export function emptyHourlyArray() {
  return new Array(HOURS_PER_DAY).fill(0);
}

/**
 * Returns an empty 24-hour rollup object.
 * @returns {HourlyRollup}
 */
export function emptyHourlyRollup() {
  return {
    steps: emptyHourlyArray(),
    activeDurationMs: emptyHourlyArray(),
  };
}

/**
 * @param {number} n
 * @returns {string}
 */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Formats a minute-of-day (`0..1440`) as `'HH:MM'`.
 * @param {number} minute
 * @returns {string}
 */
export function formatMinuteOfDay(minute) {
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY, Math.floor(Number(minute) || 0)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

/**
 * Formats a compact active duration string (`'45s'`, `'14 min'`, `'1h 12m'`).
 * @param {number} ms
 * @returns {string}
 */
export function formatActiveDuration(ms) {
  const safeMs = Math.max(0, Math.round(Number(ms) || 0));
  if (safeMs <= 0) return '0 min';
  if (safeMs < 60_000) return `${Math.max(1, Math.round(safeMs / 1000))}s`;
  const totalMin = Math.round(safeMs / 60_000);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Validates and normalizes sparse 1-minute buckets:
 * - accepts `[minute, steps, durationMs]` tuples (or `{ minute, steps, durationMs | activeDurationMs }` objects)
 * - keeps only integer minutes in `0..1439`
 * - merges duplicate minutes by summing steps & duration
 * - drops zero/negative/non-finite step entries
 * - clamps steps (<= maxStepsPerMinute) and durationMs (<= maxDurationPerMinuteMs)
 * - sorts ascending by `minuteOfDay`
 *
 * @param {unknown} raw
 * @param {{ maxStepsPerMinute?: number, maxDurationPerMinuteMs?: number }} [options]
 * @returns {MinuteBucket[]}
 */
export function sanitizeMinuteBuckets(
  raw,
  { maxStepsPerMinute = MAX_MINUTE_STEPS, maxDurationPerMinuteMs = MAX_MINUTE_DURATION_MS } = {},
) {
  if (!Array.isArray(raw) || raw.length === 0) return [];

  /** @type {Map<number, [number, number]>} */
  const merged = new Map();

  for (const item of raw) {
    let rawMin;
    let rawSteps;
    let rawDur;

    if (Array.isArray(item)) {
      rawMin = item[0];
      rawSteps = item[1];
      rawDur = item[2];
    } else if (item && typeof item === 'object') {
      const obj = /** @type {Record<string, unknown>} */ (item);
      rawMin = obj.minute ?? obj.minuteOfDay;
      rawSteps = obj.steps ?? obj.stepCount;
      rawDur = obj.activeDurationMs ?? obj.durationMs;
    } else {
      continue;
    }

    const minute = Number(rawMin);
    if (!Number.isInteger(minute) || minute < 0 || minute >= MINUTES_PER_DAY) continue;

    const stepsNum = Number(rawSteps);
    if (!Number.isFinite(stepsNum) || stepsNum <= 0) continue;
    const steps = Math.floor(stepsNum);
    if (steps <= 0) continue;

    const durNum = Number(rawDur);
    const durationMs = Number.isFinite(durNum) && durNum > 0 ? Math.floor(durNum) : 0;

    const prev = merged.get(minute);
    if (prev) {
      prev[0] += steps;
      prev[1] += durationMs;
    } else {
      merged.set(minute, [steps, durationMs]);
    }
  }

  /** @type {MinuteBucket[]} */
  const out = [];
  for (const [minute, [steps, durationMs]] of merged.entries()) {
    const clampedSteps = Math.min(maxStepsPerMinute, steps);
    if (clampedSteps <= 0) continue;
    const clampedDur = Math.min(maxDurationPerMinuteMs, durationMs);
    out.push([minute, clampedSteps, clampedDur]);
  }

  out.sort((a, b) => a[0] - b[0]);
  return out;
}

/**
 * Normalizes a 24-hour rollup object (`{ steps: number[24], activeDurationMs: number[24] }`).
 * @param {unknown} raw
 * @returns {HourlyRollup}
 */
export function sanitizeHourlyRollup(raw) {
  const steps = emptyHourlyArray();
  const activeDurationMs = emptyHourlyArray();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { steps, activeDurationMs };
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : Array.isArray(obj.hourlySteps) ? obj.hourlySteps : [];
  const rawDur = Array.isArray(obj.activeDurationMs)
    ? obj.activeDurationMs
    : Array.isArray(obj.hourlyDurationMs)
      ? obj.hourlyDurationMs
      : [];

  for (let h = 0; h < HOURS_PER_DAY; h += 1) {
    const s = Number(rawSteps[h]);
    if (Number.isFinite(s) && s > 0) {
      steps[h] = Math.min(MAX_HOUR_STEPS, Math.floor(s));
    }
    const d = Number(rawDur[h]);
    if (Number.isFinite(d) && d > 0) {
      activeDurationMs[h] = Math.min(MAX_HOUR_DURATION_MS, Math.floor(d));
    }
  }
  return { steps, activeDurationMs };
}

/**
 * Commutative, idempotent union-max merge for two days' sparse minute buckets within the same generation.
 * Preserves minutes recorded across offline retries or phone transfers on the same local date.
 * @param {unknown} existingRaw
 * @param {unknown} incomingRaw
 * @param {{ maxStepsPerMinute?: number, maxDurationPerMinuteMs?: number }} [options]
 * @returns {MinuteBucket[]}
 */
export function mergeMinuteBuckets(existingRaw, incomingRaw, options = {}) {
  const existing = sanitizeMinuteBuckets(existingRaw, options);
  const incoming = sanitizeMinuteBuckets(incomingRaw, options);
  /** @type {Map<number, [number, number]>} */
  const byMinute = new Map();

  for (const [m, s, d] of existing) {
    byMinute.set(m, [s, d]);
  }
  for (const [m, s, d] of incoming) {
    const prev = byMinute.get(m);
    if (!prev) {
      byMinute.set(m, [s, d]);
    } else {
      byMinute.set(m, [Math.max(prev[0], s), Math.max(prev[1], d)]);
    }
  }

  return Array.from(byMinute.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([m, [s, d]]) => [m, s, d]);
}

/**
 * Merges two 24-hour rollups via element-wise max (used only when no minute buckets are present).
 * @param {unknown} existingRaw
 * @param {unknown} incomingRaw
 * @returns {HourlyRollup}
 */
export function mergeHourlyRollups(existingRaw, incomingRaw) {
  const a = sanitizeHourlyRollup(existingRaw);
  const b = sanitizeHourlyRollup(incomingRaw);
  const steps = emptyHourlyArray();
  const activeDurationMs = emptyHourlyArray();
  for (let h = 0; h < HOURS_PER_DAY; h += 1) {
    steps[h] = Math.max(a.steps[h], b.steps[h]);
    activeDurationMs[h] = Math.max(a.activeDurationMs[h], b.activeDurationMs[h]);
  }
  return { steps, activeDurationMs };
}

/**
 * Rolls sparse 1-minute buckets up into 24-element hourly arrays and totals.
 * Invariant: `totalSteps === sum(hourlySteps) === sum(buckets.steps)`.
 * @param {unknown} buckets
 * @returns {{ hourlySteps: number[], hourlyDurationMs: number[], totalSteps: number, totalDurationMs: number }}
 */
export function rollupMinutesToHourly(buckets) {
  const clean = sanitizeMinuteBuckets(buckets);
  const hourlySteps = emptyHourlyArray();
  const hourlyDurationMs = emptyHourlyArray();
  let totalSteps = 0;
  let totalDurationMs = 0;

  for (const [minute, steps, durationMs] of clean) {
    const hour = Math.floor(minute / 60);
    hourlySteps[hour] += steps;
    hourlyDurationMs[hour] += durationMs;
    totalSteps += steps;
    totalDurationMs += durationMs;
  }

  return { hourlySteps, hourlyDurationMs, totalSteps, totalDurationMs };
}

/**
 * Strictly validates an incoming `move.precisionPut` / `PUT /api/v1/precision/:dateKey` payload
 * and returns canonical `{ dateKey, generation, buckets, hourly, coverage }`.
 * Throws `Error` on malformed or out-of-bounds payloads (converted to `ValidationError` on server).
 *
 * @param {Record<string, any>} payload
 * @returns {{
 *   dateKey: string,
 *   generation: number,
 *   buckets: MinuteBucket[],
 *   hourly: HourlyRollup,
 *   coverage: MoveDayCoverage | null,
 * }}
 */
export function validatePrecisionPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Precision payload must be an object');
  }
  const dateKey = payload.dateKey;
  if (typeof dateKey !== 'string' || !isValidDateKey(dateKey)) {
    throw new Error(`Invalid dateKey: ${dateKey}`);
  }
  const generation = payload.generation == null ? 0 : Number(payload.generation);
  if (!Number.isInteger(generation) || generation < 0) {
    throw new Error('generation must be a non-negative integer');
  }
  if (payload.buckets !== undefined && !Array.isArray(payload.buckets)) {
    throw new Error('buckets must be an array');
  }
  const rawBuckets = Array.isArray(payload.buckets) ? payload.buckets : [];
  if (rawBuckets.length > MAX_BUCKETS_PER_DAY) {
    throw new Error(`buckets exceeds maximum length (${MAX_BUCKETS_PER_DAY})`);
  }

  for (let i = 0; i < rawBuckets.length; i += 1) {
    const item = rawBuckets[i];
    let rawMin;
    let rawSteps;
    let rawDur;
    if (Array.isArray(item)) {
      if (item.length < 2 || item.length > 3) {
        throw new Error(`Invalid bucket tuple at index ${i}`);
      }
      [rawMin, rawSteps, rawDur] = item;
    } else if (item && typeof item === 'object') {
      rawMin = item.minute ?? item.minuteOfDay;
      rawSteps = item.steps ?? item.stepCount;
      rawDur = item.activeDurationMs ?? item.durationMs ?? 0;
    } else {
      throw new Error(`Invalid bucket entry at index ${i}`);
    }
    const min = Number(rawMin);
    const steps = Number(rawSteps);
    const dur = rawDur == null ? 0 : Number(rawDur);
    if (!Number.isInteger(min) || min < 0 || min >= MINUTES_PER_DAY) {
      throw new Error(`Invalid bucket minute at index ${i}`);
    }
    if (!Number.isFinite(steps) || steps < 0 || steps > MAX_MINUTE_STEPS) {
      throw new Error(`Invalid bucket steps at index ${i}`);
    }
    if (!Number.isFinite(dur) || dur < 0 || dur > MAX_MINUTE_DURATION_MS) {
      throw new Error(`Invalid bucket duration at index ${i}`);
    }
  }

  const buckets = sanitizeMinuteBuckets(rawBuckets);
  let hourly;
  if (buckets.length > 0) {
    const rolled = rollupMinutesToHourly(buckets);
    hourly = { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs };
  } else if (payload.hourly !== undefined) {
    if (!payload.hourly || typeof payload.hourly !== 'object' || Array.isArray(payload.hourly)) {
      throw new Error('hourly must be an object');
    }
    const hSteps = payload.hourly.steps ?? payload.hourly.hourlySteps;
    if (hSteps !== undefined && (!Array.isArray(hSteps) || hSteps.length !== HOURS_PER_DAY)) {
      throw new Error('hourly.steps must be a 24-element array');
    }
    const hDur = payload.hourly.activeDurationMs ?? payload.hourly.hourlyDurationMs;
    if (hDur !== undefined && (!Array.isArray(hDur) || hDur.length !== HOURS_PER_DAY)) {
      throw new Error('hourly.activeDurationMs must be a 24-element array');
    }
    hourly = sanitizeHourlyRollup(payload.hourly);
  } else {
    hourly = emptyHourlyRollup();
  }

  const coverage = payload.coverage === undefined ? null : normalizeCoverage(payload.coverage);

  return {
    dateKey,
    generation,
    buckets,
    hourly,
    coverage,
  };
}

/**
 * Checks the timeline truth invariant for a day:
 * on complete measured days, `sum(minutes) === sum(hours) === measuredSteps`.
 * Also exposes manual adjustment and uncovered-period diagnostics without inventing fake minute traces.
 *
 * @param {Pick<PrecisionDayRecord, 'buckets' | 'hourly' | 'coverage'> | null | undefined} precision
 * @param {MoveDayState | null | undefined} [moveDay]
 */
export function evaluatePrecisionCoverage(precision, moveDay = null) {
  const buckets = sanitizeMinuteBuckets(precision?.buckets);
  const rolled = rollupMinutesToHourly(buckets);
  const hourly =
    buckets.length > 0
      ? { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs }
      : sanitizeHourlyRollup(precision?.hourly);
  const hourlyStepsTotal = hourly.steps.reduce((acc, v) => acc + v, 0);
  const hourlyDurationMsTotal = hourly.activeDurationMs.reduce((acc, v) => acc + v, 0);

  const hasMinuteDetail = buckets.length > 0;
  const hasHourlyDetail = hourlyStepsTotal > 0;
  const measuredSteps = moveDay ? computeMeasuredSteps(moveDay) : Math.max(rolled.totalSteps, hourlyStepsTotal);
  const adjustment = moveDay?.adjustment || 0;
  const coverageKind = precision?.coverage?.kind || moveDay?.coverage?.kind || null;

  const detailStepsTotal = hasMinuteDetail ? rolled.totalSteps : hourlyStepsTotal;
  const uncoveredSteps = Math.max(0, measuredSteps - detailStepsTotal);
  const hasUncoveredGap = coverageKind === 'partial' || (measuredSteps > 0 && uncoveredSteps > 0);
  const invariantHolds =
    hasMinuteDetail &&
    rolled.totalSteps === hourlyStepsTotal &&
    (moveDay == null || rolled.totalSteps === measuredSteps);

  return {
    hasMinuteDetail,
    hasHourlyDetail,
    minuteStepsTotal: rolled.totalSteps,
    hourlyStepsTotal,
    totalActiveDurationMs: hasMinuteDetail ? rolled.totalDurationMs : hourlyDurationMsTotal,
    measuredSteps,
    adjustment,
    coverageKind,
    uncoveredSteps,
    hasUncoveredGap,
    invariantHolds,
  };
}

/**
 * @typedef {object} PrecisionBin
 * @property {number} binIndex
 * @property {number} startMinute
 * @property {number} endMinute
 * @property {string} label
 * @property {number} steps
 * @property {number} activeDurationMs
 * @property {number} cumSteps
 * @property {number} cumDurationMs
 * @property {number} value
 */

/**
 * Aggregates sparse 1-minute buckets into fixed-interval bins (`binSizeMin` in `{1, 5, 15, 60}`).
 * When `binSizeMin === 60` and `buckets` is empty, optionally reads directly from a 24-element `hourly` rollup
 * so hourly-only days still render at `1h` without fabricating 15m/1m detail.
 *
 * @param {unknown} buckets
 * @param {number} [binSizeMin]
 * @param {{ cumulative?: boolean, hourly?: HourlyRollup | null }} [options]
 * @returns {PrecisionBin[]}
 */
export function aggregateMinuteBins(buckets, binSizeMin = 60, { cumulative = false, hourly = null } = {}) {
  const size = Number(binSizeMin);
  if (!VALID_BIN_SIZES.includes(size)) {
    throw new Error(`Invalid binSizeMin: ${binSizeMin}. Expected one of ${VALID_BIN_SIZES.join(', ')}`);
  }

  const clean = sanitizeMinuteBuckets(buckets);
  const numBins = MINUTES_PER_DAY / size;
  /** @type {PrecisionBin[]} */
  const bins = new Array(numBins);

  for (let i = 0; i < numBins; i += 1) {
    const startMinute = i * size;
    const endMinute = startMinute + size;
    bins[i] = {
      binIndex: i,
      startMinute,
      endMinute,
      label: formatMinuteOfDay(startMinute),
      steps: 0,
      activeDurationMs: 0,
      cumSteps: 0,
      cumDurationMs: 0,
      value: 0,
    };
  }

  if (clean.length > 0) {
    for (const [minute, steps, durationMs] of clean) {
      const idx = Math.floor(minute / size);
      bins[idx].steps += steps;
      bins[idx].activeDurationMs += durationMs;
    }
  } else if (size === 60 && hourly) {
    const safeHourly = sanitizeHourlyRollup(hourly);
    for (let h = 0; h < HOURS_PER_DAY; h += 1) {
      bins[h].steps = safeHourly.steps[h];
      bins[h].activeDurationMs = safeHourly.activeDurationMs[h];
    }
  }

  let runningSteps = 0;
  let runningDur = 0;
  for (let i = 0; i < numBins; i += 1) {
    runningSteps += bins[i].steps;
    runningDur += bins[i].activeDurationMs;
    bins[i].cumSteps = runningSteps;
    bins[i].cumDurationMs = runningDur;
    bins[i].value = cumulative ? runningSteps : bins[i].steps;
  }

  return bins;
}

/**
 * @typedef {object} DetectedWalkingInterval
 * @property {number} startMinute Inclusive minute of day (`0..1439`).
 * @property {number} endMinute Inclusive last active minute of day (`0..1439`).
 * @property {number} steps Total measured steps in the interval.
 * @property {number} durationMs Total active duration in ms (or 0 if unavailable).
 * @property {number} avgCadenceSpm Average cadence in steps per minute.
 */

/**
 * Groups contiguous or near-contiguous active minutes into passive detected walking intervals.
 * These are read-only timeline intervals (never invented walk sessions or maps).
 *
 * @param {unknown} buckets
 * @param {{ minSteps?: number, maxGapMinutes?: number }} [options]
 * @returns {DetectedWalkingInterval[]}
 */
export function extractWalkingBouts(buckets, { minSteps = 30, maxGapMinutes = 2 } = {}) {
  const clean = sanitizeMinuteBuckets(buckets);
  if (clean.length === 0) return [];

  const minStepThreshold = Math.max(1, Math.floor(Number(minSteps) || 1));
  const maxGap = Math.max(0, Math.floor(Number(maxGapMinutes) || 0));

  /** @type {DetectedWalkingInterval[]} */
  const bouts = [];
  /** @type {{ startMinute: number, endMinute: number, steps: number, durationMs: number } | null} */
  let current = null;

  function flushCurrent() {
    if (!current) return;
    if (current.steps >= minStepThreshold) {
      const spanMinutes = current.endMinute - current.startMinute + 1;
      const effectiveMin = current.durationMs > 0 ? current.durationMs / 60_000 : spanMinutes;
      const avgCadenceSpm = effectiveMin > 0 ? Math.round((current.steps / effectiveMin) * 10) / 10 : 0;

      bouts.push({
        startMinute: current.startMinute,
        endMinute: current.endMinute,
        steps: current.steps,
        durationMs: current.durationMs,
        avgCadenceSpm,
      });
    }
    current = null;
  }

  for (const [minute, steps, durationMs] of clean) {
    if (!current) {
      current = {
        startMinute: minute,
        endMinute: minute,
        steps,
        durationMs,
      };
      continue;
    }

    const gapEmptyMinutes = minute - current.endMinute - 1;
    if (gapEmptyMinutes <= maxGap) {
      current.endMinute = minute;
      current.steps += steps;
      current.durationMs += durationMs;
    } else {
      flushCurrent();
      current = {
        startMinute: minute,
        endMinute: minute,
        steps,
        durationMs,
      };
    }
  }

  flushCurrent();
  return bouts;
}
