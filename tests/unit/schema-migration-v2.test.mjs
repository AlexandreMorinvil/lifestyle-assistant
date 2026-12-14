// Verifies upgrading a real SQLite schema v1 database to v2 with pre-schema backup,
// preserving existing Sleep + Move data untouched, and refusing a newer v3 database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { migrations, readSchemaVersion } from '../../src/server/storage/schema.js';
import { makeTempDir } from '../helpers/server.mjs';

test('upgrades a real v1 database with Sleep and Move entries to v2 with pre-schema backup', () => {
  const dir = makeTempDir('lifestyle-v1-to-v2-');
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const backupDir = path.join(dir, 'backups');

    // Step 1: Create and populate a real v1 database (only migration 1).
    const v1Db = openDatabase(dbFile, { backupDir, migrations: migrations.slice(0, 1) });
    assert.equal(readSchemaVersion(v1Db), 1);
    v1Db
      .prepare(
        'INSERT INTO entries (date_key, data_json, field_ts_json, rev, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
      )
      .run(
        '2026-06-29',
        JSON.stringify({ wake: '07:00', bedtime: '23:05', steps: 8420 }),
        JSON.stringify({
          wake: '2026-06-29T07:05:00.000Z',
          bedtime: '2026-06-29T23:10:00.000Z',
          steps: '2026-06-29T20:00:00.000Z',
        }),
        1,
        '2026-06-29T23:10:00.000Z',
      );
    v1Db
      .prepare('INSERT INTO settings (section, value_json, field_ts_json, rev, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(
        'profile',
        JSON.stringify({ name: 'Alex' }),
        JSON.stringify({ name: '2026-06-29T08:00:00.000Z' }),
        2,
        '2026-06-29T08:00:00.000Z',
      );
    v1Db
      .prepare('INSERT INTO applied_mutations (mutation_id, client_id, applied_at) VALUES (?, ?, ?)')
      .run('mut-v1-existing', 'phone-1', '2026-06-29T20:00:00.000Z');
    v1Db.prepare("UPDATE sync_meta SET value = '2' WHERE key = 'current_rev'").run();
    v1Db.close();

    // Step 2: Re-open with full migrations (v1 -> latest) so all tables including move_days/move_sources work cleanly.
    const latestDb = openDatabase(dbFile, { backupDir });
    try {
      assert.equal(readSchemaVersion(latestDb), migrations.length);
      const repo = createRepository(latestDb);
      assert.equal(repo.getCurrentRev(), 2);
      assert.deepEqual(repo.getEntry('2026-06-29')?.data, { wake: '07:00', bedtime: '23:05', steps: 8420 });
      assert.deepEqual(repo.getFullSettingsObject(), { profile: { name: 'Alex' } });
      assert.equal(repo.hasMutation('mut-v1-existing'), true);

      // Existing legacy Move day is NOT mass-converted into move_days.
      assert.deepEqual(repo.listMoveDays(), []);
      assert.equal(repo.getMoveSource().countingEpoch, 0);

      // New v2 tables work cleanly on top of the migrated database.
      const tr = repo.applyMoveTransfer({
        installationId: 'phone-1',
        deviceLabel: 'Galaxy Tab',
        expectedEpoch: 0,
        clientUpdatedAt: '2026-06-30T08:00:00.000Z',
      });
      assert.equal(tr.applied, true);
      assert.equal(repo.getMoveSource().countingEpoch, 1);

      // Enabling counting on existing legacy manual day carries 8,420 as initial adjustment.
      const snap = repo.applyMoveSnapshot({
        dateKey: '2026-06-29',
        generation: 0,
        sourceEpoch: 1,
        seq: 1,
        measuredSteps: 500,
        clientUpdatedAt: '2026-06-29T21:00:00.000Z',
      });
      assert.equal(snap.applied, true);
      assert.equal(snap.day?.adjustment, 8420);
      assert.equal(snap.day?.currentMeasured, 500);
      assert.equal(repo.getEntry('2026-06-29')?.data.steps, 8920);
      assert.equal(repo.getEntry('2026-06-29')?.data.wake, '07:00');
    } finally {
      latestDb.close();
    }

    // Step 3: Verify the pre-schema backup exists and holds the original v1 database.
    const backups = fs.readdirSync(backupDir);
    assert.equal(backups.length, 1);
    assert.match(
      backups[0],
      new RegExp(`^pre-schema-v${migrations.length}-\\d{4}-\\d{2}-\\d{2}T[\\d-]+\\.\\d{3}Z\\.db$`),
    );
    const backupDb = new DatabaseSync(path.join(backupDir, backups[0]), { readOnly: true });
    try {
      assert.equal(readSchemaVersion(backupDb), 1);
      assert.equal(backupDb.prepare('SELECT COUNT(*) AS n FROM entries').get()?.n, 1);
    } finally {
      backupDb.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refuses to open a database from a newer build without modifying it', () => {
  const dir = makeTempDir('lifestyle-vnext-refuse-');
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const nextVer = migrations.length + 1;
    const futureMigrations = [
      ...migrations,
      {
        version: nextVer,
        description: `Future v${nextVer} table`,
        up: (db) => db.exec(`CREATE TABLE future_v${nextVer} (id INTEGER PRIMARY KEY)`),
      },
    ];
    openDatabase(dbFile, { migrations: futureMigrations }).close();

    assert.throws(
      () => openDatabase(dbFile),
      new RegExp(`schema version ${nextVer}.*only knows versions up to ${migrations.length}`),
    );

    const check = new DatabaseSync(dbFile, { readOnly: true });
    try {
      assert.equal(readSchemaVersion(check), nextVer);
    } finally {
      check.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
