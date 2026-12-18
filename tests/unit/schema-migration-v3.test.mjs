// Verifies upgrading a real SQLite schema v2 database (with entries, settings, move_days, move_sources) to v3
// with pre-schema-v3 backup and preserving all existing rows untouched while enabling minute_buckets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { migrations, readSchemaVersion } from '../../src/server/storage/schema.js';
import { makeTempDir } from '../helpers/server.mjs';

test('upgrades a real v2 database to v3 with pre-schema backup and enables minute_buckets', () => {
  const dir = makeTempDir('lifestyle-v2-to-v3-');
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const backupDir = path.join(dir, 'backups');

    // Step 1: Create and populate a real v2 database (migrations 1..2 only).
    const v2Db = openDatabase(dbFile, { backupDir, migrations: migrations.slice(0, 2) });
    assert.equal(readSchemaVersion(v2Db), 2);
    v2Db
      .prepare(
        'INSERT INTO entries (date_key, data_json, field_ts_json, rev, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
      )
      .run(
        '2026-07-01',
        JSON.stringify({ wake: '07:05', steps: 5200 }),
        JSON.stringify({ wake: '2026-07-01T07:05:00.000Z', steps: '2026-07-01T14:00:00.000Z' }),
        3,
        '2026-07-01T14:00:00.000Z',
      );
    v2Db
      .prepare(
        'INSERT INTO move_sources (id, installation_id, counting_epoch, device_label, transferred_at, rev, updated_at) VALUES (1, ?, 1, ?, ?, 2, ?)',
      )
      .run('phone-a', 'Pixel', '2026-07-01T07:00:00.000Z', '2026-07-01T07:00:00.000Z');
    v2Db
      .prepare(
        `INSERT INTO move_days (
          date_key, generation, source_epoch, last_seq, prior_measured, current_measured,
          adjustment, has_explicit_value, edit_rev, coverage_json, cleared_at, rev, updated_at
        ) VALUES (?, 0, 1, 5, 0, 2000, 3200, 1, 0, ?, NULL, 3, ?)`,
      )
      .run('2026-07-01', JSON.stringify({ kind: 'complete', tz: 'UTC' }), '2026-07-01T14:00:00.000Z');
    v2Db.prepare("UPDATE sync_meta SET value = '3' WHERE key = 'current_rev'").run();
    v2Db.close();

    // Step 2: Re-open with full v3 migrations.
    const v3Db = openDatabase(dbFile, { backupDir, migrations: migrations.slice(0, 3) });
    try {
      assert.equal(readSchemaVersion(v3Db), 3);
      const repo = createRepository(v3Db);
      assert.equal(repo.getCurrentRev(), 3);
      assert.deepEqual(repo.getEntry('2026-07-01')?.data, { wake: '07:05', steps: 5200 });
      assert.equal(repo.getMoveDay('2026-07-01')?.currentMeasured, 2000);
      assert.equal(repo.getMoveSource().countingEpoch, 1);
      assert.equal(repo.getPrecisionDay('2026-07-01'), null);

      // Persist sparse minute buckets onto the migrated v3 database.
      const put = repo.putPrecisionDay({
        dateKey: '2026-07-01',
        generation: 0,
        buckets: [
          [510, 120, 55_000],
          [511, 130, 58_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
        clientUpdatedAt: '2026-07-01T14:05:00.000Z',
      });
      assert.equal(put.applied, true);
      assert.equal(put.changed, true);
      assert.equal(repo.getPrecisionDay('2026-07-01')?.hourly.steps[8], 250);
      assert.deepEqual(repo.listChangedPrecisionDates({ sinceRev: 3 }), ['2026-07-01']);
    } finally {
      v3Db.close();
    }

    // Step 3: Verify pre-schema-v3 backup exists and holds the original v2 schema.
    const backups = fs.readdirSync(backupDir);
    assert.equal(backups.length, 1);
    assert.match(backups[0], /^pre-schema-v3-\d{4}-\d{2}-\d{2}T[\d-]+\.\d{3}Z\.db$/);
    const backupDb = new DatabaseSync(path.join(backupDir, backups[0]), { readOnly: true });
    try {
      assert.equal(readSchemaVersion(backupDb), 2);
      assert.equal(backupDb.prepare('SELECT COUNT(*) AS n FROM move_days').get()?.n, 1);
    } finally {
      backupDb.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
