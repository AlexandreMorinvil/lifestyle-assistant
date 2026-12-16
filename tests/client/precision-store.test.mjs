// Phase C client store tests: lazy single-date fetch, IndexedDB precision_cache hit/invalidation (including
// equal-length updates), offline fallback, move.precisionPut outbox coalescing, and older-server quarantine.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { coalescePrecisionIntoOutbox, createSyncStore } from '../../public/js/sync.js';
import { startTestServer } from '../helpers/server.mjs';

const realFetch = globalThis.fetch;

const net = {
  offline: false,
  simulateNoPrecisionCapability: false,
  precisionGets: [],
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
    Capacitor: { isNativePlatform: () => false, Plugins: {} },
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
  Object.assign(net, { offline: false, simulateNoPrecisionCapability: false, precisionGets: [] });

  globalThis.fetch = async (input, init) => {
    if (net.offline) throw new TypeError('fetch failed');
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();

    if (method === 'GET' && url.includes('/api/v1/precision/')) {
      const m = url.match(/\/api\/v1\/precision\/(\d{4}-\d{2}-\d{2})/);
      if (m) net.precisionGets.push(m[1]);
    }

    if (method === 'POST' && url.endsWith('/api/v1/sync') && net.simulateNoPrecisionCapability) {
      const body = JSON.parse(String(init.body || '{}'));
      const supported = [];
      const rejected = [];
      for (const m of body.mutations || []) {
        if (m.type === 'move.precisionPut') {
          rejected.push({ id: m.id, error: 'Unknown mutation type: move.precisionPut' });
        } else {
          supported.push(m);
        }
      }
      const proxied = await realFetch(input, {
        ...init,
        body: JSON.stringify({ ...body, mutations: supported }),
      });
      const data = await proxied.json();
      return new Response(
        JSON.stringify({
          ...data,
          capabilities: { moveDays: true, moveTransfer: true },
          rejectedMutations: [...(data.rejectedMutations || []), ...rejected],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return realFetch(input, init);
  };

  globalThis.window = /** @type {any} */ (makeWindowStub());
  globalThis.document = /** @type {any} */ ({
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      get onLine() {
        return !net.offline;
      },
    },
    configurable: true,
  });

  srv = await startTestServer();
  storage.set('la.serverUrl', srv.baseUrl);
  stores = [];
});

afterEach(async () => {
  for (const s of stores) s.destroy();
  globalThis.fetch = realFetch;
  await srv.cleanup();
});

test('getDayPrecision lazy-fetches only the requested date, caches in IDB, and invalidates on equal-length rev change', async () => {
  // Seed two dates on server
  await realFetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      generation: 0,
      buckets: [
        [480, 100, 50_000],
        [481, 100, 50_000],
      ],
      coverage: { kind: 'complete', tz: 'UTC' },
    }),
  });
  await realFetch(`${srv.baseUrl}/api/v1/precision/2026-07-02`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      generation: 0,
      buckets: [[600, 300, 60_000]],
      coverage: { kind: 'complete', tz: 'UTC' },
    }),
  });

  const store = createSyncStore();
  stores.push(store);
  await store.init();
  assert.deepEqual(net.precisionGets, [], 'initial sync never fetches precision arrays');

  // Open only 2026-07-01 -> fetches ONLY 2026-07-01
  const r1 = await store.getDayPrecision('2026-07-01');
  assert.equal(r1.status, 'ready');
  assert.equal(r1.fromCache, false);
  assert.deepEqual(net.precisionGets, ['2026-07-01']);
  assert.equal(r1.data?.hourly.steps[8], 200);

  // Second read hits IndexedDB cache with 0 network calls
  const r2 = await store.getDayPrecision('2026-07-01');
  assert.equal(r2.status, 'ready');
  assert.equal(r2.fromCache, true);
  assert.deepEqual(net.precisionGets, ['2026-07-01']);

  // Another device updates 2026-07-01 with an EQUAL-LENGTH bucket list (same count=2, higher steps)
  await realFetch(`${srv.baseUrl}/api/v1/precision/2026-07-01`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      generation: 0,
      buckets: [
        [480, 100, 50_000],
        [481, 180, 55_000],
      ],
      coverage: { kind: 'complete', tz: 'UTC' },
    }),
  });

  // Routine sync marks cached 2026-07-01 stale without fetching it yet
  await store.syncNow();
  assert.deepEqual(net.precisionGets, ['2026-07-01']);

  // Reopening 2026-07-01 refetches fresh revision cleanly
  const r3 = await store.getDayPrecision('2026-07-01');
  assert.equal(r3.status, 'ready');
  assert.equal(r3.fromCache, false);
  assert.deepEqual(net.precisionGets, ['2026-07-01', '2026-07-01']);
  assert.equal(r3.data?.hourly.steps[8], 280);

  // Offline: cached day opens from cache; uncached date reports offline-uncached
  net.offline = true;
  const offCached = await store.getDayPrecision('2026-07-01');
  assert.equal(offCached.status, 'ready');
  assert.equal(offCached.fromCache, true);
  const offUncached = await store.getDayPrecision('2026-07-02');
  assert.equal(offUncached.status, 'offline-uncached');
});

test('coalescePrecisionIntoOutbox merges same-generation updates and respects clear barriers', () => {
  const outbox = [
    {
      id: 'p1',
      type: 'move.precisionPut',
      dateKey: '2026-07-03',
      generation: 0,
      buckets: [[480, 100, 45_000]],
      createdAt: 100,
    },
  ];
  const res1 = coalescePrecisionIntoOutbox(outbox, {
    id: 'p2',
    type: 'move.precisionPut',
    dateKey: '2026-07-03',
    generation: 0,
    buckets: [[481, 120, 55_000]],
    createdAt: 200,
  });
  assert.equal(res1.action, 'replace');
  assert.equal(res1.removeId, 'p1');
  assert.deepEqual(res1.mutation.buckets, [
    [480, 100, 45_000],
    [481, 120, 55_000],
  ]);

  // Barrier: move.clear prevents coalescing across clear
  const withClear = [outbox[0], { id: 'c1', type: 'move.clear', dateKey: '2026-07-03', generation: 0, createdAt: 150 }];
  const res2 = coalescePrecisionIntoOutbox(withClear, {
    id: 'p3',
    type: 'move.precisionPut',
    dateKey: '2026-07-03',
    generation: 1,
    buckets: [[500, 90, 40_000]],
    createdAt: 250,
  });
  assert.equal(res2.action, 'append');
});

test('older server lacking precision capability quarantines move.precisionPut and uploads automatically after upgrade', async () => {
  net.simulateNoPrecisionCapability = true;
  const store = createSyncStore();
  stores.push(store);
  await store.init();
  assert.equal(store.getServerCapabilities()?.precision, false);

  await store.commitMovePrecision(
    {
      dateKey: '2026-07-04',
      generation: 0,
      buckets: [[540, 220, 60_000]],
      coverage: { kind: 'complete', tz: 'UTC' },
    },
    { schedule: false },
  );
  // Sleep entry still syncs normally while precisionPut waits for server upgrade
  await store.commitEntries({ '2026-07-04': { bedtime: '23:00' } });
  await store.syncNow();
  assert.equal(store.getStatus().waitingForServerUpdate, true);
  assert.equal((await realFetch(`${srv.baseUrl}/api/v1/precision/2026-07-04`)).status, 404);

  // Server upgrades to Phase C (precision: true) -> quarantined move.precisionPut flushes automatically
  net.simulateNoPrecisionCapability = false;
  await store.syncNow();
  assert.equal(store.getStatus().waitingForServerUpdate, false);
  const uploaded = await realFetch(`${srv.baseUrl}/api/v1/precision/2026-07-04`);
  assert.equal(uploaded.status, 200);
  const json = await uploaded.json();
  assert.equal(json.hourly.steps[9], 220);
});

test('pushing own move.snapshot and move.precisionPut does not fire onRemoteChange or stale local precision cache', async () => {
  const store = createSyncStore();
  stores.push(store);
  await store.init();

  await store.commitMoveTransfer({ installationId: 'phone-a', deviceLabel: 'Phone A', expectedEpoch: 0 });
  await store.syncNow();

  const remoteEvents = [];
  const remoteMoveEvents = [];
  store.onRemoteChange((_doc, meta) => remoteEvents.push(meta));
  store.onMoveChange((ev) => {
    if (ev.reason === 'remote') remoteMoveEvents.push(ev);
  });

  await store.commitMoveSnapshot(
    {
      dateKey: '2026-07-05',
      generation: 0,
      sourceEpoch: 1,
      seq: 1,
      measuredSteps: 120,
      coverage: { kind: 'complete', tz: 'UTC' },
    },
    { schedule: false },
  );
  await store.commitMovePrecision(
    {
      dateKey: '2026-07-05',
      generation: 0,
      buckets: [[540, 120, 60_000]],
      coverage: { kind: 'complete', tz: 'UTC' },
    },
    { schedule: false },
  );

  assert.equal(await store.syncNow(), true);
  assert.deepEqual(remoteEvents, [], 'echoed own step/precision mutations must not emit onRemoteChange');
  assert.deepEqual(remoteMoveEvents, [], 'echoed own step/precision mutations must not emit remote onMoveChange');

  // Local precision cache stays fresh (0 redundant GET /api/v1/precision/2026-07-05 requests)
  net.precisionGets.length = 0;
  const cached = await store.getDayPrecision('2026-07-05');
  assert.equal(cached.status, 'ready');
  assert.equal(cached.fromCache, true);
  assert.equal(cached.data?.hourly.steps[9], 120);
  assert.deepEqual(net.precisionGets, []);
});
