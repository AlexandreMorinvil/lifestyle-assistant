// @ts-check
import { isValidDateKey } from '../../../public/shared/dates.js';
import { categoryFieldsIn } from '../../../public/shared/categories.js';
import {
  applyLegacyStepWrite,
  applyMoveClear as reduceMoveClear,
  applyMoveCorrection as reduceMoveCorrection,
  applyMoveSnapshot as reduceMoveSnapshot,
  applyMoveTransfer as reduceMoveTransfer,
  emptyMoveSource,
  normalizeCoverage,
} from '../../../public/shared/move-reconcile.js';
import {
  emptyHourlyRollup,
  mergeHourlyRollups,
  mergeMinuteBuckets,
  rollupMinutesToHourly,
  sanitizeHourlyRollup,
  sanitizeMinuteBuckets,
  validatePrecisionPayload,
} from '../../../public/shared/pedometer-precision.js';
import { ValidationError } from '../errors.js';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { EntryRecord, ExportDocument, MoveDayState, MoveSourceState, PrecisionDayRecord, SettingsRecord } from '../../../public/shared/types.js' */

/**
 * An entry as stored, with the time each field last changed (for field-level last-write-wins).
 * @typedef {EntryRecord & { fieldTimestamps: Record<string, string> }} StoredEntry
 */

/**
 * A settings section as stored. For a section whose value is not an object, the time of the last change is kept
 * under `fieldTimestamps._value`.
 * @typedef {SettingsRecord & { fieldTimestamps: Record<string, string> }} StoredSettingsSection
 */

/** @typedef {{ force?: boolean, rev?: number | null }} WriteOptions `force` ignores timestamps; `rev` reuses a revision. */

/** @typedef {ReturnType<typeof createRepository>} Repository */

const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Any parseable date string as a canonical ISO 8601 UTC timestamp; `fallback` (now) otherwise.
 * @param {unknown} ts
 * @param {string} [fallback]
 * @returns {string}
 */
export function normalizeTimestamp(ts, fallback = new Date().toISOString()) {
  if (typeof ts !== 'string' || !ts.trim()) return fallback;
  const parsed = Date.parse(ts);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed).toISOString();
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @param {any} raw
 * @param {any} fallback
 * @returns {any}
 */
function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * @param {Record<string, any>} row
 * @returns {StoredEntry}
 */
function deserializeEntryRow(row) {
  return {
    dateKey: row.date_key,
    data: parseJson(row.data_json, {}),
    fieldTimestamps: parseJson(row.field_ts_json, {}),
    rev: row.rev,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

/**
 * @param {Record<string, any>} row
 * @returns {StoredSettingsSection}
 */
function deserializeSettingsRow(row) {
  return {
    section: row.section,
    value: parseJson(row.value_json, {}),
    fieldTimestamps: parseJson(row.field_ts_json, {}),
    rev: row.rev,
    updatedAt: row.updated_at,
  };
}

/**
 * @param {Record<string, any>} row
 * @returns {MoveDayState}
 */
function deserializeMoveDayRow(row) {
  return {
    dateKey: row.date_key,
    generation: Number(row.generation),
    sourceEpoch: Number(row.source_epoch),
    lastSeq: Number(row.last_seq),
    priorMeasured: Number(row.prior_measured),
    currentMeasured: Number(row.current_measured),
    adjustment: Number(row.adjustment),
    hasExplicitValue: Boolean(row.has_explicit_value),
    editRev: Number(row.edit_rev),
    coverage: row.coverage_json ? normalizeCoverage(parseJson(row.coverage_json, null)) : null,
    clearedAt: row.cleared_at ?? null,
    rev: Number(row.rev),
    updatedAt: row.updated_at,
  };
}

/**
 * @param {Record<string, any>} row
 * @returns {MoveSourceState}
 */
function deserializeMoveSourceRow(row) {
  return {
    installationId: row.installation_id ?? null,
    countingEpoch: Number(row.counting_epoch),
    deviceLabel: row.device_label ?? null,
    transferredAt: row.transferred_at ?? null,
    rev: Number(row.rev),
    updatedAt: row.updated_at ?? null,
  };
}

/**
 * @param {Record<string, any>} row
 * @returns {PrecisionDayRecord}
 */
function deserializePrecisionRow(row) {
  const buckets = sanitizeMinuteBuckets(parseJson(row.buckets_json, []));
  const hourly = sanitizeHourlyRollup(parseJson(row.hourly_json, emptyHourlyRollup()));
  return {
    dateKey: row.date_key,
    generation: Number(row.generation),
    rev: Number(row.rev),
    buckets,
    hourly,
    coverage: row.coverage_json ? normalizeCoverage(parseJson(row.coverage_json, null)) : null,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

/**
 * Runs a pure reducer and converts validation `Error`s into `ValidationError`.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
function runMoveReducer(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(err instanceof Error ? err.message : 'Invalid move mutation');
  }
}

/**
 * Data access for entries, settings, the revision counter and applied sync mutations. Every write bumps the
 * server revision, so clients can pull only what changed.
 * @param {DatabaseSync} db
 */
export function createRepository(db) {
  let txDepth = 0;

  const stmts = {
    getMeta: db.prepare('SELECT value FROM sync_meta WHERE key = ?'),
    setMeta: db.prepare(
      'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ),
    countEntries: db.prepare('SELECT COUNT(*) AS count FROM entries'),
    getEntry: db.prepare('SELECT * FROM entries WHERE date_key = ?'),
    upsertEntry: db.prepare(`
      INSERT INTO entries (date_key, data_json, field_ts_json, rev, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_key) DO UPDATE SET
        data_json = excluded.data_json,
        field_ts_json = excluded.field_ts_json,
        rev = excluded.rev,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    listEntriesAll: db.prepare('SELECT * FROM entries ORDER BY date_key ASC'),
    listEntriesActive: db.prepare('SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY date_key ASC'),
    listEntriesSince: db.prepare('SELECT * FROM entries WHERE rev > ? ORDER BY rev ASC, date_key ASC'),
    getSettingsSection: db.prepare('SELECT * FROM settings WHERE section = ?'),
    upsertSettings: db.prepare(`
      INSERT INTO settings (section, value_json, field_ts_json, rev, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(section) DO UPDATE SET
        value_json = excluded.value_json,
        field_ts_json = excluded.field_ts_json,
        rev = excluded.rev,
        updated_at = excluded.updated_at
    `),
    listSettingsAll: db.prepare('SELECT * FROM settings ORDER BY section ASC'),
    listSettingsSince: db.prepare('SELECT * FROM settings WHERE rev > ? ORDER BY rev ASC, section ASC'),
    deleteAllEntries: db.prepare('DELETE FROM entries'),
    deleteAllSettings: db.prepare('DELETE FROM settings'),
    getMutation: db.prepare('SELECT mutation_id FROM applied_mutations WHERE mutation_id = ?'),
    insertMutation: db.prepare(
      'INSERT OR IGNORE INTO applied_mutations (mutation_id, client_id, applied_at) VALUES (?, ?, ?)',
    ),
    pruneMutations: db.prepare('DELETE FROM applied_mutations WHERE applied_at < ?'),
    getMoveSource: db.prepare('SELECT * FROM move_sources WHERE id = 1'),
    upsertMoveSource: db.prepare(`
      INSERT INTO move_sources (id, installation_id, counting_epoch, device_label, transferred_at, rev, updated_at)
      VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        installation_id = excluded.installation_id,
        counting_epoch = excluded.counting_epoch,
        device_label = excluded.device_label,
        transferred_at = excluded.transferred_at,
        rev = excluded.rev,
        updated_at = excluded.updated_at
    `),
    getMoveDay: db.prepare('SELECT * FROM move_days WHERE date_key = ?'),
    upsertMoveDay: db.prepare(`
      INSERT INTO move_days (
        date_key, generation, source_epoch, last_seq, prior_measured, current_measured,
        adjustment, has_explicit_value, edit_rev, coverage_json, cleared_at, rev, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_key) DO UPDATE SET
        generation = excluded.generation,
        source_epoch = excluded.source_epoch,
        last_seq = excluded.last_seq,
        prior_measured = excluded.prior_measured,
        current_measured = excluded.current_measured,
        adjustment = excluded.adjustment,
        has_explicit_value = excluded.has_explicit_value,
        edit_rev = excluded.edit_rev,
        coverage_json = excluded.coverage_json,
        cleared_at = excluded.cleared_at,
        rev = excluded.rev,
        updated_at = excluded.updated_at
    `),
    listMoveDaysAll: db.prepare('SELECT * FROM move_days ORDER BY date_key ASC'),
    listMoveDaysSince: db.prepare('SELECT * FROM move_days WHERE rev > ? ORDER BY rev ASC, date_key ASC'),
    listMoveDaysByEpoch: db.prepare(
      'SELECT * FROM move_days WHERE source_epoch = ? AND cleared_at IS NULL ORDER BY date_key ASC',
    ),
    getPrecision: db.prepare('SELECT * FROM minute_buckets WHERE date_key = ?'),
    upsertPrecision: db.prepare(`
      INSERT INTO minute_buckets (
        date_key, generation, rev, buckets_json, hourly_json, coverage_json, updated_at, deleted_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_key) DO UPDATE SET
        generation = excluded.generation,
        rev = excluded.rev,
        buckets_json = excluded.buckets_json,
        hourly_json = excluded.hourly_json,
        coverage_json = excluded.coverage_json,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    listPrecisionAll: db.prepare('SELECT * FROM minute_buckets ORDER BY date_key ASC'),
    listChangedPrecisionDatesSince: db.prepare(
      'SELECT date_key FROM minute_buckets WHERE rev > ? ORDER BY rev ASC, date_key ASC',
    ),
  };

  /**
   * Runs `fn` in a transaction (a savepoint when nested) and rolls back if it throws.
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  function transaction(fn) {
    const outer = txDepth === 0;
    const sp = `sp_${txDepth}`;
    txDepth += 1;
    try {
      db.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
      const result = fn();
      db.exec(outer ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      try {
        db.exec(outer ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`);
        if (!outer) db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Ignore rollback secondary errors
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  }

  /** @returns {number} */
  function getCurrentRev() {
    const row = stmts.getMeta.get('current_rev');
    return row ? Number(row.value) : 0;
  }

  /** @returns {number} The new revision. */
  function bumpRev() {
    const next = getCurrentRev() + 1;
    stmts.setMeta.run('current_rev', String(next));
    return next;
  }

  /** @returns {number} Rows in the entries table, deleted ones included. */
  function getEntryCount() {
    return Number(stmts.countEntries.get()?.count ?? 0);
  }

  /**
   * @param {string} dateKey
   * @returns {StoredEntry | null}
   */
  function getEntry(dateKey) {
    const row = stmts.getEntry.get(dateKey);
    return row ? deserializeEntryRow(row) : null;
  }

  /**
   * @param {string} section
   * @returns {StoredSettingsSection | null}
   */
  function getSettingsSection(section) {
    const row = stmts.getSettingsSection.get(section);
    return row ? deserializeSettingsRow(row) : null;
  }

  /**
   * Entries by date; with `sinceRev`, only those changed after that revision (deleted ones included), by revision.
   * @param {{ sinceRev?: number | null, from?: string | null, to?: string | null, includeDeleted?: boolean }} [query]
   * @returns {StoredEntry[]}
   */
  function listEntries({ sinceRev = null, from = null, to = null, includeDeleted = false } = {}) {
    let rows;
    if (sinceRev != null) {
      rows = stmts.listEntriesSince.all(Number(sinceRev));
    } else if (includeDeleted) {
      rows = stmts.listEntriesAll.all();
    } else {
      rows = stmts.listEntriesActive.all();
    }
    let out = rows.map(deserializeEntryRow);
    if (from) out = out.filter((r) => r.dateKey >= from);
    if (to) out = out.filter((r) => r.dateKey <= to);
    return out;
  }

  /**
   * @param {{ sinceRev?: number | null }} [query]
   * @returns {StoredSettingsSection[]}
   */
  function listSettings({ sinceRev = null } = {}) {
    const rows = sinceRev != null ? stmts.listSettingsSince.all(Number(sinceRev)) : stmts.listSettingsAll.all();
    return rows.map(deserializeSettingsRow);
  }

  /**
   * Every settings section, by name.
   * @returns {Record<string, unknown>}
   */
  function getFullSettingsObject() {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const row of listSettings()) {
      out[row.section] = row.value;
    }
    return out;
  }

  /**
   * All live data as one export document.
   * @returns {ExportDocument}
   */
  function getFullDocument() {
    /** @type {ExportDocument['entries']} */
    const entries = {};
    /** @type {string | null} */
    let latest = null;
    for (const row of listEntries({ includeDeleted: false })) {
      if (Object.keys(row.data).length > 0) {
        entries[row.dateKey] = row.data;
      }
      if (!latest || row.updatedAt > latest) latest = row.updatedAt;
    }
    /** @type {ExportDocument['settings']} */
    const settings = {};
    for (const row of listSettings()) {
      settings[row.section] = row.value;
      if (!latest || row.updatedAt > latest) latest = row.updatedAt;
    }
    return {
      version: 1,
      rev: getCurrentRev(),
      updatedAt: latest || new Date().toISOString(),
      settings,
      entries,
    };
  }

  /**
   * Field-level Last-Write-Wins merge for a single date entry.
   * Setting a field to `null` removes that field (if timestamp wins).
   * @param {string} dateKey
   * @param {Record<string, unknown>} fields
   * @param {unknown} [clientUpdatedAt] When the client made the change; now when missing or invalid.
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function patchEntryFields(dateKey, fields, clientUpdatedAt, { force = false, rev = null } = {}) {
    if (!isValidDateKey(dateKey)) throw new ValidationError(`Invalid date key: ${dateKey}`);
    if (!isPlainObject(fields)) throw new ValidationError('Entry patch fields must be a plain object');

    return transaction(() => {
      const ts = normalizeTimestamp(clientUpdatedAt);
      const existing = getEntry(dateKey);
      const data = existing ? { ...existing.data } : {};
      const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
      let changed = false;
      let stepsAccepted = false;
      let stepsValueChanged = false;
      /** @type {unknown} */
      let acceptedStepsVal = null;

      for (const [k, v] of Object.entries(fields)) {
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        const prevTs = fieldTs[k];
        if (!force && prevTs && ts < prevTs) continue;

        if (v === null || v === undefined || v === '') {
          if (k === 'steps') {
            stepsAccepted = true;
            acceptedStepsVal = null;
          }
          if (k in data) {
            delete data[k];
            changed = true;
            if (k === 'steps') stepsValueChanged = true;
          }
          if (fieldTs[k] !== ts) {
            fieldTs[k] = ts;
            changed = true;
          }
        } else {
          if (k === 'steps') {
            stepsAccepted = true;
            acceptedStepsVal = v;
          }
          const same = JSON.stringify(data[k]) === JSON.stringify(v);
          if (!same) {
            data[k] = v;
            changed = true;
            if (k === 'steps') stepsValueChanged = true;
          }
          if (fieldTs[k] !== ts) {
            fieldTs[k] = ts;
            if (!existing) changed = true;
          }
        }
      }

      const existingMoveDay = stepsAccepted ? getMoveDay(dateKey) : null;
      const shouldReconcileMoveDay = Boolean(
        existingMoveDay &&
        (stepsValueChanged ||
          (acceptedStepsVal == null && (!existingMoveDay.clearedAt || existingMoveDay.hasExplicitValue)) ||
          (acceptedStepsVal != null && existingMoveDay.clearedAt != null)),
      );

      const hasData = Object.keys(data).length > 0;
      const nextDeletedAt = hasData ? null : ts;

      if (!existing && !hasData && !shouldReconcileMoveDay) {
        return { changed: false, entry: null };
      }

      if (!changed && !shouldReconcileMoveDay && existing && existing.deletedAt === nextDeletedAt) {
        return { changed: false, entry: existing };
      }

      const nextRev = rev ?? bumpRev();
      const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;

      if (shouldReconcileMoveDay && existingMoveDay) {
        const reconciled = applyLegacyStepWrite(existingMoveDay, acceptedStepsVal, { now: ts });
        if (reconciled.day) {
          saveMoveDayRow(reconciled.day, nextRev, ts);
          if (reconciled.day.clearedAt) {
            tombstonePrecisionDay(dateKey, reconciled.day.generation, nextRev, ts);
          }
        }
      }

      if (!existing && !hasData) {
        return { changed: true, entry: null };
      }

      stmts.upsertEntry.run(dateKey, JSON.stringify(data), JSON.stringify(fieldTs), nextRev, updatedAt, nextDeletedAt);

      return {
        changed: true,
        entry: {
          dateKey,
          data,
          fieldTimestamps: fieldTs,
          rev: nextRev,
          updatedAt,
          deletedAt: nextDeletedAt,
        },
      };
    });
  }

  /**
   * Clears the given entry fields for a date while preserving all other fields. Marks the row soft-deleted if no
   * fields remain.
   * @param {string} dateKey
   * @param {readonly string[]} fields
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function deleteEntryFields(dateKey, fields, clientUpdatedAt, { force = false, rev = null } = {}) {
    if (!Array.isArray(fields) || fields.length === 0) {
      throw new ValidationError('Fields to delete must be a non-empty list');
    }
    /** @type {Record<string, null>} */
    const clearPatch = {};
    for (const f of fields) {
      if (typeof f !== 'string' || !f.trim() || FORBIDDEN_FIELD_KEYS.has(f)) {
        throw new ValidationError(`Invalid field name: ${f}`);
      }
      clearPatch[f] = null;
    }
    return patchEntryFields(dateKey, clearPatch, clientUpdatedAt, { force, rev });
  }

  /**
   * Clears all managed fields (active and legacy) of one category for a date while preserving other categories and
   * archived fields. Marks the row soft-deleted if no fields remain.
   * @param {string} dateKey
   * @param {string} [categoryId]
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function deleteEntryCategory(dateKey, categoryId = 'sleep', clientUpdatedAt, { force = false, rev = null } = {}) {
    const existing = getEntry(dateKey);
    const fields = categoryFieldsIn(categoryId, existing?.data);
    if (!fields) throw new ValidationError(`Unknown category: ${categoryId}`);
    if (!fields.length) return { changed: false, entry: existing };
    return deleteEntryFields(dateKey, fields, clientUpdatedAt, { force, rev });
  }

  /**
   * Backwards-compatible alias for `deleteEntryCategory(dateKey, 'sleep', …)`.
   * @param {string} dateKey
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function deleteEntrySleepFields(dateKey, clientUpdatedAt, options = {}) {
    return deleteEntryCategory(dateKey, 'sleep', clientUpdatedAt, options);
  }

  /**
   * Section/property-level Last-Write-Wins merge for settings (`profile`, `objectives`, etc.).
   * @param {Record<string, unknown>} sectionsPatch
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, sections: StoredSettingsSection[], rev: number }}
   */
  function patchSettings(sectionsPatch, clientUpdatedAt, { force = false, rev = null } = {}) {
    if (!isPlainObject(sectionsPatch)) throw new ValidationError('Settings patch must be a plain object');

    return transaction(() => {
      const ts = normalizeTimestamp(clientUpdatedAt);
      /** @type {StoredSettingsSection[]} */
      const updatedSections = [];
      let sharedRev = rev;

      for (const [section, incoming] of Object.entries(sectionsPatch)) {
        if (!section || section === '__proto__' || section === 'constructor' || section === 'prototype') continue;
        const existing = getSettingsSection(section);

        if (isPlainObject(incoming)) {
          const value = existing && isPlainObject(existing.value) ? { ...existing.value } : {};
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          let changed = false;

          for (const [k, v] of Object.entries(incoming)) {
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            const prevTs = fieldTs[k];
            if (!force && prevTs && ts < prevTs) continue;

            if (v === null || v === undefined) {
              if (k in value) {
                delete value[k];
                changed = true;
              }
              if (fieldTs[k] !== ts) {
                fieldTs[k] = ts;
                changed = true;
              }
            } else {
              const same = JSON.stringify(value[k]) === JSON.stringify(v);
              if (!same) {
                value[k] = v;
                changed = true;
              }
              if (fieldTs[k] !== ts) {
                fieldTs[k] = ts;
                if (!existing) changed = true;
              }
            }
          }

          if (!changed && existing) continue;
          if (sharedRev == null) sharedRev = bumpRev();
          const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
          stmts.upsertSettings.run(section, JSON.stringify(value), JSON.stringify(fieldTs), sharedRev, updatedAt);
          updatedSections.push({ section, value, fieldTimestamps: fieldTs, rev: sharedRev, updatedAt });
        } else {
          // Non-object section (e.g., archived `habits` array)
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          const prevTs = fieldTs._value;
          if (!force && prevTs && ts < prevTs) continue;
          const same = existing && JSON.stringify(existing.value) === JSON.stringify(incoming);
          if (same) continue;
          if (sharedRev == null) sharedRev = bumpRev();
          fieldTs._value = ts;
          const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
          stmts.upsertSettings.run(section, JSON.stringify(incoming), JSON.stringify(fieldTs), sharedRev, updatedAt);
          updatedSections.push({ section, value: incoming, fieldTimestamps: fieldTs, rev: sharedRev, updatedAt });
        }
      }

      return { changed: updatedSections.length > 0, sections: updatedSections, rev: sharedRev ?? getCurrentRev() };
    });
  }

  /**
   * Imports a full legacy/export JSON document into SQLite.
   * - `mode: 'merge'` merges entries/settings with LWW (non-destructive).
   * - `mode: 'replace'` overwrites existing entries & settings cleanly (marks removed entries soft-deleted so syncing clients learn about removals).
   * @param {any} doc Parsed document (see ExportDocument); validated here.
   * @param {{ mode?: 'merge' | 'replace', importSettings?: boolean, updatedAt?: string }} [options]
   * @returns {{ rev: number, updatedAt: string, importedEntries: number }}
   */
  function importDocument(doc, { mode = 'merge', importSettings = true, updatedAt = new Date().toISOString() } = {}) {
    if (!isPlainObject(doc) || !isPlainObject(doc.entries)) {
      throw new ValidationError('Invalid document: entries object is required');
    }
    const keys = Object.keys(doc.entries);
    if (!keys.every(isValidDateKey)) {
      throw new ValidationError('Invalid document: all entry keys must be YYYY-MM-DD');
    }

    return transaction(() => {
      const ts = normalizeTimestamp(updatedAt);
      const nextRev = bumpRev();

      if (mode === 'replace') {
        const incomingKeys = new Set(keys);
        for (const existing of listEntries({ includeDeleted: false })) {
          if (!incomingKeys.has(existing.dateKey)) {
            const clearedTs = { ...existing.fieldTimestamps };
            for (const k of Object.keys(existing.data)) clearedTs[k] = ts;
            stmts.upsertEntry.run(existing.dateKey, '{}', JSON.stringify(clearedTs), nextRev, ts, ts);
          }
        }
      }

      for (const [dateKey, entryData] of Object.entries(doc.entries)) {
        if (!isPlainObject(entryData)) continue;
        if (mode === 'replace') {
          const existing = getEntry(dateKey);
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          /** @type {Record<string, unknown>} */
          const cleanData = {};
          for (const [k, v] of Object.entries(entryData)) {
            if (v !== null && v !== undefined && v !== '') {
              cleanData[k] = v;
              fieldTs[k] = ts;
            }
          }
          if (existing) {
            for (const k of Object.keys(existing.data)) {
              if (!(k in cleanData)) fieldTs[k] = ts;
            }
          }
          const deletedAt = Object.keys(cleanData).length === 0 ? ts : null;
          stmts.upsertEntry.run(dateKey, JSON.stringify(cleanData), JSON.stringify(fieldTs), nextRev, ts, deletedAt);
        } else {
          patchEntryFields(dateKey, entryData, ts, { force: false, rev: nextRev });
        }
      }

      if (mode === 'replace') {
        const reconciledGenerations = new Map();
        for (const existingDay of listMoveDays()) {
          const incoming = doc.entries[existingDay.dateKey];
          const rawSteps = isPlainObject(incoming) ? incoming.steps : null;
          const nextSteps =
            rawSteps != null && rawSteps !== '' && Number.isFinite(Number(rawSteps)) && Number(rawSteps) >= 0
              ? Number(rawSteps)
              : null;
          const reconciled = applyLegacyStepWrite(existingDay, nextSteps, { now: ts, bumpGeneration: true });
          if (reconciled.day) {
            saveMoveDayRow(reconciled.day, nextRev, ts);
            reconciledGenerations.set(existingDay.dateKey, reconciled.day.generation);
          }
        }
        // Invalidate existing minute precision rows on replace-mode legacy import (legacy JSON has no minute traces).
        for (const row of stmts.listPrecisionAll.all()) {
          const p = deserializePrecisionRow(row);
          if (p.deletedAt) continue;
          const nextGen = Math.max(p.generation + 1, reconciledGenerations.get(p.dateKey) ?? 1);
          tombstonePrecisionDay(p.dateKey, nextGen, nextRev, ts);
        }
      }

      if (importSettings && isPlainObject(doc.settings)) {
        if (mode === 'replace') {
          const incomingSections = new Set(Object.keys(doc.settings));
          for (const existing of listSettings()) {
            if (!incomingSections.has(existing.section)) {
              const clearedTs = { ...existing.fieldTimestamps };
              if (isPlainObject(existing.value)) {
                for (const k of Object.keys(existing.value)) clearedTs[k] = ts;
              }
              stmts.upsertSettings.run(existing.section, '{}', JSON.stringify(clearedTs), nextRev, ts);
            }
          }
          for (const [section, value] of Object.entries(doc.settings)) {
            const existing = getSettingsSection(section);
            const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
            if (isPlainObject(value)) {
              for (const k of Object.keys(value)) fieldTs[k] = ts;
              if (existing && isPlainObject(existing.value)) {
                for (const k of Object.keys(existing.value)) {
                  if (!(k in value)) fieldTs[k] = ts;
                }
              }
            } else {
              fieldTs._value = ts;
            }
            stmts.upsertSettings.run(section, JSON.stringify(value), JSON.stringify(fieldTs), nextRev, ts);
          }
        } else {
          patchSettings(doc.settings, ts, { force: false, rev: nextRev });
        }
      }

      return { rev: nextRev, updatedAt: ts, importedEntries: keys.length };
    });
  }

  /** @returns {MoveSourceState} */
  function getMoveSource() {
    const row = stmts.getMoveSource.get();
    return row ? deserializeMoveSourceRow(row) : emptyMoveSource();
  }

  /**
   * @param {string} dateKey
   * @returns {MoveDayState | null}
   */
  function getMoveDay(dateKey) {
    const row = stmts.getMoveDay.get(dateKey);
    return row ? deserializeMoveDayRow(row) : null;
  }

  /**
   * @param {{ sinceRev?: number | null }} [query]
   * @returns {MoveDayState[]}
   */
  function listMoveDays({ sinceRev = null } = {}) {
    const rows = sinceRev != null ? stmts.listMoveDaysSince.all(Number(sinceRev)) : stmts.listMoveDaysAll.all();
    return rows.map(deserializeMoveDayRow);
  }

  /**
   * Persists a MoveDayState row at `rev` and `ts`.
   * @param {MoveDayState} day
   * @param {number} rev
   * @param {string} ts
   * @returns {MoveDayState}
   */
  function saveMoveDayRow(day, rev, ts) {
    stmts.upsertMoveDay.run(
      day.dateKey,
      day.generation,
      day.sourceEpoch,
      day.lastSeq,
      day.priorMeasured,
      day.currentMeasured,
      day.adjustment,
      day.hasExplicitValue ? 1 : 0,
      day.editRev,
      day.coverage ? JSON.stringify(day.coverage) : null,
      day.clearedAt ?? null,
      rev,
      ts,
    );
    return { ...day, rev, updatedAt: ts };
  }

  /**
   * Projects `publicSteps` into `entries[dateKey].steps` inside the active transaction and revision,
   * preserving Sleep and unknown fields and protecting `steps` against stale field-timestamp overwrites.
   * @param {string} dateKey
   * @param {number | null} publicSteps
   * @param {number} rev
   * @param {string} ts
   * @returns {StoredEntry | null}
   */
  function projectStepsToEntry(dateKey, publicSteps, rev, ts) {
    const existing = getEntry(dateKey);
    const data = existing ? { ...existing.data } : {};
    const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
    const effectiveTs = fieldTs.steps && fieldTs.steps > ts ? fieldTs.steps : ts;

    if (publicSteps == null) {
      delete data.steps;
    } else {
      data.steps = publicSteps;
    }
    fieldTs.steps = effectiveTs;

    const hasData = Object.keys(data).length > 0;
    if (!existing && !hasData) return null;

    const nextDeletedAt = hasData ? null : ts;
    const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
    stmts.upsertEntry.run(dateKey, JSON.stringify(data), JSON.stringify(fieldTs), rev, updatedAt, nextDeletedAt);
    return {
      dateKey,
      data,
      fieldTimestamps: fieldTs,
      rev,
      updatedAt,
      deletedAt: nextDeletedAt,
    };
  }

  /**
   * Applies a monotonic sensor snapshot (`move.snapshot`) and atomically updates `entries[dateKey].steps`.
   * @param {Record<string, any>} op
   */
  function applyMoveSnapshot(op) {
    return transaction(() => {
      const dateKey = op?.dateKey;
      const existingDay = isValidDateKey(dateKey) ? getMoveDay(dateKey) : null;
      const existingEntry = isValidDateKey(dateKey) ? getEntry(dateKey) : null;
      const activeSource = getMoveSource();
      const existingSteps = existingEntry && !existingEntry.deletedAt ? existingEntry.data.steps : null;

      const res = runMoveReducer(() =>
        reduceMoveSnapshot(existingDay, /** @type {any} */ (op), { activeSource, existingSteps }),
      );
      if (!res.applied) {
        return {
          changed: false,
          applied: false,
          reason: res.reason,
          day: existingDay,
          entry: existingEntry,
        };
      }

      const ts = normalizeTimestamp(op.clientUpdatedAt);
      const nextRev = bumpRev();
      const day = saveMoveDayRow(res.day, nextRev, ts);
      const entry = projectStepsToEntry(day.dateKey, res.publicSteps, nextRev, ts);
      return { changed: true, applied: true, day, entry, rev: nextRev };
    });
  }

  /**
   * Applies a manual correction (`move.correct`) and atomically updates `entries[dateKey].steps`.
   * Returns `{ conflict: true, reason, serverState }` instead of overwriting on competing manual edits.
   * @param {Record<string, any>} op
   */
  function applyMoveCorrection(op) {
    return transaction(() => {
      const dateKey = op?.dateKey;
      const existingDay = isValidDateKey(dateKey) ? getMoveDay(dateKey) : null;
      const existingEntry = isValidDateKey(dateKey) ? getEntry(dateKey) : null;
      const existingSteps = existingEntry && !existingEntry.deletedAt ? existingEntry.data.steps : null;

      const res = runMoveReducer(() => reduceMoveCorrection(existingDay, /** @type {any} */ (op), { existingSteps }));
      if (res.conflict) {
        return {
          changed: false,
          applied: false,
          conflict: true,
          reason: res.reason,
          serverState: res.serverState ?? null,
        };
      }

      const ts = normalizeTimestamp(op.clientUpdatedAt);
      const nextRev = bumpRev();
      const day = saveMoveDayRow(res.day, nextRev, ts);
      const entry = projectStepsToEntry(day.dateKey, res.publicSteps, nextRev, ts);
      return { changed: true, applied: true, conflict: false, day, entry, rev: nextRev };
    });
  }

  /**
   * Applies a confirmed day clear (`move.clear`): bumps generation, clears Move state, and removes only `steps`
   * from `entries[dateKey]` (preserving Sleep and archived fields).
   * @param {Record<string, any>} op
   */
  function applyMoveClear(op) {
    return transaction(() => {
      const dateKey = op?.dateKey;
      const existingDay = isValidDateKey(dateKey) ? getMoveDay(dateKey) : null;
      const existingEntry = isValidDateKey(dateKey) ? getEntry(dateKey) : null;
      const existingSteps = existingEntry && !existingEntry.deletedAt ? existingEntry.data.steps : null;
      const ts = normalizeTimestamp(op?.clientUpdatedAt);

      const res = runMoveReducer(() =>
        reduceMoveClear(existingDay, /** @type {any} */ ({ ...op, clientUpdatedAt: ts }), {
          existingSteps,
          now: ts,
        }),
      );
      if (res.conflict) {
        return {
          changed: false,
          applied: false,
          conflict: true,
          reason: res.reason,
          serverState: res.serverState ?? null,
        };
      }

      const nextRev = bumpRev();
      const day = saveMoveDayRow(res.day, nextRev, ts);
      const entry = projectStepsToEntry(day.dateKey, null, nextRev, ts);
      tombstonePrecisionDay(day.dateKey, day.generation, nextRev, ts);
      return { changed: true, applied: true, conflict: false, day, entry, rev: nextRev };
    });
  }

  /**
   * Transfers active counting to a new installation (`move.transfer`), freezing prior epoch subtotals and
   * advancing `countingEpoch` monotonically.
   * @param {Record<string, any>} op
   */
  function applyMoveTransfer(op) {
    return transaction(() => {
      const currentSource = getMoveSource();
      const activeDays = stmts.listMoveDaysByEpoch.all(currentSource.countingEpoch).map(deserializeMoveDayRow);
      const ts = normalizeTimestamp(op?.clientUpdatedAt);

      const res = runMoveReducer(() =>
        reduceMoveTransfer(currentSource, activeDays, /** @type {any} */ ({ ...op, clientUpdatedAt: ts }), { now: ts }),
      );
      if (res.conflict) {
        return {
          changed: false,
          applied: false,
          conflict: true,
          reason: res.reason,
          currentEpoch: res.currentEpoch ?? currentSource.countingEpoch,
          source: currentSource,
        };
      }

      const nextRev = bumpRev();
      stmts.upsertMoveSource.run(
        res.source.installationId,
        res.source.countingEpoch,
        res.source.deviceLabel,
        res.source.transferredAt,
        nextRev,
        ts,
      );
      const savedSource = { ...res.source, rev: nextRev, updatedAt: ts };
      const savedDays = res.updatedDays.map((d) => saveMoveDayRow(d, nextRev, ts));
      return {
        changed: true,
        applied: true,
        conflict: false,
        source: savedSource,
        updatedDays: savedDays,
        rev: nextRev,
      };
    });
  }

  /**
   * Reads a single day's stored precision detail (`minute_buckets`).
   * @param {string} dateKey
   * @returns {PrecisionDayRecord | null}
   */
  function getPrecisionDay(dateKey) {
    const row = stmts.getPrecision.get(dateKey);
    return row ? deserializePrecisionRow(row) : null;
  }

  /**
   * Lists date keys whose precision detail changed strictly after `sinceRev` (including tombstones).
   * Keeps routine `/api/v1/sync` responses small without embedding minute bucket arrays.
   * @param {{ sinceRev?: number | null }} [query]
   * @returns {string[]}
   */
  function listChangedPrecisionDates({ sinceRev = null } = {}) {
    const rows =
      sinceRev != null ? stmts.listChangedPrecisionDatesSince.all(Number(sinceRev)) : stmts.listPrecisionAll.all();
    return rows.map((r) => String(r.date_key));
  }

  /**
   * Marks any existing precision row for `dateKey` as cleared/tombstoned at `rev` and `generation`.
   * @param {string} dateKey
   * @param {number} generation
   * @param {number} rev
   * @param {string} ts
   */
  function tombstonePrecisionDay(dateKey, generation, rev, ts) {
    const existing = getPrecisionDay(dateKey);
    if (!existing) return;
    const nextGen = Math.max(existing.generation, generation);
    const emptyHourly = emptyHourlyRollup();
    stmts.upsertPrecision.run(dateKey, nextGen, rev, '[]', JSON.stringify(emptyHourly), null, ts, ts);
  }

  /**
   * Validates and persists sparse 1-minute / 24-hour measured detail for one day (`move.precisionPut` or
   * `PUT /api/v1/precision/:dateKey`). Enforces day generation guards so stale detail from cleared days
   * can never resurrect.
   * @param {Record<string, any>} op
   */
  function putPrecisionDay(op) {
    return transaction(() => {
      const validated = runMoveReducer(() => validatePrecisionPayload(op));
      const { dateKey, generation } = validated;
      const existingMoveDay = getMoveDay(dateKey);
      const existing = getPrecisionDay(dateKey);

      if (existingMoveDay && generation < existingMoveDay.generation) {
        return { changed: false, applied: false, reason: 'stale_generation', precision: existing };
      }
      if (existing && generation < existing.generation) {
        return { changed: false, applied: false, reason: 'stale_generation', precision: existing };
      }

      const ts = normalizeTimestamp(op?.clientUpdatedAt);
      const sameActiveGeneration = Boolean(existing && existing.generation === generation && !existing.deletedAt);

      const nextBuckets = sameActiveGeneration
        ? mergeMinuteBuckets(existing?.buckets, validated.buckets)
        : validated.buckets;

      let nextHourly;
      if (nextBuckets.length > 0) {
        const rolled = rollupMinutesToHourly(nextBuckets);
        nextHourly = { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs };
      } else if (sameActiveGeneration) {
        nextHourly = mergeHourlyRollups(existing?.hourly, validated.hourly);
      } else {
        nextHourly = validated.hourly;
      }

      const nextCoverage = validated.coverage ?? (sameActiveGeneration ? (existing?.coverage ?? null) : null);

      const bucketsJson = JSON.stringify(nextBuckets);
      const hourlyJson = JSON.stringify(nextHourly);
      const coverageJson = nextCoverage ? JSON.stringify(nextCoverage) : null;

      if (
        existing &&
        !existing.deletedAt &&
        existing.generation === generation &&
        JSON.stringify(existing.buckets) === bucketsJson &&
        JSON.stringify(existing.hourly) === hourlyJson &&
        (existing.coverage ? JSON.stringify(existing.coverage) : null) === coverageJson
      ) {
        return { changed: false, applied: true, precision: existing, rev: existing.rev };
      }

      const nextRev = bumpRev();
      stmts.upsertPrecision.run(dateKey, generation, nextRev, bucketsJson, hourlyJson, coverageJson, ts, null);
      /** @type {PrecisionDayRecord} */
      const saved = {
        dateKey,
        generation,
        rev: nextRev,
        buckets: nextBuckets,
        hourly: nextHourly,
        coverage: nextCoverage,
        updatedAt: ts,
        deletedAt: null,
      };
      return { changed: true, applied: true, precision: saved, rev: nextRev };
    });
  }

  /**
   * True when a sync mutation with this id was already applied.
   * @param {string} mutationId
   * @returns {boolean}
   */
  function hasMutation(mutationId) {
    return Boolean(stmts.getMutation.get(mutationId));
  }

  /**
   * @param {string} mutationId
   * @param {string} clientId
   * @param {string} [appliedAt]
   */
  function recordMutation(mutationId, clientId, appliedAt = new Date().toISOString()) {
    stmts.insertMutation.run(mutationId, clientId || 'unknown', normalizeTimestamp(appliedAt));
  }

  /**
   * Row-level writes that skip merging and revision bumps, for migrations that copy rows from another database as
   * they are. Arguments use the column names, so rows read from a database of the same schema can be passed directly.
   */
  const raw = {
    /** @param {string} key */
    getMeta(key) {
      const row = stmts.getMeta.get(key);
      return row ? String(row.value) : null;
    },
    /**
     * @param {string} key
     * @param {string} value
     */
    setMeta(key, value) {
      stmts.setMeta.run(key, value);
    },
    /** @param {{ date_key: any, data_json: any, field_ts_json: any, rev: any, updated_at: any, deleted_at?: any }} row */
    upsertEntryRow(row) {
      stmts.upsertEntry.run(
        row.date_key,
        row.data_json,
        row.field_ts_json,
        row.rev,
        row.updated_at,
        row.deleted_at ?? null,
      );
    },
    /** @param {{ section: any, value_json: any, field_ts_json: any, rev: any, updated_at: any }} row */
    upsertSettingsRow(row) {
      stmts.upsertSettings.run(row.section, row.value_json, row.field_ts_json, row.rev, row.updated_at);
    },
    /** @param {{ mutation_id: any, client_id: any, applied_at: any }} row */
    insertMutationRow(row) {
      stmts.insertMutation.run(row.mutation_id, row.client_id, row.applied_at);
    },
  };

  /**
   * Forgets applied mutation ids older than `maxAgeDays`. A client retries a mutation until the server acknowledges
   * it, which takes seconds to days, so ids older than that are no longer needed to recognise a retry.
   * @param {number} [maxAgeDays]
   * @param {Date} [now]
   * @returns {number} How many ids were removed.
   */
  function pruneOldMutations(maxAgeDays = 30, now = new Date()) {
    const cutoff = new Date(now.getTime() - maxAgeDays * 86400_000).toISOString();
    return Number(stmts.pruneMutations.run(cutoff).changes);
  }

  return {
    db,
    transaction,
    getCurrentRev,
    bumpRev,
    getEntryCount,
    getEntry,
    listEntries,
    listSettings,
    getFullSettingsObject,
    getFullDocument,
    patchEntryFields,
    deleteEntryFields,
    deleteEntryCategory,
    deleteEntrySleepFields,
    patchSettings,
    importDocument,
    getMoveSource,
    getMoveDay,
    listMoveDays,
    applyMoveSnapshot,
    applyMoveCorrection,
    applyMoveClear,
    applyMoveTransfer,
    getPrecisionDay,
    listChangedPrecisionDates,
    putPrecisionDay,
    hasMutation,
    recordMutation,
    pruneOldMutations,
    raw,
  };
}
