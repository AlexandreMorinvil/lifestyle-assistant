// HTTP integration tests for Phase C precision storage, lazy /api/v1/precision/:dateKey endpoint,
// move.precisionPut sync mutation, changedPrecisionDates delta notification, clear/generation suppression,
// replace-mode legacy import invalidation, and .db.gz backup/restore fidelity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { backupOncePerDay, restoreCompressedDbSnapshot } from '../../src/server/storage/backup.js';
import { makeTempDir, startTestServer } from '../helpers/server.mjs';

async function postSync(baseUrl, body, headers = {}) {
  const res = await fetch(`${baseUrl}/api/v1/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test('GET/PUT /api/v1/precision/:dateKey enforces auth, date validation, and bucket bounds', async () => {
  const srv = await startTestServer({ apiToken: 'tok-precision' });
  const authHeaders = { Authorization: 'Bearer tok-precision' };
  const jsonAuthHeaders = { ...authHeaders, 'Content-Type': 'application/json' };
  try {
    // Unauthenticated rejected with 401
    const unauth = await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`);
    assert.equal(unauth.status, 401);

    // Malformed path -> 404; impossible calendar date -> 400
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/not-a-date`, { headers: authHeaders })).status, 404);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-02-30`, { headers: authHeaders })).status, 400);

    // Absent / legacy total-only day -> 404
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, { headers: authHeaders })).status, 404);

    // Oversized / invalid bucket payload -> 400
    const badSteps = await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, {
      method: 'PUT',
      headers: jsonAuthHeaders,
      body: JSON.stringify({ generation: 0, buckets: [[500, 999, 10_000]] }),
    });
    assert.equal(badSteps.status, 400);

    // Valid PUT persists and rolls up hourly arrays cleanly
    const put1 = await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, {
      method: 'PUT',
      headers: jsonAuthHeaders,
      body: JSON.stringify({
        generation: 0,
        buckets: [
          [480, 120, 55_000],
          [481, 130, 58_000],
          [540, 250, 60_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
        clientUpdatedAt: '2026-07-01T10:00:00.000Z',
      }),
    });
    assert.equal(put1.status, 200);
    const put1Json = await put1.json();
    assert.equal(put1Json.changed, true);
    assert.equal(put1Json.applied, true);
    assert.equal(put1Json.precision.hourly.steps[8], 250);
    assert.equal(put1Json.precision.hourly.steps[9], 250);

    // Identical idempotent PUT does not bump serverRev
    const revBefore = put1Json.serverRev;
    const putDup = await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, {
      method: 'PUT',
      headers: jsonAuthHeaders,
      body: JSON.stringify({
        generation: 0,
        buckets: [
          [480, 120, 55_000],
          [481, 130, 58_000],
          [540, 250, 60_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
      }),
    });
    const putDupJson = await putDup.json();
    assert.equal(putDupJson.changed, false);
    assert.equal(putDupJson.serverRev, revBefore);

    // GET returns the stored record with exact sum(minutes) === sum(hours)
    const got = await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, { headers: authHeaders });
    assert.equal(got.status, 200);
    const rec = await got.json();
    assert.equal(rec.dateKey, '2026-07-01');
    assert.equal(rec.buckets.length, 3);
    const sumMin = rec.buckets.reduce((acc, [, s]) => acc + s, 0);
    const sumHr = rec.hourly.steps.reduce((acc, s) => acc + s, 0);
    assert.equal(sumMin, 500);
    assert.equal(sumHr, 500);
  } finally {
    await srv.cleanup();
  }
});

test('POST /api/v1/sync move.precisionPut returns changedPrecisionDates without large arrays and honors clear generation', async () => {
  const srv = await startTestServer();
  try {
    // Activate counting epoch 1 + record measured snapshot (500 steps) + precisionPut (500 steps)
    const sync1 = await postSync(srv.baseUrl, {
      clientId: 'phone-a',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-tr',
          type: 'move.transfer',
          installationId: 'phone-a',
          deviceLabel: 'Phone A',
          expectedEpoch: 0,
          clientUpdatedAt: '2026-07-02T07:00:00.000Z',
        },
        {
          id: 'm-snap',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 0,
          sourceEpoch: 1,
          seq: 1,
          measuredSteps: 500,
          coverage: { kind: 'complete', tz: 'UTC' },
          clientUpdatedAt: '2026-07-02T09:05:00.000Z',
        },
        {
          id: 'm-prec',
          type: 'move.precisionPut',
          dateKey: '2026-07-02',
          generation: 0,
          buckets: [
            [510, 200, 60_000],
            [511, 300, 60_000],
          ],
          coverage: { kind: 'complete', tz: 'UTC' },
          clientUpdatedAt: '2026-07-02T09:05:00.000Z',
        },
      ],
    });
    assert.deepEqual(sync1.appliedMutationIds, ['m-tr', 'm-snap', 'm-prec']);
    assert.deepEqual(sync1.rejectedMutations, []);
    assert.deepEqual(sync1.changes.changedPrecisionDates, ['2026-07-02']);
    // Routine sync response must NOT embed minute bucket arrays
    assert.equal(JSON.stringify(sync1.changes).includes('510'), false);

    // Lazy fetch gets the precision detail
    const detail = await (await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-02`)).json();
    assert.equal(detail.hourly.steps[8], 500);

    // Clear the day -> generation bumps 0 -> 1 and minute_buckets is tombstoned in the same rev
    const revBeforeClear = sync1.serverRev;
    const syncClear = await postSync(srv.baseUrl, {
      clientId: 'desktop-1',
      lastSyncedRev: revBeforeClear,
      mutations: [
        {
          id: 'm-clear',
          type: 'move.clear',
          dateKey: '2026-07-02',
          generation: 0,
          baseEditRev: 0,
          clientUpdatedAt: '2026-07-02T11:00:00.000Z',
        },
      ],
    });
    assert.deepEqual(syncClear.appliedMutationIds, ['m-clear']);
    assert.deepEqual(syncClear.changes.changedPrecisionDates, ['2026-07-02']);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-02`)).status, 404);

    // Late precisionPut from stale generation 0 is permanently suppressed
    const syncStale = await postSync(srv.baseUrl, {
      clientId: 'phone-a',
      lastSyncedRev: syncClear.serverRev,
      mutations: [
        {
          id: 'm-prec-stale',
          type: 'move.precisionPut',
          dateKey: '2026-07-02',
          generation: 0,
          buckets: [[520, 150, 50_000]],
          clientUpdatedAt: '2026-07-02T11:05:00.000Z',
        },
      ],
    });
    assert.deepEqual(syncStale.appliedMutationIds, ['m-prec-stale']);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-02`)).status, 404);

    // Fresh generation 1 precisionPut is accepted cleanly
    const syncFresh = await postSync(srv.baseUrl, {
      clientId: 'phone-a',
      lastSyncedRev: syncStale.serverRev,
      mutations: [
        {
          id: 'm-prec-gen1',
          type: 'move.precisionPut',
          dateKey: '2026-07-02',
          generation: 1,
          buckets: [[720, 180, 55_000]],
          clientUpdatedAt: '2026-07-02T12:05:00.000Z',
        },
      ],
    });
    assert.deepEqual(syncFresh.changes.changedPrecisionDates, ['2026-07-02']);
    const afterGen1 = await (await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-02`)).json();
    assert.equal(afterGen1.generation, 1);
    assert.deepEqual(afterGen1.buckets, [[720, 180, 55_000]]);
  } finally {
    await srv.cleanup();
  }
});

test('replace-mode legacy import tombstones stale minute_buckets and .db.gz backup/restore preserves precision', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-03`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        generation: 0,
        buckets: [[600, 320, 60_000]],
        coverage: { kind: 'complete', tz: 'UTC' },
      }),
    });
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-03`)).status, 200);

    // Backup & restore round-trip preserves minute_buckets at full fidelity
    const backupDir = makeTempDir('precision-backup-');
    try {
      const db = openDatabase(path.join(srv.dir, 'lifestyle.db'));
      try {
        const repo = createRepository(db);
        backupOncePerDay(repo, { backupDir, now: new Date('2026-07-03T12:00:00.000Z') });
      } finally {
        db.close();
      }
      const gzPath = path.join(backupDir, 'lifestyle-2026-07-03.db.gz');
      assert.equal(fs.existsSync(gzPath), true);
      const restoredPath = path.join(backupDir, 'restored.db');
      restoreCompressedDbSnapshot(gzPath, restoredPath);
      const restoredDb = openDatabase(restoredPath);
      try {
        const restoredRepo = createRepository(restoredDb);
        const rec = restoredRepo.getPrecisionDay('2026-07-03');
        assert.ok(rec);
        assert.deepEqual(rec.buckets, [[600, 320, 60_000]]);
      } finally {
        restoredDb.close();
      }
    } finally {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }

    // Replace-mode legacy import invalidates minute_buckets
    const imp = await fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'replace',
        document: { version: 1, entries: { '2026-07-03': { steps: 4000 } }, settings: {} },
      }),
    });
    assert.equal(imp.status, 200);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/precision/2026-07-03`)).status, 404);
  } finally {
    await srv.cleanup();
  }
});
