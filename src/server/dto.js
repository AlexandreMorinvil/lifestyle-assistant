// @ts-check
// The shapes the API sends. Stored rows carry more (per-field timestamps); these functions decide what leaves the
// server, so every endpoint and the sync response send the same fields.

/** @import { EntryRecord, SettingsRecord } from '../../public/shared/types.js' */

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
