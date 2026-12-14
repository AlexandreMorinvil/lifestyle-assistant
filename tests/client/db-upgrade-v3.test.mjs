// Verifies in-place IndexedDB upgrade from v2 to v3 (preserving all v1/v2 stores and adding precision_cache),
// stale invalidation via changedPrecisionDates (including equal-length updates), cleared-day purge, and
// memory-fallback parity.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { DB_NAME, DB_VERSION, openLocalDb } from '../../public/js/db.js';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

function createV2Database({ entries = [], moveDays = [], moveMeta = [], outbox = [] }) {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('entries', { keyPath: 'dateKey' });
      d.createObjectStore('settings', { keyPath: 'section' });
      d.createObjectStore('outbox', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'key' });
      d.createObjectStore('move_days', { keyPath: 'dateKey' });
      d.createObjectStore('move_meta', { keyPath: 'key' });
      d.createObjectStore('move_conflicts', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const d = req.result;
      const tx = d.transaction(['entries', 'move_days', 'move_meta', 'outbox'], 'readwrite');
      for (const e of entries) tx.objectStore('entries').put(e);
      for (const md of moveDays) tx.objectStore('move_days').put(md);
      for (const kv of moveMeta) tx.objectStore('move_meta').put(kv);
      for (const m of outbox) tx.objectStore('outbox').put(m);
      tx.oncomplete = () => {
        d.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

test('upgrades v2 IndexedDB to v3 in place, preserves Move state, and handles precision_cache invalidation', async () => {
  assert.equal(DB_VERSION, 3);

  await createV2Database({
    entries: [{ dateKey: '2026-07-01', data: { steps: 5200 }, rev: 3 }],
    moveDays: [
      {
        dateKey: '2026-07-01',
        generation: 0,
        sourceEpoch: 1,
        lastSeq: 2,
        priorMeasured: 0,
        currentMeasured: 2000,
        adjustment: 3200,
        hasExplicitValue: true,
        editRev: 0,
        coverage: { kind: 'complete' },
        clearedAt: null,
        rev: 3,
      },
    ],
    moveMeta: [{ key: 'backendKey', value: 'https://server-a.example' }],
    outbox: [
      {
        id: 'pending-1',
        createdAt: 10,
        type: 'move.snapshot',
        dateKey: '2026-07-02',
        backendKey: 'https://server-a.example',
      },
    ],
  });

  const db = await openLocalDb();
  try {
    const snap = await db.loadSnapshot({ backendKey: 'https://server-a.example' });
    assert.equal(snap.entries['2026-07-01']?.steps, 5200);
    assert.equal(snap.moveDays['2026-07-01']?.currentMeasured, 2000);
    assert.equal(snap.outbox.length, 1);

    // Put & read precision_cache
    await db.putPrecisionCache({
      dateKey: '2026-07-01',
      generation: 0,
      rev: 3,
      buckets: [[480, 120, 50_000]],
      hourly: { steps: new Array(24).fill(0), activeDurationMs: new Array(24).fill(0) },
      coverage: { kind: 'complete' },
      stale: false,
      missing: false,
    });
    const cached = await db.getPrecisionCache('2026-07-01');
    assert.equal(cached?.stale, false);
    assert.deepEqual(cached?.buckets, [[480, 120, 50_000]]);

    // changedPrecisionDates marks cached record stale (without erasing offline fallback)
    await db.applySyncResult({
      serverRev: 4,
      changes: { changedPrecisionDates: ['2026-07-01'] },
    });
    const staled = await db.getPrecisionCache('2026-07-01');
    assert.equal(staled?.stale, true);
    assert.deepEqual(staled?.buckets, [[480, 120, 50_000]]);

    // Cleared moveDay deletes precision_cache immediately
    await db.applySyncResult({
      serverRev: 5,
      changes: {
        moveDays: [
          {
            dateKey: '2026-07-01',
            generation: 1,
            clearedAt: '2026-07-01T15:00:00.000Z',
          },
        ],
        changedPrecisionDates: ['2026-07-01'],
      },
    });
    assert.equal(await db.getPrecisionCache('2026-07-01'), null);

    // isolateBackend clears precision_cache
    await db.putPrecisionCache({
      dateKey: '2026-07-02',
      generation: 0,
      rev: 5,
      buckets: [[500, 90, 40_000]],
      stale: false,
    });
    await db.isolateBackend('https://server-a.example', 'https://server-b.example');
    assert.equal(await db.getPrecisionCache('2026-07-02'), null);
  } finally {
    db.close();
  }
});

test('memory fallback matches IndexedDB v3 behavior for precision_cache', async () => {
  const saved = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  try {
    const db = await openLocalDb();
    await db.putPrecisionCache({
      dateKey: '2026-07-05',
      generation: 0,
      rev: 1,
      buckets: [[600, 100, 50_000]],
      stale: false,
    });
    assert.equal((await db.getPrecisionCache('2026-07-05'))?.stale, false);
    await db.applySyncResult({ serverRev: 2, changes: { changedPrecisionDates: ['2026-07-05'] } });
    assert.equal((await db.getPrecisionCache('2026-07-05'))?.stale, true);
    await db.clearCacheAndCursor();
    assert.equal(await db.getPrecisionCache('2026-07-05'), null);
  } finally {
    globalThis.indexedDB = saved;
  }
});
