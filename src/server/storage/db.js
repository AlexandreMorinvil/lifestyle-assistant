// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrateSchema } from './schema.js';

/** @import { Logger } from '../log.js' */
/** @import { Migration } from './schema.js' */

/**
 * Opens (or creates) the SQLite database, brings its schema to the latest version and returns the connection.
 * Throws, after closing the connection, when the database is newer than the code or a migration fails.
 * @param {string} dbFile Path, or `':memory:'` for an in-memory database.
 * @param {{ backupDir?: string, log?: Logger, migrations?: Migration[] }} [options] `backupDir`: where the copy
 *   taken before a schema migration goes (default: `backups/` next to the database). `migrations`: for tests.
 * @returns {DatabaseSync}
 */
export function openDatabase(dbFile, { backupDir, log, migrations } = {}) {
  if (dbFile !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  }
  const db = new DatabaseSync(dbFile);
  try {
    if (dbFile !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA synchronous = NORMAL;');
    }
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');

    const result = migrateSchema(db, { dbFile, backupDir, migrations });
    if (result.from !== result.to && result.from > 0) {
      log?.info(`Database schema migrated from version ${result.from} to ${result.to}`, { backup: result.backup });
    }
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}
