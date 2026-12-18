// @ts-check
// The database schema, as an ordered list of migrations. The version applied last is stored in
// `sync_meta.schema_version`; openDatabase() applies the missing ones at startup, before the server listens.
//
// To change the schema, append a migration with the next version number. Never edit or reorder a migration that has
// been released: databases that already ran it would not run it again. See CONTRIBUTING in the README.
import { createSchema as createTrainingSchema } from '../../../modules/training/dist/server.js';
import fs from 'node:fs';
import path from 'node:path';

/** @import { DatabaseSync } from 'node:sqlite' */

/**
 * @typedef {object} Migration
 * @property {number} version 1, 2, 3… in order, without gaps.
 * @property {string} description What it changes, for the log.
 * @property {(db: DatabaseSync) => void} up Runs inside a transaction; throwing rolls it back.
 */

// `IF NOT EXISTS` because databases created before the migration runner already have these tables and
// `schema_version` '1'; it also makes version 1 safe on a database whose version row is missing.
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  date_key TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  field_ts_json TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_entries_rev ON entries(rev);

CREATE TABLE IF NOT EXISTS settings (
  section TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  field_ts_json TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_settings_rev ON settings(rev);

CREATE TABLE IF NOT EXISTS applied_mutations (
  mutation_id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mutations_applied_at ON applied_mutations(applied_at);

INSERT OR IGNORE INTO sync_meta (key, value) VALUES ('current_rev', '0');
`;

const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS move_sources (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  installation_id TEXT,
  counting_epoch INTEGER NOT NULL DEFAULT 0,
  device_label TEXT,
  transferred_at TEXT,
  rev INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS move_days (
  date_key TEXT PRIMARY KEY,
  generation INTEGER NOT NULL DEFAULT 0,
  source_epoch INTEGER NOT NULL DEFAULT 0,
  last_seq INTEGER NOT NULL DEFAULT 0,
  prior_measured INTEGER NOT NULL DEFAULT 0,
  current_measured INTEGER NOT NULL DEFAULT 0,
  adjustment INTEGER NOT NULL DEFAULT 0,
  has_explicit_value INTEGER NOT NULL DEFAULT 0,
  edit_rev INTEGER NOT NULL DEFAULT 0,
  coverage_json TEXT,
  cleared_at TEXT,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_move_days_rev ON move_days(rev);
`;

const SCHEMA_V3 = `
CREATE TABLE IF NOT EXISTS minute_buckets (
  date_key TEXT PRIMARY KEY,
  generation INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL,
  buckets_json TEXT NOT NULL,
  hourly_json TEXT NOT NULL,
  coverage_json TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_minute_buckets_rev ON minute_buckets(rev);
`;

/** @type {Migration[]} */
export const migrations = [
  {
    version: 1,
    description: 'Tables for entries, settings, applied sync mutations and sync metadata',
    up: (db) => db.exec(SCHEMA_V1),
  },
  {
    version: 2,
    description: 'Companion tables for tracked Move days and active counting source epochs',
    up: (db) => db.exec(SCHEMA_V2),
  },
  {
    version: 3,
    description: 'Per-date sparse minute and hourly precision detail table for Move timeline',
    up: (db) => db.exec(SCHEMA_V3),
  },
  { version: 4, description: 'Training records, merge history and sync cursor', up: createTrainingSchema },
];

/**
 * The schema version stored in the database: 0 for a new, empty database.
 * @param {DatabaseSync} db
 * @returns {number}
 */
export function readSchemaVersion(db) {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sync_meta'").get();
  if (!table) return 0;
  const row = db.prepare("SELECT value FROM sync_meta WHERE key = 'schema_version'").get();
  if (!row) return 0;
  const version = Number(row.value);
  if (!Number.isInteger(version) || version < 0) {
    throw new Error(`The database has an invalid schema_version: ${JSON.stringify(row.value)}.`);
  }
  return version;
}

/**
 * Checks that versions run 1, 2, 3… so a mistake in the list fails every test instead of corrupting a database.
 * @param {Migration[]} list
 */
function assertOrdered(list) {
  list.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`Migration ${i + 1} has version ${m.version}; versions must be 1, 2, 3…`);
  });
}

/**
 * Brings the schema to the latest version. Each pending migration runs in its own transaction, which also stores the
 * new version, so a failure leaves the database at the last version that succeeded.
 *
 * Before changing a file database that already has a schema (version 1 or more), writes a consistent copy to
 * `backupDir/pre-schema-v<N>-<timestamp>.db`, where N is the target version. Refuses to open a database whose
 * version is newer than the code, so an older build never writes to a newer schema.
 * @param {DatabaseSync} db
 * @param {{ dbFile?: string, backupDir?: string, now?: Date, migrations?: Migration[] }} [options] `dbFile`:
 *   `':memory:'` or missing means no backup. `migrations`: replaces the real list, for tests.
 * @returns {{ from: number, to: number, backup: string | null }}
 */
export function migrateSchema(db, { dbFile, backupDir, now = new Date(), migrations: list = migrations } = {}) {
  assertOrdered(list);
  const latest = list.length;
  const from = readSchemaVersion(db);

  if (from > latest) {
    throw new Error(
      `The database${dbFile && dbFile !== ':memory:' ? ` ${dbFile}` : ''} has schema version ${from}, but this ` +
        `version of Lifestyle Assistant only knows versions up to ${latest}. It was used by a newer version: ` +
        'update the app, or restore a backup taken before the upgrade.',
    );
  }
  if (from === latest) return { from, to: latest, backup: null };

  /** @type {string | null} */
  let backup = null;
  if (from > 0 && dbFile && dbFile !== ':memory:') {
    const dir = backupDir ?? path.join(path.dirname(dbFile), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = now.toISOString().replace(/:/g, '-');
    backup = path.join(dir, `pre-schema-v${latest}-${stamp}.db`);
    db.prepare('VACUUM INTO ?').run(backup);
  }

  for (const migration of list.slice(from)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up(db);
      db.prepare(
        "INSERT INTO sync_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(migration.version));
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // The transaction was already rolled back by SQLite
      }
      throw new Error(`Schema migration ${migration.version} (${migration.description}) failed`, { cause: err });
    }
  }

  return { from, to: latest, backup };
}
