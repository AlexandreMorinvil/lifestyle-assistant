import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { migrateSchema, migrations, readSchemaVersion } from '../../src/server/storage/schema.js';
import { makeTempDir } from '../helpers/server.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const LATEST = migrations.length;

/** The real migrations plus a version that adds a column, as a future schema change would. */
const WITH_V_NEXT = [
  ...migrations,
  {
    version: LATEST + 1,
    description: 'Test: add a column',
    up: (db) => db.exec("ALTER TABLE entries ADD COLUMN category TEXT NOT NULL DEFAULT 'sleep'"),
  },
];

function tableNames(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((r) => r.name);
}

test('Migration versions run 1, 2, 3… without gaps', () => {
  migrations.forEach((m, i) => assert.equal(m.version, i + 1));
  assert.throws(() => migrateSchema(new DatabaseSync(':memory:'), { migrations: [{ ...migrations[0], version: 2 }] }));
});

test('A new database ends at the latest schema version with every table', () => {
  const db = openDatabase(':memory:');
  try {
    assert.equal(readSchemaVersion(db), LATEST);
    assert.deepEqual(tableNames(db), [
      'applied_mutations',
      'entries',
      'minute_buckets',
      'move_days',
      'move_sources',
      'settings',
      'sqlite_sequence',
      'sync_meta',
      'training_merged',
      'training_meta',
      'training_records',
      'training_replaced',
    ]);
    assert.equal(createRepository(db).getCurrentRev(), 0);
  } finally {
    db.close();
  }
});

test('A database created before the migration runner (version 1 rows already present) is left as it is', () => {
  const dir = makeTempDir();
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    let db = openDatabase(dbFile);
    createRepository(db).patchEntryFields('2026-12-01', { bedtime: '23:00' }, '2026-12-01T22:00:00.000Z');
    db.close();

    db = openDatabase(dbFile);
    try {
      assert.equal(readSchemaVersion(db), LATEST);
      assert.equal(createRepository(db).getEntry('2026-12-01')?.data.bedtime, '23:00');
      assert.equal(fs.existsSync(path.join(dir, 'backups')), false, 'no backup when nothing is migrated');
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A database with data migrates to a new version, keeps its data and is backed up first', () => {
  const dir = makeTempDir();
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const backupDir = path.join(dir, 'backups');
    let db = openDatabase(dbFile, { backupDir });
    const repo = createRepository(db);
    repo.patchEntryFields('2026-12-01', { bedtime: '23:00', steps: 4000 }, '2026-12-01T22:00:00.000Z');
    repo.patchSettings({ profile: { name: 'Demo' } }, '2026-12-01T22:00:00.000Z');
    const revBefore = repo.getCurrentRev();
    db.close();

    db = openDatabase(dbFile, { backupDir, migrations: WITH_V_NEXT });
    try {
      assert.equal(readSchemaVersion(db), LATEST + 1);
      const migrated = createRepository(db);
      assert.deepEqual(migrated.getEntry('2026-12-01')?.data, { bedtime: '23:00', steps: 4000 });
      assert.deepEqual(migrated.getFullSettingsObject(), { profile: { name: 'Demo' } });
      assert.equal(migrated.getCurrentRev(), revBefore);
      assert.equal(db.prepare('SELECT category FROM entries').get()?.category, 'sleep');
    } finally {
      db.close();
    }

    const backups = fs.readdirSync(backupDir);
    assert.equal(backups.length, 1);
    assert.match(backups[0], new RegExp(`^pre-schema-v${LATEST + 1}-\\d{4}-\\d{2}-\\d{2}T[\\d-]+\\.\\d{3}Z\\.db$`));
    const copy = new DatabaseSync(path.join(backupDir, backups[0]), { readOnly: true });
    try {
      assert.equal(readSchemaVersion(copy), LATEST, 'the backup holds the database before the migration');
      assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM entries').get()?.n, 1);
    } finally {
      copy.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A failing migration is rolled back and leaves the previous version', () => {
  const dir = makeTempDir();
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    openDatabase(dbFile).close();
    const broken = [
      ...migrations,
      {
        version: LATEST + 1,
        description: 'Test: fails halfway',
        up: (db) => {
          db.exec('CREATE TABLE half_done (id INTEGER)');
          throw new Error('boom');
        },
      },
    ];
    assert.throws(
      () => openDatabase(dbFile, { migrations: broken }),
      new RegExp(`Schema migration ${LATEST + 1} \\(Test: fails halfway\\) failed`),
    );

    const db = openDatabase(dbFile);
    try {
      assert.equal(readSchemaVersion(db), LATEST);
      assert.ok(!tableNames(db).includes('half_done'));
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A database from a newer version is refused, and the server stops with a clear message', () => {
  const dir = makeTempDir();
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    openDatabase(dbFile, { migrations: WITH_V_NEXT }).close();

    assert.throws(
      () => openDatabase(dbFile),
      new RegExp(`schema version ${LATEST + 1}.*only knows versions up to ${LATEST}`),
    );

    // Startup fails before listening, so the port is never bound.
    const env = { ...process.env, PORT: '45678', HOST: '127.0.0.1', DATA_DIR: dir, LOG_FORMAT: 'text' };
    for (const key of ['API_TOKEN', 'DB_FILE', 'LEGACY_DB_FILE', 'LOG_LEVEL']) delete env[key];
    const result = spawnSync(process.execPath, ['server.js'], { cwd: ROOT, env, encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, new RegExp(`ERROR Could not start: The database .* has schema version ${LATEST + 1}`));

    const db = new DatabaseSync(dbFile, { readOnly: true });
    try {
      assert.equal(readSchemaVersion(db), LATEST + 1, 'the newer database is untouched');
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
