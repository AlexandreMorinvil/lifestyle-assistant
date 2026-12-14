// @ts-check
// Pure Move daily counting reducer shared by both server and client.
// No DOM, SQLite, or Android imports — verified against tests/fixtures/move/.
import { isValidDateKey } from './dates.js';

/** @import { MoveDayCoverage, MoveDayState, MoveSourceState, ServerCapabilities } from './types.js' */

/** Server feature capabilities advertised in Phase C. */
/** @type {Readonly<ServerCapabilities>} */
export const SERVER_CAPABILITIES = Object.freeze({
  moveDays: true,
  moveTransfer: true,
  precision: true,
});

/**
 * @param {unknown} v
 * @returns {number | null}
 */
function nonNegInt(v) {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return null;
  return n;
}

/**
 * @param {unknown} v
 * @returns {number | null}
 */
function posInt(v) {
  const n = nonNegInt(v);
  return n != null && n > 0 ? n : null;
}

/**
 * @param {unknown} v
 * @returns {number | null}
 */
function normalizeStepsValue(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

/**
 * Normalizes optional coverage metadata so invalid values cannot enter storage.
 * @param {unknown} raw
 * @returns {MoveDayCoverage | null}
 */
export function normalizeCoverage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const kind = obj.kind === 'complete' || obj.kind === 'partial' || obj.kind === 'total_only' ? obj.kind : null;
  if (!kind) return null;
  /** @type {MoveDayCoverage} */
  const out = { kind };
  if (typeof obj.tz === 'string' && obj.tz.trim()) out.tz = obj.tz.trim().slice(0, 64);
  if (typeof obj.lastCapturedAt === 'string' && obj.lastCapturedAt.trim()) {
    out.lastCapturedAt = obj.lastCapturedAt.trim().slice(0, 64);
  }
  return out;
}

/**
 * Default empty MoveSourceState (no active counting phone configured yet).
 * @returns {MoveSourceState}
 */
export function emptyMoveSource() {
  return {
    installationId: null,
    countingEpoch: 0,
    deviceLabel: null,
    transferredAt: null,
    rev: 0,
    updatedAt: null,
  };
}

/**
 * Creates a fresh MoveDayState for `dateKey`, optionally carrying an existing legacy manual step count
 * as the initial manual adjustment.
 * @param {string} dateKey
 * @param {unknown} [initialSteps]
 * @returns {MoveDayState}
 */
export function emptyMoveDay(dateKey, initialSteps = null) {
  const steps = normalizeStepsValue(initialSteps);
  return {
    dateKey,
    generation: 0,
    sourceEpoch: 0,
    lastSeq: 0,
    priorMeasured: 0,
    currentMeasured: 0,
    adjustment: steps ?? 0,
    hasExplicitValue: steps != null,
    editRev: 0,
    coverage: null,
    clearedAt: null,
  };
}

/**
 * Total measured steps recorded across frozen prior epochs plus the current counting epoch.
 * @param {Pick<MoveDayState, 'priorMeasured' | 'currentMeasured'> | null | undefined} day
 * @returns {number}
 */
export function computeMeasuredSteps(day) {
  if (!day) return 0;
  return Math.max(0, (day.priorMeasured || 0) + (day.currentMeasured || 0));
}

/**
 * Computes the public scalar `entries[dateKey].steps` value from a MoveDayState.
 * Returns `null` when the day is absent/cleared with no observed steps and no explicit value.
 * @param {MoveDayState | null | undefined} day
 * @returns {number | null}
 */
export function computePublicSteps(day) {
  if (!day) return null;
  const measured = computeMeasuredSteps(day);
  if (!day.hasExplicitValue && measured === 0) return null;
  return Math.max(0, measured + (day.adjustment || 0));
}

/**
 * Compact conflict summary sent back to clients when a manual edit or clear conflicts.
 * @param {MoveDayState} day
 */
export function summarizeMoveDay(day) {
  return {
    dateKey: day.dateKey,
    generation: day.generation,
    sourceEpoch: day.sourceEpoch,
    measured: computeMeasuredSteps(day),
    adjustment: day.adjustment,
    editRev: day.editRev,
    hasExplicitValue: day.hasExplicitValue,
    clearedAt: day.clearedAt,
    publicSteps: computePublicSteps(day),
  };
}

/**
 * Applies a monotonic cumulative sensor snapshot (`move.snapshot`) to a MoveDayState.
 * Stale generations, stale epochs, and duplicate/older sequence numbers are ignored without error.
 * @param {MoveDayState | null | undefined} dayOrNull
 * @param {{
 *   dateKey: string,
 *   generation: number,
 *   sourceEpoch: number,
 *   seq: number,
 *   measuredSteps: number,
 *   coverage?: unknown,
 *   clientUpdatedAt?: string,
 * }} op
 * @param {{ activeSource?: MoveSourceState | null, existingSteps?: unknown }} [ctx]
 * @returns {{
 *   applied: boolean,
 *   changed: boolean,
 *   reason?: 'stale_epoch' | 'stale_generation' | 'stale_seq',
 *   day: MoveDayState,
 *   publicSteps: number | null,
 * }}
 */
export function applyMoveSnapshot(dayOrNull, op, { activeSource = null, existingSteps = null } = {}) {
  if (!op || typeof op !== 'object') throw new Error('Invalid move.snapshot payload');
  if (!isValidDateKey(op.dateKey)) throw new Error(`Invalid dateKey: ${op.dateKey}`);
  const generation = nonNegInt(op.generation);
  if (generation == null) throw new Error('move.snapshot requires a non-negative integer generation');
  const sourceEpoch = posInt(op.sourceEpoch);
  if (sourceEpoch == null) throw new Error('move.snapshot requires a positive integer sourceEpoch');
  const seq = posInt(op.seq);
  if (seq == null) throw new Error('move.snapshot requires a positive integer seq');
  const measuredSteps = nonNegInt(op.measuredSteps);
  if (measuredSteps == null) throw new Error('move.snapshot requires a non-negative integer measuredSteps');

  const base = dayOrNull ? { ...dayOrNull } : emptyMoveDay(op.dateKey, existingSteps);

  if (activeSource && activeSource.countingEpoch > 0 && sourceEpoch !== activeSource.countingEpoch) {
    return { applied: false, changed: false, reason: 'stale_epoch', day: base, publicSteps: computePublicSteps(base) };
  }
  if (generation < base.generation) {
    return {
      applied: false,
      changed: false,
      reason: 'stale_generation',
      day: base,
      publicSteps: computePublicSteps(base),
    };
  }
  if (base.sourceEpoch > 0 && sourceEpoch < base.sourceEpoch) {
    return { applied: false, changed: false, reason: 'stale_epoch', day: base, publicSteps: computePublicSteps(base) };
  }

  let nextPrior = base.priorMeasured;
  let nextCurrent = base.currentMeasured;
  let nextLastSeq = base.lastSeq;
  let nextAdjustment = base.adjustment;
  let nextGeneration = base.generation;
  let nextSourceEpoch = base.sourceEpoch;

  if (generation > base.generation) {
    nextGeneration = generation;
    nextPrior = 0;
    nextCurrent = measuredSteps;
    nextLastSeq = seq;
    nextAdjustment = 0;
    nextSourceEpoch = sourceEpoch;
  } else {
    if (nextSourceEpoch > 0 && sourceEpoch > nextSourceEpoch) {
      nextPrior += nextCurrent;
      nextCurrent = 0;
      nextLastSeq = 0;
    }
    if (sourceEpoch === nextSourceEpoch && seq <= nextLastSeq) {
      return {
        applied: false,
        changed: false,
        reason: 'stale_seq',
        day: base,
        publicSteps: computePublicSteps(base),
      };
    }
    nextSourceEpoch = sourceEpoch;
    nextLastSeq = seq;
    nextCurrent = Math.max(nextCurrent, measuredSteps);
  }

  const nextCoverage = op.coverage !== undefined ? normalizeCoverage(op.coverage) : base.coverage;

  /** @type {MoveDayState} */
  const nextDay = {
    ...base,
    generation: nextGeneration,
    sourceEpoch: nextSourceEpoch,
    lastSeq: nextLastSeq,
    priorMeasured: nextPrior,
    currentMeasured: nextCurrent,
    adjustment: nextAdjustment,
    hasExplicitValue: true,
    coverage: nextCoverage,
    clearedAt: null,
  };

  return {
    applied: true,
    changed: true,
    day: nextDay,
    publicSteps: computePublicSteps(nextDay),
  };
}

/**
 * Applies a manual step correction (`move.correct`) against a MoveDayState.
 * Sets `adjustment = desiredSteps - observedMeasured` (or `0` when `resetAdjustment: true`) so unseen
 * sensor steps arriving before or after the edit naturally add onto the desired total.
 * Competing manual edits (`baseEditRev` mismatch) or source/generation changes return a recoverable conflict.
 * @param {MoveDayState | null | undefined} dayOrNull
 * @param {{
 *   dateKey: string,
 *   desiredSteps?: number,
 *   observedMeasured?: number,
 *   resetAdjustment?: boolean,
 *   sourceEpoch: number,
 *   baseEditRev: number,
 *   generation: number,
 *   clientUpdatedAt?: string,
 * }} op
 * @param {{ existingSteps?: unknown }} [ctx]
 * @returns {{
 *   applied: boolean,
 *   changed: boolean,
 *   conflict: boolean,
 *   reason?: 'generation_conflict' | 'source_epoch_conflict' | 'edit_rev_conflict',
 *   serverState?: ReturnType<typeof summarizeMoveDay>,
 *   day: MoveDayState,
 *   publicSteps: number | null,
 * }}
 */
export function applyMoveCorrection(dayOrNull, op, { existingSteps = null } = {}) {
  if (!op || typeof op !== 'object') throw new Error('Invalid move.correct payload');
  if (!isValidDateKey(op.dateKey)) throw new Error(`Invalid dateKey: ${op.dateKey}`);
  const generation = nonNegInt(op.generation);
  if (generation == null) throw new Error('move.correct requires a non-negative integer generation');
  const sourceEpoch = nonNegInt(op.sourceEpoch);
  if (sourceEpoch == null) throw new Error('move.correct requires a non-negative integer sourceEpoch');
  const baseEditRev = nonNegInt(op.baseEditRev);
  if (baseEditRev == null) throw new Error('move.correct requires a non-negative integer baseEditRev');

  const resetAdjustment = op.resetAdjustment === true;
  /** @type {number | null} */
  let desiredSteps = null;
  /** @type {number | null} */
  let observedMeasured = null;
  if (!resetAdjustment) {
    desiredSteps = nonNegInt(op.desiredSteps);
    if (desiredSteps == null) throw new Error('move.correct requires a non-negative integer desiredSteps');
    observedMeasured = nonNegInt(op.observedMeasured);
    if (observedMeasured == null) throw new Error('move.correct requires a non-negative integer observedMeasured');
  }

  const base = dayOrNull ? { ...dayOrNull } : emptyMoveDay(op.dateKey, existingSteps);

  if (generation !== base.generation) {
    return {
      applied: false,
      changed: false,
      conflict: true,
      reason: 'generation_conflict',
      serverState: summarizeMoveDay(base),
      day: base,
      publicSteps: computePublicSteps(base),
    };
  }
  if (sourceEpoch !== base.sourceEpoch) {
    return {
      applied: false,
      changed: false,
      conflict: true,
      reason: 'source_epoch_conflict',
      serverState: summarizeMoveDay(base),
      day: base,
      publicSteps: computePublicSteps(base),
    };
  }
  if (baseEditRev !== base.editRev) {
    return {
      applied: false,
      changed: false,
      conflict: true,
      reason: 'edit_rev_conflict',
      serverState: summarizeMoveDay(base),
      day: base,
      publicSteps: computePublicSteps(base),
    };
  }

  const nextAdjustment = resetAdjustment
    ? 0
    : /** @type {number} */ (desiredSteps) - /** @type {number} */ (observedMeasured);

  /** @type {MoveDayState} */
  const nextDay = {
    ...base,
    adjustment: nextAdjustment,
    hasExplicitValue: true,
    editRev: base.editRev + 1,
    clearedAt: null,
  };

  return {
    applied: true,
    changed: true,
    conflict: false,
    day: nextDay,
    publicSteps: computePublicSteps(nextDay),
  };
}

/**
 * Applies a confirmed Move day clear (`move.clear`): wipes measured subtotals and adjustment, sets
 * `hasExplicitValue = false`, and increments `generation` and `editRev` so late sensor snapshots for
 * the old generation are permanently suppressed.
 * @param {MoveDayState | null | undefined} dayOrNull
 * @param {{
 *   dateKey: string,
 *   baseEditRev?: number,
 *   generation?: number,
 *   clientUpdatedAt?: string,
 * }} op
 * @param {{ existingSteps?: unknown, now?: string }} [ctx]
 * @returns {{
 *   applied: boolean,
 *   changed: boolean,
 *   conflict: boolean,
 *   reason?: 'generation_conflict' | 'edit_rev_conflict',
 *   serverState?: ReturnType<typeof summarizeMoveDay>,
 *   day: MoveDayState,
 *   publicSteps: null,
 * }}
 */
export function applyMoveClear(dayOrNull, op, { existingSteps = null, now = new Date().toISOString() } = {}) {
  if (!op || typeof op !== 'object') throw new Error('Invalid move.clear payload');
  if (!isValidDateKey(op.dateKey)) throw new Error(`Invalid dateKey: ${op.dateKey}`);

  const base = dayOrNull ? { ...dayOrNull } : emptyMoveDay(op.dateKey, existingSteps);

  if (op.generation != null) {
    const generation = nonNegInt(op.generation);
    if (generation == null) throw new Error('move.clear generation must be a non-negative integer');
    if (generation !== base.generation) {
      return {
        applied: false,
        changed: false,
        conflict: true,
        reason: 'generation_conflict',
        serverState: summarizeMoveDay(base),
        day: base,
        publicSteps: null,
      };
    }
  }
  if (op.baseEditRev != null) {
    const baseEditRev = nonNegInt(op.baseEditRev);
    if (baseEditRev == null) throw new Error('move.clear baseEditRev must be a non-negative integer');
    if (baseEditRev !== base.editRev) {
      return {
        applied: false,
        changed: false,
        conflict: true,
        reason: 'edit_rev_conflict',
        serverState: summarizeMoveDay(base),
        day: base,
        publicSteps: null,
      };
    }
  }

  /** @type {MoveDayState} */
  const nextDay = {
    ...base,
    generation: base.generation + 1,
    lastSeq: 0,
    priorMeasured: 0,
    currentMeasured: 0,
    adjustment: 0,
    hasExplicitValue: false,
    editRev: base.editRev + 1,
    coverage: null,
    clearedAt: op.clientUpdatedAt || now,
  };

  return {
    applied: true,
    changed: true,
    conflict: false,
    day: nextDay,
    publicSteps: null,
  };
}

/**
 * Transfers active automatic counting to `op.installationId`, advancing `countingEpoch` and freezing
 * `currentMeasured` into `priorMeasured` on all active days owned by the previous epoch.
 * @param {MoveSourceState | null | undefined} sourceOrNull
 * @param {MoveDayState[]} activeDays Days currently tracked under the previous epoch.
 * @param {{
 *   installationId: string,
 *   deviceLabel?: string | null,
 *   expectedEpoch: number,
 *   clientUpdatedAt?: string,
 * }} op
 * @param {{ now?: string }} [ctx]
 * @returns {{
 *   applied: boolean,
 *   changed: boolean,
 *   conflict: boolean,
 *   reason?: 'epoch_mismatch',
 *   currentEpoch?: number,
 *   source: MoveSourceState,
 *   updatedDays: MoveDayState[],
 * }}
 */
export function applyMoveTransfer(sourceOrNull, activeDays, op, { now = new Date().toISOString() } = {}) {
  if (!op || typeof op !== 'object') throw new Error('Invalid move.transfer payload');
  if (typeof op.installationId !== 'string' || !op.installationId.trim()) {
    throw new Error('move.transfer requires a non-empty installationId');
  }
  const expectedEpoch = nonNegInt(op.expectedEpoch);
  if (expectedEpoch == null) throw new Error('move.transfer requires a non-negative integer expectedEpoch');

  const current = sourceOrNull ? { ...sourceOrNull } : emptyMoveSource();
  if (expectedEpoch !== current.countingEpoch) {
    return {
      applied: false,
      changed: false,
      conflict: true,
      reason: 'epoch_mismatch',
      currentEpoch: current.countingEpoch,
      source: current,
      updatedDays: [],
    };
  }

  const nextEpoch = current.countingEpoch + 1;
  const installationId = op.installationId.trim().slice(0, 128);
  const deviceLabel =
    typeof op.deviceLabel === 'string' && op.deviceLabel.trim() ? op.deviceLabel.trim().slice(0, 128) : null;
  const transferredAt = op.clientUpdatedAt || now;

  /** @type {MoveSourceState} */
  const nextSource = {
    ...current,
    installationId,
    countingEpoch: nextEpoch,
    deviceLabel,
    transferredAt,
  };

  /** @type {MoveDayState[]} */
  const updatedDays = [];
  for (const day of activeDays || []) {
    if (day.sourceEpoch === current.countingEpoch && !day.clearedAt) {
      updatedDays.push({
        ...day,
        priorMeasured: day.priorMeasured + day.currentMeasured,
        currentMeasured: 0,
        lastSeq: 0,
        sourceEpoch: nextEpoch,
        editRev: day.editRev + 1,
      });
    }
  }

  return {
    applied: true,
    changed: true,
    conflict: false,
    source: nextSource,
    updatedDays,
  };
}

/**
 * Legacy adapter: reconciles an accepted explicit step write or clear from legacy `entry.patch`,
 * REST `PATCH/DELETE /api/v1/entries/:dateKey`, or `POST /api/v1/import` against an existing
 * tracked `move_days` row. Does not create `move_days` rows for untracked legacy dates.
 * @param {MoveDayState | null | undefined} existingDay
 * @param {unknown} stepsOrNull Finite non-negative number to set, or `null`/`undefined`/`''` to clear.
 * @param {{ now?: string, bumpGeneration?: boolean }} [options] `bumpGeneration` is true on replace imports.
 * @returns {{ changed: boolean, day: MoveDayState | null, publicSteps: number | null }}
 */
export function applyLegacyStepWrite(
  existingDay,
  stepsOrNull,
  { now = new Date().toISOString(), bumpGeneration = false } = {},
) {
  if (!existingDay) {
    const normalized = normalizeStepsValue(stepsOrNull);
    return { changed: false, day: null, publicSteps: normalized };
  }

  const normalized = normalizeStepsValue(stepsOrNull);
  if (normalized == null) {
    const cleared = applyMoveClear(existingDay, { dateKey: existingDay.dateKey, clientUpdatedAt: now }, { now });
    return { changed: true, day: cleared.day, publicSteps: null };
  }

  if (bumpGeneration) {
    /** @type {MoveDayState} */
    const replaced = {
      ...existingDay,
      generation: existingDay.generation + 1,
      lastSeq: 0,
      priorMeasured: 0,
      currentMeasured: 0,
      adjustment: normalized,
      hasExplicitValue: true,
      editRev: existingDay.editRev + 1,
      coverage: null,
      clearedAt: null,
    };
    return { changed: true, day: replaced, publicSteps: computePublicSteps(replaced) };
  }

  const measured = computeMeasuredSteps(existingDay);
  /** @type {MoveDayState} */
  const updated = {
    ...existingDay,
    adjustment: normalized - measured,
    hasExplicitValue: true,
    editRev: existingDay.editRev + 1,
    clearedAt: null,
  };
  return { changed: true, day: updated, publicSteps: computePublicSteps(updated) };
}
