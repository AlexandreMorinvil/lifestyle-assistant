// Phase B2 client integration tests: capability gating & upgrade backfill, outbox coalescing & correction ordering
// (canonical 5,080 sequence), durable native handoff & crash replay, recoverable conflicts, backend isolation,
// Sleep reminder decoupling, and read/edit-only browser adapter behavior.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openLocalDb } from '../../public/js/db.js';
import { createSyncStore, coalesceSnapshotIntoOutbox } from '../../public/js/sync.js';
import * as PedometerBridge from '../../public/js/pedometer-bridge.js';
import { createFakePedometerPlugin } from './fake-pedometer-bridge.mjs';
import { jsonRequest, startTestServer } from '../helpers/server.mjs';

const realFetch = globalThis.fetch;

const net = {
  offline: false,
  /** When true, intercepts /api/v1/sync to simulate a pre-Phase-B server lacking Move capabilities. */
  simulateOlderServer: false,
  syncCalls: [],
};

/** @type {Map<string, string>} */
let storage;
/** @type {Awaited<ReturnType<typeof startTestServer>>} */
let srv;
/** @type {ReturnType<typeof createSyncStore>[]} */
let stores;

function makeWindowStub() {
  return {
    addEventListener: () => {},
    removeEventListener: () => {},
    Capacitor: {
      isNativePlatform: () => false,
      Plugins: {},
    },
  };
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  storage = new Map();
  globalThis.localStorage = /** @type {Storage} */ ({
    getItem: (k) => (storage.has(k) ? /** @type {string} */ (storage.get(k)) : null),
    setItem: (k, v) => void storage.set(k, String(v)),
    removeItem: (k) => void storage.delete(k),
  });
  Object.assign(net, { offline: false, simulateOlderServer: false, syncCalls: [] });

  globalThis.fetch = async (input, init) => {
    if (net.offline) throw new TypeError('fetch failed');
    const url = String(input);
    const isSync = url.endsWith('/api/v1/sync') && init?.method === 'POST';

    if (isSync) {
      const body = JSON.parse(String(init.body || '{}'));
      net.syncCalls.push(body);

      if (net.simulateOlderServer) {
        const legacyMutations = [];
        const rejectedMove = [];
        for (const m of body.mutations || []) {
          if (String(m.type || '').startsWith('move.')) {
            rejectedMove.push({ id: m.id, error: `Unknown mutation type: ${m.type}` });
          } else {
            legacyMutations.push(m);
          }
        }
        const proxied = await realFetch(input, {
          ...init,
          body: JSON.stringify({ ...body, mutations: legacyMutations }),
        });
        const data = await proxied.json();
        const olderResponse = {
          serverRev: data.serverRev,
          appliedMutationIds: data.appliedMutationIds,
          rejectedMutations: [...(data.rejectedMutations || []), ...rejectedMove],
          changes: {
            entries: data.changes?.entries || [],
            settings: data.changes?.settings || [],
          },
        };
        return new Response(JSON.stringify(olderResponse), {
          status: proxied.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return realFetch(input, init);
  };

  srv = await startTestServer();
  storage.set('la.serverUrl', srv.baseUrl);
  storage.set('la.clientId', 'phone-a');
  stores = [];
});

afterEach(async () => {
  for (const store of stores) store.destroy();
  globalThis.fetch = realFetch;
  // @ts-ignore
  delete globalThis.window;
  // @ts-ignore
  delete globalThis.document;
  await srv.cleanup();
});

async function openStore() {
  const store = createSyncStore();
  stores.push(store);
  await store.init();
  return store;
}

async function waitFor(check, message, timeoutMs = 3000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const settled = (store) => () => store.getStatus().status === 'synced' && store.getStatus().pendingCount === 0;

async function serverEntry(dateKey, baseUrl = srv.baseUrl) {
  const res = await realFetch(`${baseUrl}/api/v1/entries/${dateKey}`);
  return res.status === 200 ? (await res.json()).data : null;
}

// ---------------- Capability gating & older-server protection ----------------

test('older server lacking moveDays keeps Move mutations locally, continues Sleep sync, and auto-backfills on upgrade', async () => {
  net.simulateOlderServer = true;
  const store = await openStore();
  assert.deepEqual(store.getServerCapabilities(), { moveDays: false, moveTransfer: false, precision: false });

  // Queue both a Sleep edit and a Move transfer + snapshot while connected to the older server.
  await store.commitEntries({ '2026-06-10': { bedtime: '23:10' } });
  await store.commitMoveTransfer({ installationId: 'phone-a', deviceLabel: 'Tab S7+', expectedEpoch: 0 });
  await store.commitMoveSnapshot({
    dateKey: '2026-06-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 1,
    measuredSteps: 2400,
  });

  await store.syncNow();

  // Sleep synced cleanly, while Move mutations stayed durably local.
  assert.deepEqual(await serverEntry('2026-06-10'), { bedtime: '23:10' });
  const st = store.getStatus();
  assert.equal(st.status, 'synced');
  assert.equal(st.waitingForServerUpdate, true);
  assert.equal(st.deferredMoveCount, 2);
  assert.equal(st.pendingCount, 2);
  assert.match(st.lastError ?? '', /Waiting for server update/);
  assert.equal(store.doc.entries['2026-06-10'].steps, 2400, 'optimistic local steps remain visible');

  // Verify deferred Move mutations were NOT sent on the sync batch once capabilities were known.
  const lastLegacyBatch = net.syncCalls[net.syncCalls.length - 1];
  assert.equal(
    (lastLegacyBatch.mutations || []).some((m) => String(m.type).startsWith('move.')),
    false,
  );

  // Another device writes an existing tracked day on the upgraded server before this client notices.
  net.simulateOlderServer = false;
  await realFetch(
    `${srv.baseUrl}/api/v1/sync`,
    jsonRequest('POST', {
      clientId: 'desktop-other',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'pre-existing-correct',
          type: 'move.correct',
          dateKey: '2026-06-09',
          desiredSteps: 7500,
          observedMeasured: 0,
          sourceEpoch: 0,
          baseEditRev: 0,
          generation: 0,
          clientUpdatedAt: '2026-06-09T20:00:00.000Z',
        },
      ],
    }),
  );

  // Server has now upgraded to advertise moveDays + moveTransfer: one syncNow() detects upgrade, backfills, & flushes!
  assert.equal(await store.syncNow(), true);
  assert.equal(store.getStatus().waitingForServerUpdate, false);
  assert.equal(store.getStatus().pendingCount, 0);
  assert.deepEqual(store.getServerCapabilities(), { moveDays: true, moveTransfer: true, precision: true });
  assert.deepEqual(await serverEntry('2026-06-10'), { bedtime: '23:10', steps: 2400 });
  assert.equal(store.getMoveDay('2026-06-10')?.currentMeasured, 2400);
  assert.equal(store.getMoveDay('2026-06-09')?.adjustment, 7500, 'existing server Move days backfilled after upgrade');
});

test('first contact with an older server retains Move mutations rejected as Unknown mutation type', async () => {
  net.offline = true;
  const store = await openStore();
  assert.equal(store.getServerCapabilities(), null);

  await store.commitEntries({ '2026-06-11': { wake: '07:15' } });
  await store.commitMoveSnapshot({
    dateKey: '2026-06-11',
    generation: 0,
    sourceEpoch: 1,
    seq: 1,
    measuredSteps: 900,
  });

  net.offline = false;
  net.simulateOlderServer = true;
  await store.syncNow();

  assert.deepEqual(await serverEntry('2026-06-11'), { wake: '07:15' });
  assert.equal(store.getStatus().waitingForServerUpdate, true);
  assert.equal(store.getStatus().deferredMoveCount, 1);
  assert.equal(store.getStatus().pendingCount, 1);
});

// ---------------- Outbox coalescing + canonical 5,080 correction sequence ----------------

test('outbox coalesces consecutive move.snapshot mutations without reordering move.correct and reaches 5,080', async () => {
  const store = await openStore();
  // Seed manual 3,200 steps and claim counting epoch 1.
  await store.commitEntries({ '2026-06-10': { steps: 3200 } });
  await store.commitMoveTransfer({ installationId: 'phone-a', deviceLabel: 'Phone A', expectedEpoch: 0 });
  await waitFor(settled(store), 'initial manual day + transfer did not sync');

  // Go offline and accumulate 5 consecutive step snapshots up to 2,000 measured steps.
  net.offline = true;
  for (const [seq, measuredSteps] of [
    [1, 500],
    [2, 1000],
    [3, 1400],
    [4, 1800],
    [5, 2000],
  ]) {
    await store.commitMoveSnapshot(
      { dateKey: '2026-06-10', generation: 0, sourceEpoch: 1, seq, measuredSteps },
      { schedule: false },
    );
  }

  let snap = await (await openLocalDb()).loadSnapshot({ backendKey: store.getBackendKey() });
  assert.equal(snap.outbox.length, 1, '5 consecutive snapshots coalesce into 1 outbox mutation');
  assert.equal(snap.outbox[0].measuredSteps, 2000);
  assert.equal(snap.outbox[0].seq, 5);
  assert.equal(store.doc.entries['2026-06-10'].steps, 5200);

  // Apply manual correction to 5,000 against observed 2,000.
  await store.commitMoveCorrection({
    dateKey: '2026-06-10',
    desiredSteps: 5000,
    observedMeasured: 2000,
  });
  assert.equal(store.doc.entries['2026-06-10'].steps, 5000);

  // Two more sensor snapshots arrive after the correction (+30, +50 => 2,080).
  // They must NOT cross the move.correct barrier, but DO coalesce with each other.
  await store.commitMoveSnapshot(
    { dateKey: '2026-06-10', generation: 0, sourceEpoch: 1, seq: 6, measuredSteps: 2030 },
    { schedule: false },
  );
  await store.commitMoveSnapshot(
    { dateKey: '2026-06-10', generation: 0, sourceEpoch: 1, seq: 7, measuredSteps: 2080 },
    { schedule: false },
  );

  snap = await (await openLocalDb()).loadSnapshot({ backendKey: store.getBackendKey() });
  assert.deepEqual(
    snap.outbox.map((m) => m.type),
    ['move.snapshot', 'move.correct', 'move.snapshot'],
    'snapshots coalesce on each side of move.correct without reordering it',
  );
  assert.equal(snap.outbox[0].measuredSteps, 2000);
  assert.equal(snap.outbox[2].measuredSteps, 2080);
  assert.equal(store.doc.entries['2026-06-10'].steps, 5080);

  // Reconnect and sync to the real server: final total matches 5,080 on both client and server.
  net.offline = false;
  assert.equal(await store.syncNow(), true);
  assert.equal(store.getStatus().pendingCount, 0);
  assert.equal(store.doc.entries['2026-06-10'].steps, 5080);
  assert.deepEqual(await serverEntry('2026-06-10'), { steps: 5080 });
  assert.equal(store.getMoveDay('2026-06-10')?.currentMeasured, 2080);
  assert.equal(store.getMoveDay('2026-06-10')?.adjustment, 3000);
});

test('coalesceSnapshotIntoOutbox never replaces an in-flight snapshot and skips duplicate/older seqs', () => {
  const existing = {
    id: 's1',
    type: 'move.snapshot',
    dateKey: '2026-06-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 4,
    measuredSteps: 1000,
    createdAt: 10,
  };
  const dup = coalesceSnapshotIntoOutbox([existing], { ...existing, id: 's2', seq: 4, measuredSteps: 1000 }, new Set());
  assert.equal(dup.action, 'noop');

  const inFlight = coalesceSnapshotIntoOutbox(
    [existing],
    { ...existing, id: 's3', seq: 5, measuredSteps: 1200 },
    new Set(['s1']),
  );
  assert.equal(inFlight.action, 'append', 'in-flight snapshot is never mutated or replaced');
});

// ---------------- Durable native handoff & crash replay ----------------

test('durable native handoff persists into IndexedDB before acking native and replays idempotently after crash', async () => {
  globalThis.window = /** @type {any} */ (makeWindowStub());
  globalThis.document = /** @type {any} */ ({ addEventListener: () => {}, visibilityState: 'visible' });

  const fake = createFakePedometerPlugin({ installationId: 'phone-a', todayDateKey: '2026-06-10' });
  fake.installOnWindow(globalThis.window);

  const store = await openStore();
  await store.commitMoveTransfer({ installationId: 'phone-a', expectedEpoch: 0 });
  await waitFor(settled(store), 'transfer did not sync');

  const enabled = await PedometerBridge.enableCounting({ countingEpoch: 1, installationId: 'phone-a', strideCm: 78 });
  assert.equal(enabled.ok, true);
  assert.equal(fake.getStepLengthCm(), 78);

  // Stay offline and generate two native snapshots; simulate crash right before ack!
  net.offline = true;
  fake.emitSteps({ dateKey: '2026-06-10', stepsDelta: 1200, deliverLive: false });
  fake.emitSteps({ dateKey: '2026-06-10', stepsDelta: 800, deliverLive: false });
  fake.simulateCrashBeforeAck(1);

  await assert.rejects(
    () => PedometerBridge.handoffPendingSnapshots(store, { schedule: false }),
    /Simulated crash before native acknowledgement/,
  );

  // Even though ack threw, IndexedDB ALREADY durably holds the coalesced snapshot (2,000) and native still holds its buffer.
  assert.equal(fake.getPendingSnapshots().length, 2, 'native kept unacked snapshots');
  assert.equal(store.doc.entries['2026-06-10'].steps, 2000, 'client persisted snapshot before acking native');

  // Simulate full app reload after crash, then run handoff again.
  store.destroy();
  const reloaded = await openStore();
  assert.equal(reloaded.doc.entries['2026-06-10'].steps, 2000);
  assert.equal(reloaded.getStatus().pendingCount, 1);

  const second = await PedometerBridge.handoffPendingSnapshots(reloaded, { schedule: false });
  assert.equal(second.drained, 2);
  assert.equal(second.committed, 0, 'replayed snapshots were idempotent no-ops');
  assert.equal(fake.getPendingSnapshots().length, 0, 'native queue is now cleanly acknowledged');
  assert.equal(reloaded.getStatus().pendingCount, 1, 'no duplicate outbox mutations created');

  // Reconnect and sync online: exact 2,000 steps land on the server.
  net.offline = false;
  assert.equal(await reloaded.syncNow(), true);
  assert.deepEqual(await serverEntry('2026-06-10'), { steps: 2000 });

  // Verify deferPrecisionRefresh flag forwards through handoffPendingSnapshots -> onMoveChange
  const observed = [];
  reloaded.onMoveChange((ev) => observed.push(ev));
  fake.emitSteps({ dateKey: '2026-06-10', stepsDelta: 7, deliverLive: false });
  const deferredRes = await PedometerBridge.handoffPendingSnapshots(reloaded, {
    schedule: false,
    deferPrecisionRefresh: true,
  });
  assert.equal(deferredRes.committed, 1);
  assert.equal(observed.at(-1)?.deferPrecisionRefresh, true);
});

// ---------------- Recoverable conflicts, day clear, and phone transfer ----------------

test('competing manual edits produce a recoverable move_conflict outside the retry loop and support resolution', async () => {
  const store = await openStore();
  await store.commitMoveTransfer({ installationId: 'phone-a', expectedEpoch: 0 });
  await store.commitMoveSnapshot({
    dateKey: '2026-06-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 1,
    measuredSteps: 2000,
  });
  await waitFor(settled(store), 'baseline snapshot did not sync');

  // Another device edits the day first on the server (editRev 0 -> 1).
  const otherRes = await realFetch(
    `${srv.baseUrl}/api/v1/sync`,
    jsonRequest('POST', {
      clientId: 'desktop-b',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'desktop-edit-1',
          type: 'move.correct',
          dateKey: '2026-06-10',
          desiredSteps: 4500,
          observedMeasured: 2000,
          sourceEpoch: 1,
          baseEditRev: 0,
          generation: 0,
          clientUpdatedAt: '2026-06-10T15:00:00.000Z',
        },
      ],
    }),
  );
  assert.equal(otherRes.status, 200);

  // This device still thinks baseEditRev === 0 and edits offline to 5,000.
  net.offline = true;
  await store.commitMoveCorrection({
    dateKey: '2026-06-10',
    desiredSteps: 5000,
    observedMeasured: 2000,
    sourceEpoch: 1,
    baseEditRev: 0,
    generation: 0,
  });

  const moveEvents = [];
  store.onMoveChange((ev) => moveEvents.push(ev));

  net.offline = false;
  assert.equal(await store.syncNow(), true);

  // Outbox is empty (not stuck retrying!), server state (4,500) is in viewDoc, and conflict is saved durably.
  assert.equal(store.getStatus().pendingCount, 0);
  assert.equal(store.getStatus().conflictCount, 1);
  assert.equal(store.doc.entries['2026-06-10'].steps, 4500);
  const conflicts = store.getMoveConflicts();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].reason, 'edit_rev_conflict');
  assert.equal(conflicts[0].serverState?.publicSteps, 4500);
  assert.ok(moveEvents.some((e) => e.reason === 'conflict' && e.conflictsChanged));

  // Resolve by applying my edit against the refreshed editRev (1 -> 2).
  assert.equal(await store.resolveMoveConflict(conflicts[0].id, 'apply_mine'), true);
  await waitFor(settled(store), 'resolved edit did not sync');
  assert.equal(store.getStatus().conflictCount, 0);
  assert.deepEqual(await serverEntry('2026-06-10'), { steps: 5000 });
});

test('move.clear preserves Sleep fields on the same date and bumps generation to suppress stale snapshots', async () => {
  const store = await openStore();
  await store.commitEntries({ '2026-06-10': { bedtime: '23:00', wake: '07:00' } });
  await store.commitMoveTransfer({ installationId: 'phone-a', expectedEpoch: 0 });
  await store.commitMoveSnapshot({
    dateKey: '2026-06-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 1,
    measuredSteps: 3000,
  });
  await waitFor(settled(store), 'initial data not synced');

  await store.commitMoveClear({ dateKey: '2026-06-10' });
  await waitFor(settled(store), 'clear did not sync');
  assert.deepEqual(store.doc.entries['2026-06-10'], { bedtime: '23:00', wake: '07:00' });
  assert.equal(store.getMoveDay('2026-06-10')?.generation, 1);

  // Late snapshot with stale generation 0 is ignored on client & server.
  const res = await store.commitMoveSnapshot({
    dateKey: '2026-06-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 2,
    measuredSteps: 3500,
  });
  assert.equal(res.committed, 0);
  assert.equal(store.doc.entries['2026-06-10'].steps, undefined);
});

// ---------------- Backend isolation ----------------

test('switching backend URL stops uploads immediately and isolates Move and Sleep outboxes per server', async () => {
  const store = await openStore();
  await store.commitMoveTransfer({ installationId: 'phone-a', expectedEpoch: 0 });
  await waitFor(settled(store), 'server A transfer did not sync');

  const serverB = await startTestServer();
  try {
    net.offline = true;
    await store.commitEntries({ '2026-06-12': { bedtime: '22:45' } });
    await store.commitMoveSnapshot(
      { dateKey: '2026-06-12', generation: 0, sourceEpoch: 1, seq: 1, measuredSteps: 1600 },
      { schedule: false },
    );
    assert.equal(store.getStatus().pendingCount, 2);

    // Switch to Server B while coming back online: Server A's queued Sleep & Move mutations MUST NOT upload to Server B.
    net.offline = false;
    await store.updateConnection({ serverUrl: serverB.baseUrl, apiToken: '' });
    assert.equal(store.getBackendKey(), serverB.baseUrl.toLowerCase());
    assert.equal(store.getStatus().pendingCount, 0);
    assert.equal(await serverEntry('2026-06-12', serverB.baseUrl), null);
    assert.equal(store.getMoveDay('2026-06-12'), null);

    // Switch back to Server A: Server A's isolated queue resumes and syncs cleanly to Server A.
    await store.updateConnection({ serverUrl: srv.baseUrl, apiToken: '' });
    await waitFor(settled(store), 'server A queue did not sync on return');
    assert.deepEqual(await serverEntry('2026-06-12', srv.baseUrl), { bedtime: '22:45', steps: 1600 });
  } finally {
    await serverB.cleanup();
  }
});

// ---------------- Sleep reminder decoupling ----------------

test('Move step ticks and Move goal edits never reschedule Android Sleep reminders', async () => {
  let sleepSyncCalls = 0;
  globalThis.window = /** @type {any} */ ({
    addEventListener: () => {},
    removeEventListener: () => {},
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        SleepReminder: {
          async syncConfig() {
            sleepSyncCalls += 1;
            return { notificationsGranted: true };
          },
        },
      },
    },
  });
  globalThis.document = /** @type {any} */ ({ addEventListener: () => {}, visibilityState: 'visible' });

  const data = await import('../../public/js/core/data.js');
  data.resetSleepReminderSignature();
  await data.load();
  stores.push(data.store);

  assert.equal(sleepSyncCalls, 1, 'initial load schedules Sleep reminders once');

  const liveUpdates = [];
  const unsub = data.onMoveLiveUpdate((ev) => liveUpdates.push(ev));

  // Multiple Move ticks, a Move correction, and a Move step-goal edit must NOT trigger Sleep reminder sync.
  await data.transferMoveSource({ installationId: 'phone-a', expectedEpoch: 0 });
  await data.saveMoveSnapshot(
    { dateKey: '2026-06-10', generation: 0, sourceEpoch: 1, seq: 1, measuredSteps: 400 },
    { schedule: false },
  );
  await data.saveMoveSnapshot(
    { dateKey: '2026-06-10', generation: 0, sourceEpoch: 1, seq: 2, measuredSteps: 850 },
    { schedule: false },
  );
  await data.saveMoveCorrection({ dateKey: '2026-06-10', desiredSteps: 1000, observedMeasured: 850 });
  await data.saveSettings({ objectives: { steps: { goal: 9000 } } });
  data.refreshStateFromStore();

  assert.equal(sleepSyncCalls, 1, 'Move ticks, corrections, and Move goals never invoke SleepReminder.syncConfig');
  assert.ok(liveUpdates.length >= 3, 'scoped Move live update subscribers received Move updates');
  unsub();

  // Changing an actual Sleep field (bedtime on today) DOES reschedule Sleep reminders.
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  await data.saveEntries({ [todayKey]: { bedtime: '23:05' } });
  assert.equal(sleepSyncCalls, 2, 'Sleep entry edit triggers SleepReminder.syncConfig');
});

// ---------------- Browser read/edit-only adapter ----------------

test('pedometer-bridge returns read/edit-only non-counting results in regular browsers', async () => {
  assert.equal(PedometerBridge.isPedometerSupported(), false);
  const caps = await PedometerBridge.getCapabilities();
  assert.equal(caps.supported, false);
  assert.equal(caps.recommendedMode, 'none');

  const status = await PedometerBridge.getStatus();
  assert.equal(status.supported, false);
  assert.equal(status.running, false);

  const perms = await PedometerBridge.getPermissionsStatus();
  assert.equal(perms.supported, false);
  assert.equal(perms.activityRecognition, 'unavailable');

  assert.deepEqual(await PedometerBridge.enableCounting(), { ok: false, running: false, reason: 'unsupported' });
  assert.deepEqual(await PedometerBridge.pauseCounting(), { ok: false, paused: false, reason: 'unsupported' });
  assert.deepEqual(await PedometerBridge.resumeCounting(), { ok: false, running: false, reason: 'unsupported' });
  assert.deepEqual(await PedometerBridge.disableCounting(), { ok: false, enabled: false, reason: 'unsupported' });
  assert.deepEqual(await PedometerBridge.drainPendingSnapshots(), { snapshots: [], latestSeq: 0 });
  assert.deepEqual(await PedometerBridge.acknowledgeSnapshots({ upToSeq: 1 }), { ok: false });
  assert.deepEqual(await PedometerBridge.mirrorDayClear({ dateKey: '2026-06-10', generation: 1 }), { ok: false });
  assert.deepEqual(
    await PedometerBridge.mirrorEpochTransfer({
      countingEpoch: 2,
      activeInstallationId: 'other',
      isActivePhone: false,
    }),
    { ok: false },
  );
  assert.deepEqual(await PedometerBridge.setStepLengthCm(76), { ok: false });
  assert.equal(await PedometerBridge.consumePendingAction(), null);

  const unsub1 = PedometerBridge.onStepSnapshot(() => {});
  const unsub2 = PedometerBridge.onTrackingStateChange(() => {});
  const unsub3 = PedometerBridge.onPedometerAction(() => {});
  unsub1();
  unsub2();
  unsub3();
});
