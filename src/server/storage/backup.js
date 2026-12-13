// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { Repository } from './repository.js' */

const DAILY_JSON_RE = /^data-\d{4}-\d{2}-\d{2}\.json$/;
const DAILY_DB_GZ_RE = /^lifestyle-\d{4}-\d{2}-\d{2}\.db\.gz$/;
const PRE_IMPORT_JSON_RE = /^pre-import-.+\.json$/;
const PRE_IMPORT_DB_GZ_RE = /^pre-import-.+\.db\.gz$/;

/**
 * Rotates files matching `pattern` inside `dir`, keeping the newest `keep` lexicographically sorted files.
 * @param {string} dir
 * @param {RegExp} pattern
 * @param {number} keep
 */
function rotateMatchingFiles(dir, pattern, keep) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => pattern.test(f))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) {
    fs.unlinkSync(path.join(dir, f));
  }
}

/**
 * Writes a full-fidelity gzipped SQLite snapshot using `VACUUM INTO` + `node:zlib` and atomically renames it into place.
 * Preserves all tables (`entries`, `settings`, `move_days`, `move_sources`, `applied_mutations`, `sync_meta`).
 * @param {DatabaseSync} db
 * @param {string} targetGzPath
 * @returns {string}
 */
export function createCompressedDbSnapshot(db, targetGzPath) {
  fs.mkdirSync(path.dirname(targetGzPath), { recursive: true });
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const tmpDb = `${targetGzPath}.${stamp}.sqlite.tmp`;
  const tmpGz = `${targetGzPath}.${stamp}.gz.tmp`;
  try {
    db.prepare('VACUUM INTO ?').run(tmpDb);
    const compressed = zlib.gzipSync(fs.readFileSync(tmpDb));
    fs.writeFileSync(tmpGz, compressed);
    fs.renameSync(tmpGz, targetGzPath);
    return targetGzPath;
  } finally {
    for (const f of [tmpDb, `${tmpDb}-wal`, `${tmpDb}-shm`, tmpGz]) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // Best-effort temp cleanup
        }
      }
    }
  }
}

/**
 * Restores a gzipped SQLite snapshot created by `createCompressedDbSnapshot()` to `targetDbPath` atomically.
 * @param {string} sourceGzPath
 * @param {string} targetDbPath
 * @returns {string}
 */
export function restoreCompressedDbSnapshot(sourceGzPath, targetDbPath) {
  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
  const raw = zlib.gunzipSync(fs.readFileSync(sourceGzPath));
  const tmp = `${targetDbPath}.restore-${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, raw);
    fs.renameSync(tmp, targetDbPath);
    return targetDbPath;
  } finally {
    if (fs.existsSync(tmp)) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Best-effort temp cleanup
      }
    }
  }
}

/**
 * Writes `data-YYYY-MM-DD.json` and (when `repo.db` is available) `lifestyle-YYYY-MM-DD.db.gz` once per (UTC) day,
 * rotating old backups beyond `keepBackups`.
 * @param {Pick<Repository, 'getFullDocument'> & { db?: DatabaseSync }} repo
 * @param {{ backupDir?: string, keepBackups?: number, now?: Date }} [options] Does nothing without `backupDir`.
 * @returns {string | null} Path of the new daily JSON backup, or null when today's JSON backup already existed.
 */
export function backupOncePerDay(repo, { backupDir, keepBackups = 30, now = new Date() } = {}) {
  if (!backupDir) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const day = now.toISOString().slice(0, 10);
  const target = path.join(backupDir, `data-${day}.json`);
  const dbTarget = path.join(backupDir, `lifestyle-${day}.db.gz`);
  let created = false;

  if (!fs.existsSync(target)) {
    const doc = repo.getFullDocument();
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
    fs.renameSync(tmp, target);
    created = true;
  }

  if (repo.db && !fs.existsSync(dbTarget)) {
    createCompressedDbSnapshot(repo.db, dbTarget);
  }

  rotateMatchingFiles(backupDir, DAILY_JSON_RE, keepBackups);
  rotateMatchingFiles(backupDir, DAILY_DB_GZ_RE, keepBackups);

  return created ? target : null;
}

/**
 * Writes a full copy of the current data before a destructive (replace-mode) import, and keeps only the newest
 * `keep` such copies. File names sort chronologically: `pre-import-2026-12-12T09-30-00.000Z.json` (plus companion
 * `.db.gz` snapshot when `repo.db` is present). Returns the JSON file name so it can be shown to the user.
 * @param {Pick<Repository, 'getFullDocument'> & { db?: DatabaseSync }} repo
 * @param {{ backupDir?: string, keep?: number, now?: Date }} [options] Throws without `backupDir`.
 * @returns {string}
 */
export function backupBeforeReplace(repo, { backupDir, keep = 10, now = new Date() } = {}) {
  if (!backupDir) throw new Error('backupDir is required');
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = now.toISOString().replace(/:/g, '-');
  let base = `pre-import-${stamp}`;
  for (let i = 2; fs.existsSync(path.join(backupDir, `${base}.json`)); i += 1) {
    base = `pre-import-${stamp}-${i}`;
  }

  const name = `${base}.json`;
  const target = path.join(backupDir, name);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(repo.getFullDocument(), null, 2));
  fs.renameSync(tmp, target);

  if (repo.db) {
    createCompressedDbSnapshot(repo.db, path.join(backupDir, `${base}.db.gz`));
  }

  rotateMatchingFiles(backupDir, PRE_IMPORT_JSON_RE, keep);
  rotateMatchingFiles(backupDir, PRE_IMPORT_DB_GZ_RE, keep);

  return name;
}
