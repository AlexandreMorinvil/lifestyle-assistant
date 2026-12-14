// @ts-check
// The shapes the API sends. Stored rows carry more (per-field timestamps); these functions decide what leaves the
// server, so every endpoint and the sync response send the same fields.

/** @import { EntryRecord, MoveDayState, MoveSourceState, PrecisionDayRecord, SettingsRecord } from '../../public/shared/types.js' */

/**
 * @param {EntryRecord} entry A stored entry (extra fields such as `fieldTimestamps` are dropped).
 * @returns {EntryRecord}
 */
export function toEntryDto(entry) {
  return {
    dateKey: entry.dateKey,
    data: entry.data,
    rev: entry.rev,
    updatedAt: entry.updatedAt,
    deletedAt: entry.deletedAt,
  };
}

/**
 * @param {SettingsRecord} section A stored settings section (extra fields such as `fieldTimestamps` are dropped).
 * @returns {SettingsRecord}
 */
export function toSettingsDto(section) {
  return {
    section: section.section,
    value: section.value,
    rev: section.rev,
    updatedAt: section.updatedAt,
  };
}

/**
 * @param {MoveDayState} day
 * @returns {MoveDayState}
 */
export function toMoveDayDto(day) {
  return {
    dateKey: day.dateKey,
    generation: day.generation,
    sourceEpoch: day.sourceEpoch,
    lastSeq: day.lastSeq,
    priorMeasured: day.priorMeasured,
    currentMeasured: day.currentMeasured,
    adjustment: day.adjustment,
    hasExplicitValue: day.hasExplicitValue,
    editRev: day.editRev,
    coverage: day.coverage,
    clearedAt: day.clearedAt,
    rev: day.rev,
    updatedAt: day.updatedAt,
  };
}

/**
 * @param {MoveSourceState} source
 * @returns {MoveSourceState}
 */
export function toMoveSourceDto(source) {
  return {
    installationId: source.installationId,
    countingEpoch: source.countingEpoch,
    deviceLabel: source.deviceLabel,
    transferredAt: source.transferredAt,
    rev: source.rev,
    updatedAt: source.updatedAt,
  };
}

/**
 * @param {PrecisionDayRecord} precision
 * @returns {PrecisionDayRecord}
 */
export function toPrecisionDayDto(precision) {
  return {
    dateKey: precision.dateKey,
    generation: precision.generation,
    rev: precision.rev,
    buckets: precision.buckets,
    hourly: precision.hourly,
    coverage: precision.coverage,
    updatedAt: precision.updatedAt,
    deletedAt: precision.deletedAt,
  };
}
