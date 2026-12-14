// End-to-end HTTP integration tests for Phase B1:
// - /api/v1/health capabilities & /api/v1/sync Move operations across all shared synthetic fixtures
// - Both delivery orders converging to 5,080
// - Per-mutation SQLite SAVEPOINT rollback on mid-mutation error
// - Duplicate snapshot replay beyond the mutation-pruning window
// - Legacy REST PATCH/DELETE & import reconciliation against tracked move_days
// - Full-fidelity .db.gz daily & pre-replace snapshot + restore round-trip
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { backupOncePerDay, restoreCompressedDbSnapshot } from '../../src/server/storage/backup.js';
import { processSync } from '../../src/server/sync.js';
import { startTestServer, makeTempDir } from '../helpers/server.mjs';

const FIXTURES_DIR = new URL('../fixtures/move/', import.meta.url);

function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(name, FIXTURES_DIR), 'utf8'));
}

async function postSync(baseUrl, body, headers = {}) {
  const res = await fetch(`${baseUrl}/api/v1/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test('GET /api/v1/health exposes capabilities when authenticated and hides them when unauthenticated', async () => {
  const srv = await startTestServer({ apiToken: 'secret-token' });
  try {
    const unauth = await (await fetch(`${srv.baseUrl}/api/v1/health`)).json();
    assert.equal(unauth.authenticated, false);
    assert.equal(unauth.capabilities, undefined);

    const auth = await (
      await fetch(`${srv.baseUrl}/api/v1/health`, { headers: { Authorization: 'Bearer secret-token' } })
    ).json();
    assert.equal(auth.authenticated, true);
    assert.deepEqual(auth.capabilities, { moveDays: true, moveTransfer: true, precision: true });
  } finally {
    await srv.cleanup();
  }
});

test('HTTP /api/v1/sync: correction-sequence converges to 5,080 in both delivery orders and supports Use phone count', async () => {
  const fixture = loadFixture('correction-sequence.json');
  const convergedByOrder = [];

  for (const order of fixture.orders) {
    const srv = await startTestServer();
    try {
      // Seed initial manual 3,200 steps + activate phone-a (epoch 0 -> 1)
      let syncRes = await postSync(srv.baseUrl, {
        clientId: 'phone-a',
        lastSyncedRev: 0,
        mutations: [
          {
            id: `${order.name}-init-entry`,
            type: 'entry.patch',
            dateKey: fixture.dateKey,
            fields: { steps: fixture.initialEntry.steps },
            clientUpdatedAt: '2026-07-01T07:00:00.000Z',
          },
          {
            id: `${order.name}-activate`,
            type: 'move.transfer',
            installationId: fixture.source.installationId,
            deviceLabel: fixture.source.deviceLabel,
            expectedEpoch: 0,
            clientUpdatedAt: '2026-07-01T07:30:00.000Z',
          },
        ],
      });
      assert.deepEqual(syncRes.capabilities, { moveDays: true, moveTransfer: true, precision: true });
      assert.equal(syncRes.moveSource.countingEpoch, 1);

      for (let i = 0; i < order.steps.length; i += 1) {
        const step = order.steps[i];
        const mutId = `${order.name}-step-${i}`;
        syncRes = await postSync(srv.baseUrl, {
          clientId: 'client-1',
          lastSyncedRev: 0,
          mutations: [{ id: mutId, ...step.op }],
        });
        assert.deepEqual(syncRes.appliedMutationIds, [mutId]);
        assert.deepEqual(syncRes.rejectedMutations, []);

        const day = syncRes.changes.moveDays.find((d) => d.dateKey === fixture.dateKey);
        const entry = syncRes.changes.entries.find((e) => e.dateKey === fixture.dateKey);
        assert.ok(day, `${order.name} step ${i}: moveDay returned`);
        assert.equal(day.priorMeasured + day.currentMeasured, step.expected.measured);
        assert.equal(day.adjustment, step.expected.adjustment);
        assert.equal(day.editRev, step.expected.editRev);
        assert.equal(entry.data.steps, step.expected.publicSteps);
        assert.equal(day.rev, entry.rev, 'move_days and entries updated in same revision');

        if (i === order.convergedAfterStepIndex) {
          convergedByOrder.push({
            measured: day.priorMeasured + day.currentMeasured,
            adjustment: day.adjustment,
            editRev: day.editRev,
            publicSteps: entry.data.steps,
          });
        }
      }
    } finally {
      await srv.cleanup();
    }
  }

  assert.deepEqual(convergedByOrder[0], { measured: 2080, adjustment: 3000, editRev: 1, publicSteps: 5080 });
  assert.deepEqual(convergedByOrder[0], convergedByOrder[1]);
});

test('HTTP /api/v1/sync: zero-vs-clear, generation suppression past mutation pruning window, phone transfer, and conflicts', async () => {
  const srv = await startTestServer();
  try {
    // 1. Activate phone-old (epoch 1) and seed a shared Sleep + Move date
    await postSync(srv.baseUrl, {
      clientId: 'phone-old',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-activate-1',
          type: 'move.transfer',
          installationId: 'phone-old',
          deviceLabel: 'Old Phone',
          expectedEpoch: 0,
          clientUpdatedAt: '2026-07-02T07:00:00.000Z',
        },
        {
          id: 'm-sleep',
          type: 'entry.patch',
          dateKey: '2026-07-02',
          fields: { wake: '07:00', bedtime: '23:05' },
          clientUpdatedAt: '2026-07-02T07:05:00.000Z',
        },
        {
          id: 'm-snap-1',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 0,
          sourceEpoch: 1,
          seq: 5,
          measuredSteps: 4500,
          clientUpdatedAt: '2026-07-02T12:00:00.000Z',
        },
      ],
    });

    // 2. Duplicate replay AFTER mutation-pruning window is still idempotently suppressed by lastSeq
    const pruned = srv.app.repo.pruneOldMutations(0, new Date(Date.now() + 86400_000));
    assert.ok(pruned >= 3);
    const revBeforeReplay = srv.app.repo.getCurrentRev();
    const replayRes = await postSync(srv.baseUrl, {
      clientId: 'phone-old',
      lastSyncedRev: revBeforeReplay,
      mutations: [
        {
          id: 'm-snap-1', // same id, now pruned from applied_mutations!
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 0,
          sourceEpoch: 1,
          seq: 5,
          measuredSteps: 4500,
          clientUpdatedAt: '2026-07-02T12:00:00.000Z',
        },
      ],
    });
    assert.deepEqual(replayRes.appliedMutationIds, ['m-snap-1']);
    assert.equal(replayRes.serverRev, revBeforeReplay, 'pruned duplicate snapshot did not bump rev');

    // 3. Confirmed clear preserves Sleep fields and bumps generation; late old-gen snapshot is dropped
    const clearRes = await postSync(srv.baseUrl, {
      clientId: 'desktop',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-clear-1',
          type: 'move.clear',
          dateKey: '2026-07-02',
          baseEditRev: 0,
          generation: 0,
          clientUpdatedAt: '2026-07-02T15:00:00.000Z',
        },
      ],
    });
    const clearedEntry = clearRes.changes.entries.find((e) => e.dateKey === '2026-07-02');
    const clearedDay = clearRes.changes.moveDays.find((d) => d.dateKey === '2026-07-02');
    assert.deepEqual(clearedEntry.data, { wake: '07:00', bedtime: '23:05' });
    assert.equal(clearedDay.generation, 1);
    assert.equal(clearedDay.hasExplicitValue, false);

    // Prune again and deliver a late old-generation snapshot with a brand new mutation id
    srv.app.repo.pruneOldMutations(0, new Date(Date.now() + 86400_000));
    const lateSnapRes = await postSync(srv.baseUrl, {
      clientId: 'phone-old',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-late-snap',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 0,
          sourceEpoch: 1,
          seq: 6,
          measuredSteps: 4800,
          clientUpdatedAt: '2026-07-02T15:05:00.000Z',
        },
      ],
    });
    assert.deepEqual(lateSnapRes.appliedMutationIds, ['m-late-snap']);
    assert.equal(lateSnapRes.changes.entries.find((e) => e.dateKey === '2026-07-02').data.steps, undefined);

    // 4. Resume on generation 1, then transfer to phone-new (epoch 2), then test competing manual edit conflict
    await postSync(srv.baseUrl, {
      clientId: 'phone-old',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-resume',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 1,
          sourceEpoch: 1,
          seq: 1,
          measuredSteps: 3500,
          clientUpdatedAt: '2026-07-02T16:00:00.000Z',
        },
        {
          id: 'm-transfer-2',
          type: 'move.transfer',
          installationId: 'phone-new',
          deviceLabel: 'New Phone',
          expectedEpoch: 1,
          clientUpdatedAt: '2026-07-02T17:00:00.000Z',
        },
      ],
    });

    const postTransfer = await postSync(srv.baseUrl, {
      clientId: 'phone-new',
      lastSyncedRev: 0,
      mutations: [
        // Stale old-epoch snapshot ignored
        {
          id: 'm-old-epoch',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 1,
          sourceEpoch: 1,
          seq: 2,
          measuredSteps: 3900,
          clientUpdatedAt: '2026-07-02T17:05:00.000Z',
        },
        // New-epoch snapshot adds onto frozen priorMeasured (3500 + 420 = 3920)
        {
          id: 'm-new-epoch',
          type: 'move.snapshot',
          dateKey: '2026-07-02',
          generation: 1,
          sourceEpoch: 2,
          seq: 1,
          measuredSteps: 420,
          clientUpdatedAt: '2026-07-02T17:10:00.000Z',
        },
        // Competing transfer with stale expectedEpoch=1 returns structured conflict
        {
          id: 'm-bad-transfer',
          type: 'move.transfer',
          installationId: 'phone-third',
          expectedEpoch: 1,
          clientUpdatedAt: '2026-07-02T17:12:00.000Z',
        },
      ],
    });
    assert.equal(postTransfer.moveSource.countingEpoch, 2);
    assert.equal(postTransfer.changes.entries.find((e) => e.dateKey === '2026-07-02').data.steps, 3920);
    assert.equal(postTransfer.rejectedMutations.length, 1);
    assert.equal(postTransfer.rejectedMutations[0].id, 'm-bad-transfer');
    assert.equal(postTransfer.rejectedMutations[0].conflict, true);
    assert.equal(postTransfer.rejectedMutations[0].reason, 'epoch_mismatch');
    assert.equal(postTransfer.rejectedMutations[0].currentEpoch, 2);

    // Competing manual edit conflict on editRev
    const curDay = postTransfer.changes.moveDays.find((d) => d.dateKey === '2026-07-02');
    const conflictRes = await postSync(srv.baseUrl, {
      clientId: 'desktop-a',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-edit-a',
          type: 'move.correct',
          dateKey: '2026-07-02',
          desiredSteps: 4100,
          observedMeasured: 3920,
          sourceEpoch: 2,
          baseEditRev: curDay.editRev,
          generation: 1,
          clientUpdatedAt: '2026-07-02T18:00:00.000Z',
        },
        {
          id: 'm-edit-b',
          type: 'move.correct',
          dateKey: '2026-07-02',
          desiredSteps: 3800,
          observedMeasured: 3920,
          sourceEpoch: 2,
          baseEditRev: curDay.editRev, // stale now that m-edit-a succeeded!
          generation: 1,
          clientUpdatedAt: '2026-07-02T18:01:00.000Z',
        },
      ],
    });
    assert.deepEqual(conflictRes.appliedMutationIds, ['m-edit-a']);
    assert.equal(conflictRes.rejectedMutations.length, 1);
    assert.equal(conflictRes.rejectedMutations[0].id, 'm-edit-b');
    assert.equal(conflictRes.rejectedMutations[0].conflict, true);
    assert.equal(conflictRes.rejectedMutations[0].reason, 'edit_rev_conflict');
    assert.equal(conflictRes.rejectedMutations[0].serverState.publicSteps, 4100);
  } finally {
    await srv.cleanup();
  }
});

test('processSync savepoint rolls back a partially written mutation on mid-mutation error', () => {
  const db = openDatabase(':memory:');
  try {
    const repo = createRepository(db);
    // Simulate a failure partway through a grouped mutation (e.g. entries written, then unexpected crash before return)
    const flakyRepo = {
      ...repo,
      applyMoveCorrection(op) {
        // Write to entries directly inside the active savepoint, then throw before updating move_days
        repo.patchEntryFields(op.dateKey, { steps: 99999 }, op.clientUpdatedAt);
        throw new Error('simulated mid-mutation disk fault');
      },
    };

    const res = processSync(flakyRepo, {
      clientId: 'c1',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-good-before',
          type: 'entry.patch',
          dateKey: '2026-07-08',
          fields: { steps: 1000 },
          clientUpdatedAt: '2026-07-08T10:00:00.000Z',
        },
        {
          id: 'm-flaky',
          type: 'move.correct',
          dateKey: '2026-07-08',
          desiredSteps: 2000,
          observedMeasured: 0,
          sourceEpoch: 0,
          baseEditRev: 0,
          generation: 0,
          clientUpdatedAt: '2026-07-08T10:05:00.000Z',
        },
        {
          id: 'm-good-after',
          type: 'entry.patch',
          dateKey: '2026-07-09',
          fields: { wake: '07:00' },
          clientUpdatedAt: '2026-07-09T07:05:00.000Z',
        },
      ],
    });

    assert.deepEqual(res.appliedMutationIds, ['m-good-before', 'm-good-after']);
    assert.deepEqual(res.rejectedMutations, [{ id: 'm-flaky', error: 'Internal server error' }]);
    // Savepoint rolled back the partial 99999 write completely!
    assert.equal(repo.getEntry('2026-07-08')?.data.steps, 1000);
    assert.equal(repo.getEntry('2026-07-09')?.data.wake, '07:00');
    assert.equal(repo.hasMutation('m-flaky'), false);
  } finally {
    db.close();
  }
});

test('legacy REST PATCH/DELETE and merge/replace imports reconcile tracked move_days atomically', async () => {
  const srv = await startTestServer();
  try {
    // Activate counting + record tracked day 2026-07-10 with Sleep + 4,000 measured steps
    await postSync(srv.baseUrl, {
      clientId: 'phone-1',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'm-tr',
          type: 'move.transfer',
          installationId: 'phone-1',
          expectedEpoch: 0,
          clientUpdatedAt: '2026-07-10T07:00:00.000Z',
        },
        {
          id: 'm-sleep',
          type: 'entry.patch',
          dateKey: '2026-07-10',
          fields: { wake: '06:50' },
          clientUpdatedAt: '2026-07-10T07:05:00.000Z',
        },
        {
          id: 'm-snap',
          type: 'move.snapshot',
          dateKey: '2026-07-10',
          generation: 0,
          sourceEpoch: 1,
          seq: 1,
          measuredSteps: 4000,
          clientUpdatedAt: '2026-07-10T12:00:00.000Z',
        },
      ],
    });

    // Legacy PATCH /api/v1/entries/2026-07-10 sets steps=5200 -> adjustment becomes +1200, measured stays 4000
    const patchRes = await fetch(`${srv.baseUrl}/api/v1/entries/2026-07-10`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { steps: 5200 }, clientUpdatedAt: '2026-07-10T13:00:00.000Z' }),
    });
    assert.equal(patchRes.status, 200);
    const dayAfterPatch = srv.app.repo.getMoveDay('2026-07-10');
    assert.equal(dayAfterPatch?.currentMeasured, 4000);
    assert.equal(dayAfterPatch?.adjustment, 1200);
    assert.equal(dayAfterPatch?.editRev, 1);

    // Stale legacy PATCH is still ignored by field-level LWW
    const stalePatch = await (
      await fetch(`${srv.baseUrl}/api/v1/entries/2026-07-10`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { steps: 100 }, clientUpdatedAt: '2026-07-10T12:30:00.000Z' }),
      })
    ).json();
    assert.equal(stalePatch.changed, false);
    assert.equal(srv.app.repo.getEntry('2026-07-10')?.data.steps, 5200);

    // Legacy DELETE ?category=move preserves Sleep and bumps generation to suppress late snapshots
    const delRes = await fetch(
      `${srv.baseUrl}/api/v1/entries/2026-07-10?category=move&clientUpdatedAt=2026-07-10T14:00:00.000Z`,
      { method: 'DELETE' },
    );
    assert.equal(delRes.status, 200);
    assert.deepEqual(srv.app.repo.getEntry('2026-07-10')?.data, { wake: '06:50' });
    const dayAfterDel = srv.app.repo.getMoveDay('2026-07-10');
    assert.equal(dayAfterDel?.generation, 1);
    assert.equal(dayAfterDel?.hasExplicitValue, false);

    // Replace import reconciles tracked move_days via generation bump and creates companion .db.gz backup
    const replaceRes = await (
      await fetch(`${srv.baseUrl}/api/v1/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'replace',
          document: { entries: { '2026-07-10': { steps: 2500, wake: '07:15' } } },
        }),
      })
    ).json();
    assert.match(replaceRes.backup, /^pre-import-.+\.json$/);
    const companionGz = replaceRes.backup.replace(/\.json$/, '.db.gz');
    assert.equal(fs.existsSync(path.join(srv.app.config.backupDir, companionGz)), true);
    const dayAfterReplace = srv.app.repo.getMoveDay('2026-07-10');
    assert.equal(dayAfterReplace?.generation, 2);
    assert.equal(dayAfterReplace?.currentMeasured, 0);
    assert.equal(dayAfterReplace?.adjustment, 2500);
    assert.equal(srv.app.repo.getEntry('2026-07-10')?.data.steps, 2500);
  } finally {
    await srv.cleanup();
  }
});

test('daily .db.gz snapshot rotates alongside daily JSON and restores all tables with full fidelity', () => {
  const dir = makeTempDir('lifestyle-db-gz-');
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const backupDir = path.join(dir, 'backups');
    const db = openDatabase(dbFile, { backupDir });
    const repo = createRepository(db);

    repo.patchSettings({ profile: { name: 'Alex' } }, '2026-07-11T08:00:00.000Z');
    repo.patchEntryFields('2026-07-11', { wake: '07:00', bedtime: '23:00' }, '2026-07-11T08:05:00.000Z');
    repo.applyMoveTransfer({
      installationId: 'phone-a',
      deviceLabel: 'Galaxy Tab',
      expectedEpoch: 0,
      clientUpdatedAt: '2026-07-11T08:10:00.000Z',
    });
    repo.applyMoveSnapshot({
      dateKey: '2026-07-11',
      generation: 0,
      sourceEpoch: 1,
      seq: 1,
      measuredSteps: 6120,
      coverage: { kind: 'complete', tz: 'UTC' },
      clientUpdatedAt: '2026-07-11T19:00:00.000Z',
    });
    repo.recordMutation('mut-keep-1', 'phone-a', '2026-07-11T19:00:00.000Z');

    // Run daily backups across 3 days with keepBackups = 2
    backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-07-11T20:00:00.000Z') });
    backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-07-12T20:00:00.000Z') });
    backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-07-13T20:00:00.000Z') });

    const jsonFiles = fs
      .readdirSync(backupDir)
      .filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort();
    const gzFiles = fs
      .readdirSync(backupDir)
      .filter((f) => /^lifestyle-\d{4}-\d{2}-\d{2}\.db\.gz$/.test(f))
      .sort();
    assert.deepEqual(jsonFiles, ['data-2026-07-12.json', 'data-2026-07-13.json']);
    assert.deepEqual(gzFiles, ['lifestyle-2026-07-12.db.gz', 'lifestyle-2026-07-13.db.gz']);

    const expectedRev = repo.getCurrentRev();
    db.close();

    // Restore the latest .db.gz snapshot to a fresh file and verify every table
    const restoredPath = path.join(dir, 'restored.db');
    restoreCompressedDbSnapshot(path.join(backupDir, 'lifestyle-2026-07-13.db.gz'), restoredPath);
    const restoredDb = openDatabase(restoredPath);
    try {
      const restoredRepo = createRepository(restoredDb);
      assert.equal(restoredRepo.getCurrentRev(), expectedRev);
      assert.deepEqual(restoredRepo.getEntry('2026-07-11')?.data, {
        wake: '07:00',
        bedtime: '23:00',
        steps: 6120,
      });
      assert.deepEqual(restoredRepo.getFullSettingsObject(), { profile: { name: 'Alex' } });
      assert.equal(restoredRepo.getMoveSource().installationId, 'phone-a');
      assert.equal(restoredRepo.getMoveSource().countingEpoch, 1);
      assert.equal(restoredRepo.getMoveDay('2026-07-11')?.currentMeasured, 6120);
      assert.deepEqual(restoredRepo.getMoveDay('2026-07-11')?.coverage, { kind: 'complete', tz: 'UTC' });
      assert.equal(restoredRepo.hasMutation('mut-keep-1'), true);
    } finally {
      restoredDb.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
