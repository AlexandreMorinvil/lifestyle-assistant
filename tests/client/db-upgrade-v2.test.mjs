// Verifies in-place IndexedDB upgrade from v1 to v2 (preserving entries, settings, meta, and pending Sleep + Move
// outbox mutations), plus full memory-fallback parity for v2 stores and backend isolation.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { DB_NAME, DB_VERSION, computeBackendKey, openLocalDb } from '../../public/js/db.js';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

function createV1Database({ entries = [], settings = [], outbox = [], meta = [] }) {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('entries', { keyPath: 'dateKey' });
      d.createObjectStore('settings', { keyPath: 'section' });
      d.createObjectStore('outbox', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const d = req.result;
      const tx = d.transaction(['entries', 'settings', 'outbox', 'meta'], 'readwrite');
      for (const e of entries) tx.objectStore('entries').put(e);
      for (const s of settings) tx.objectStore('settings').put(s);
      for (const m of outbox) tx.objectStore('outbox').put(m);
      for (const kv of meta) tx.objectStore('meta').put(kv);
      tx.oncomplete = () => {
        d.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

test('upgrades an existing v1 IndexedDB to v2 in place with zero entry, setting, or outbox loss', async () => {
  assert.equal(DB_VERSION, 2);

  await createV1Database({
    entries: [
      { dateKey: '2026-06-08', data: { bedtime: '23:10', wake: '07:00', steps: 6400 }, rev: 4 },
      { dateKey: '2026-06-09', data: { steps: 0 }, rev: 5 },
    ],
    settings: [
      { section: 'profile', value: { name: 'Alex' }, rev: 2 },
      { section: 'objectives', value: { steps: { goal: 8000, strideCm: 76 } }, rev: 3 },
    ],
    outbox: [
      {
        id: 'sleep-mut-1',
        createdAt: 100,
        type: 'entry.patch',
        dateKey: '2026-06-10',
        fields: { bedtime: '22:50' },
        clientUpdatedAt: '2026-06-10T22:50:00.000Z',
      },
      {
        id: 'move-mut-2',
        createdAt: 200,
        type: 'entry.patch',
        dateKey: '2026-06-10',
        fields: { steps: 3200 },
        clientUpdatedAt: '2026-06-10T18:00:00.000Z',
      },
    ],
    meta: [
      { key: 'lastSyncedRev', value: 5 },
      { key: 'lastSyncedAt', value: '2026-06-09T21:00:00.000Z' },
    ],
  });

  const db = await openLocalDb();
  try {
    const snap = await db.loadSnapshot({ backendKey: 'https://server-a.example' });
    assert.deepEqual(snap.entries, {
      '2026-06-08': { bedtime: '23:10', wake: '07:00', steps: 6400 },
      '2026-06-09': { steps: 0 },
    });
    assert.deepEqual(snap.settings, {
      profile: { name: 'Alex' },
      objectives: { steps: { goal: 8000, strideCm: 76 } },
    });
    assert.deepEqual(
      snap.outbox.map((m) => m.id),
      ['sleep-mut-1', 'move-mut-2'],
      'both pending Sleep and Move v1 outbox items survive v2 upgrade in order',
    );
    assert.equal(snap.lastSyncedRev, 5);
    assert.equal(snap.lastSyncedAt, '2026-06-09T21:00:00.000Z');
    assert.deepEqual(snap.moveDays, {});
    assert.deepEqual(snap.moveMeta, {});
    assert.deepEqual(snap.moveConflicts, []);

    // Verify new v2 stores read/write atomically
    await db.saveOutboxBatch({
      removeIds: [],
      put: [
        {
          id: 'snap-1',
          createdAt: 300,
          type: 'move.snapshot',
          dateKey: '2026-06-10',
          generation: 0,
          sourceEpoch: 1,
          seq: 1,
          measuredSteps: 1200,
          backendKey: 'https://server-a.example',
        },
      ],
      moveMetaPatch: { lastNativeHandoffSeq: 1, backendKey: 'https://server-a.example' },
    });

    await db.applySyncResult({
      appliedMutationIds: ['sleep-mut-1', 'move-mut-2'],
      changes: {
        entries: [{ dateKey: '2026-06-10', data: { bedtime: '22:50', steps: 4400 }, rev: 6 }],
        moveDays: [
          {
            dateKey: '2026-06-10',
            generation: 0,
            sourceEpoch: 1,
            lastSeq: 1,
            priorMeasured: 0,
            currentMeasured: 1200,
            adjustment: 3200,
            hasExplicitValue: true,
            editRev: 0,
            coverage: null,
            clearedAt: null,
          },
        ],
      },
      serverRev: 6,
      syncedAt: '2026-06-10T23:00:00.000Z',
      moveSource: { installationId: 'phone-1', countingEpoch: 1, deviceLabel: 'Tab S7+', transferredAt: null },
      capabilities: { moveDays: true, moveTransfer: true },
      conflicts: [
        {
          id: 'conf-1',
          type: 'move.correct',
          dateKey: '2026-06-10',
          reason: 'edit_rev_conflict',
          error: 'Another edit was saved first',
          createdAt: 400,
        },
      ],
    });

    const afterSync = await db.loadSnapshot({ backendKey: 'https://server-a.example' });
    assert.equal(afterSync.moveDays['2026-06-10'].currentMeasured, 1200);
    assert.equal(afterSync.moveMeta.moveSource.countingEpoch, 1);
    assert.equal(afterSync.moveMeta.capabilities.moveDays, true);
    assert.equal(afterSync.moveMeta.lastNativeHandoffSeq, 1);
    assert.equal(afterSync.moveConflicts.length, 1);

    await db.deleteMoveConflict('conf-1');
    const afterDismiss = await db.loadSnapshot({ backendKey: 'https://server-a.example' });
    assert.equal(afterDismiss.moveConflicts.length, 0);

    // Backend isolation tags legacy/previous mutations and clears server-A caches
    await db.isolateBackend('https://server-a.example', 'https://server-b.example');
    const serverBSnap = await db.loadSnapshot({ backendKey: 'https://server-b.example' });
    assert.deepEqual(serverBSnap.entries, {});
    assert.deepEqual(serverBSnap.moveDays, {});
    assert.deepEqual(serverBSnap.outbox, []);
    assert.equal(serverBSnap.lastSyncedRev, 0);
    assert.equal(serverBSnap.moveMeta.backendKey, 'https://server-b.example');

    const serverASnap = await db.loadSnapshot({ backendKey: 'https://server-a.example' });
    assert.deepEqual(
      serverASnap.outbox.map((m) => m.id),
      ['snap-1'],
      'server A outbox remains isolated and recoverable',
    );
  } finally {
    db.close();
  }
});

test('memory fallback matches IndexedDB v2 behavior for Move stores, batches, and backend isolation', async () => {
  const saved = globalThis.indexedDB;
  // @ts-ignore: simulate browser without IndexedDB
  delete globalThis.indexedDB;
  try {
    assert.equal(computeBackendKey('https://Example.TS.NET///', true), 'https://example.ts.net');
    assert.equal(computeBackendKey('', true), '__unconfigured__');
    assert.equal(computeBackendKey('', false), '__same_origin__');

    const db = await openLocalDb();
    await db.saveOutboxBatch({
      removeIds: [],
      put: [{ id: 'm1', createdAt: 1, type: 'move.snapshot', backendKey: '__unconfigured__' }],
      moveMetaPatch: { installationId: 'inst-1', tempKey: 'x' },
    });
    await db.saveMoveMeta({ tempKey: undefined, extra: 42 });

    await db.applySyncResult({
      appliedMutationIds: [],
      changes: {
        entries: [{ dateKey: '2026-06-10', data: { steps: 1000 } }],
        settings: [{ section: 'profile', value: { name: 'Sam' } }],
        moveDays: [{ dateKey: '2026-06-10', currentMeasured: 1000 }],
      },
      serverRev: 2,
      syncedAt: '2026-06-10T10:00:00.000Z',
      moveSource: { installationId: 'inst-1', countingEpoch: 1 },
      capabilities: { moveDays: true, moveTransfer: true },
      conflicts: [{ id: 'c1', createdAt: 10, reason: 'edit_rev_conflict' }],
    });

    let snap = await db.loadSnapshot({ backendKey: '__unconfigured__' });
    assert.equal(snap.moveMeta.extra, 42);
    assert.equal(snap.moveMeta.tempKey, undefined);
    assert.equal(snap.moveConflicts.length, 1);

    await db.deleteMoveConflict('c1');
    await db.isolateBackend('__unconfigured__', 'https://new.example', { adoptUnconfigured: true });
    snap = await db.loadSnapshot({ backendKey: 'https://new.example' });
    assert.deepEqual(
      snap.outbox.map((m) => m.id),
      ['m1'],
      'adoptUnconfigured re-tags unconfigured local mutations to the first backend',
    );
    assert.deepEqual(snap.moveDays, {});
    assert.equal(snap.lastSyncedRev, 0);

    await db.clearCacheAndCursor();
    db.close();
  } finally {
    globalThis.indexedDB = saved;
  }
});
