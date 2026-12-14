// IndexedDB offline storage (v3) for entries, settings, Move state, precision cache, conflicts, sync cursor, and backend-scoped outbox.

export const DB_NAME = 'lifestyle_assistant_sync_v1';
export const DB_VERSION = 3;

const ALL_STORES = [
  'entries',
  'settings',
  'outbox',
  'meta',
  'move_days',
  'move_meta',
  'move_conflicts',
  'precision_cache',
];

/**
 * Computes a stable identity key for the active backend so cached state and queued mutations are isolated per server.
 * @param {string} [serverUrl]
 * @param {boolean} [isNative]
 */
export function computeBackendKey(serverUrl = '', isNative = false) {
  const trimmed = String(serverUrl ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (trimmed) return trimmed.toLowerCase();
  if (isNative) return '__unconfigured__';
  return typeof location !== 'undefined' && location?.origin ? location.origin.toLowerCase() : '__same_origin__';
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function filterOutbox(rows, backendKey) {
  const list = backendKey == null ? [...rows] : rows.filter((m) => m.backendKey === backendKey || m.backendKey == null);
  return list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function createMemoryFallback() {
  const entries = new Map();
  const settings = new Map();
  const outbox = new Map();
  const meta = new Map();
  const moveDays = new Map();
  const moveMeta = new Map();
  const moveConflicts = new Map();
  const precisionCache = new Map();

  return {
    async loadSnapshot({ backendKey } = {}) {
      return {
        entries: Object.fromEntries(
          [...entries.entries()].filter(([, v]) => !v.deletedAt).map(([k, v]) => [k, v.data]),
        ),
        settings: Object.fromEntries([...settings.entries()].map(([k, v]) => [k, v.value])),
        outbox: filterOutbox([...outbox.values()], backendKey),
        lastSyncedRev: Number(meta.get('lastSyncedRev') || 0),
        lastSyncedAt: meta.get('lastSyncedAt') || null,
        moveDays: Object.fromEntries([...moveDays.entries()]),
        moveMeta: Object.fromEntries([...moveMeta.entries()]),
        moveConflicts: [...moveConflicts.values()].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
      };
    },

    async saveOutboxMutation(mutation) {
      outbox.set(mutation.id, mutation);
    },

    async saveOutboxBatch({ removeIds = [], put = [], moveMetaPatch = null } = {}) {
      for (const id of removeIds) outbox.delete(id);
      for (const m of put) outbox.set(m.id, m);
      if (moveMetaPatch) {
        for (const [k, v] of Object.entries(moveMetaPatch)) {
          if (v === undefined) moveMeta.delete(k);
          else moveMeta.set(k, v);
        }
      }
    },

    async saveMoveMeta(patch = {}) {
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) moveMeta.delete(k);
        else moveMeta.set(k, v);
      }
    },

    async deleteMoveConflict(id) {
      moveConflicts.delete(id);
    },

    async getPrecisionCache(dateKey) {
      const row = precisionCache.get(dateKey);
      return row ? JSON.parse(JSON.stringify(row)) : null;
    },

    async putPrecisionCache(record) {
      if (record && record.dateKey) {
        precisionCache.set(record.dateKey, JSON.parse(JSON.stringify(record)));
      }
    },

    async deletePrecisionCache(dateKey) {
      precisionCache.delete(dateKey);
    },

    async applySyncResult({
      appliedMutationIds = [],
      changes = {},
      serverRev,
      syncedAt,
      moveSource,
      capabilities,
      conflicts = [],
      removeConflictIds = [],
    } = {}) {
      for (const id of appliedMutationIds) outbox.delete(id);
      for (const e of changes.entries || []) {
        if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) entries.delete(e.dateKey);
        else entries.set(e.dateKey, e);
      }
      for (const s of changes.settings || []) {
        settings.set(s.section, s);
      }
      for (const d of changes.moveDays || []) {
        if (d && d.dateKey) {
          moveDays.set(d.dateKey, d);
          if (d.clearedAt) precisionCache.delete(d.dateKey);
        }
      }
      for (const dateKey of changes.changedPrecisionDates || []) {
        const existing = precisionCache.get(dateKey);
        if (existing) {
          precisionCache.set(dateKey, { ...existing, stale: true });
        }
      }
      if (serverRev != null) meta.set('lastSyncedRev', serverRev);
      if (syncedAt) meta.set('lastSyncedAt', syncedAt);
      if (moveSource !== undefined) moveMeta.set('moveSource', moveSource);
      if (capabilities !== undefined) moveMeta.set('capabilities', capabilities);
      for (const c of conflicts) {
        if (c && c.id) moveConflicts.set(c.id, c);
      }
      for (const id of removeConflictIds) moveConflicts.delete(id);
    },

    async clearCacheAndCursor() {
      entries.clear();
      settings.clear();
      moveDays.clear();
      moveConflicts.clear();
      precisionCache.clear();
      meta.set('lastSyncedRev', 0);
      meta.delete('lastSyncedAt');
      moveMeta.delete('moveSource');
      moveMeta.delete('capabilities');
      moveMeta.delete('moveBackfilled');
      moveMeta.delete('precisionBackfilledDates');
    },

    async isolateBackend(prevBackendKey, nextBackendKey, { adoptUnconfigured = false } = {}) {
      for (const [id, item] of outbox.entries()) {
        const effectiveKey = item.backendKey ?? prevBackendKey;
        if (adoptUnconfigured && prevBackendKey === '__unconfigured__' && effectiveKey === '__unconfigured__') {
          outbox.set(id, { ...item, backendKey: nextBackendKey });
        } else if (item.backendKey == null && prevBackendKey) {
          outbox.set(id, { ...item, backendKey: prevBackendKey });
        }
      }
      entries.clear();
      settings.clear();
      moveDays.clear();
      moveConflicts.clear();
      precisionCache.clear();
      meta.set('lastSyncedRev', 0);
      meta.delete('lastSyncedAt');
      moveMeta.delete('moveSource');
      moveMeta.delete('capabilities');
      moveMeta.delete('moveBackfilled');
      moveMeta.delete('precisionBackfilledDates');
      moveMeta.set('backendKey', nextBackendKey);
    },

    close() {},
  };
}

export async function openLocalDb() {
  if (typeof indexedDB === 'undefined') {
    return createMemoryFallback();
  }

  let db;
  try {
    db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('entries')) d.createObjectStore('entries', { keyPath: 'dateKey' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'section' });
        if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('move_days')) d.createObjectStore('move_days', { keyPath: 'dateKey' });
        if (!d.objectStoreNames.contains('move_meta')) d.createObjectStore('move_meta', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('move_conflicts')) {
          d.createObjectStore('move_conflicts', { keyPath: 'id' });
        }
        if (!d.objectStoreNames.contains('precision_cache')) {
          d.createObjectStore('precision_cache', { keyPath: 'dateKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return createMemoryFallback();
  }

  return {
    async loadSnapshot({ backendKey } = {}) {
      const tx = db.transaction(
        ['entries', 'settings', 'outbox', 'meta', 'move_days', 'move_meta', 'move_conflicts'],
        'readonly',
      );
      const [entryRows, settingRows, outboxRows, metaRows, moveDayRows, moveMetaRows, moveConflictRows] =
        await Promise.all([
          reqToPromise(tx.objectStore('entries').getAll()),
          reqToPromise(tx.objectStore('settings').getAll()),
          reqToPromise(tx.objectStore('outbox').getAll()),
          reqToPromise(tx.objectStore('meta').getAll()),
          reqToPromise(tx.objectStore('move_days').getAll()),
          reqToPromise(tx.objectStore('move_meta').getAll()),
          reqToPromise(tx.objectStore('move_conflicts').getAll()),
        ]);
      const metaMap = Object.fromEntries(metaRows.map((m) => [m.key, m.value]));
      const entries = {};
      for (const row of entryRows) {
        if (!row.deletedAt && row.data && Object.keys(row.data).length > 0) {
          entries[row.dateKey] = row.data;
        }
      }
      const settings = {};
      for (const row of settingRows) {
        settings[row.section] = row.value;
      }
      const moveDays = {};
      for (const row of moveDayRows) {
        if (row && row.dateKey) moveDays[row.dateKey] = row;
      }
      const moveMeta = Object.fromEntries(moveMetaRows.map((m) => [m.key, m.value]));
      moveConflictRows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return {
        entries,
        settings,
        outbox: filterOutbox(outboxRows, backendKey),
        lastSyncedRev: Number(metaMap.lastSyncedRev || 0),
        lastSyncedAt: metaMap.lastSyncedAt || null,
        moveDays,
        moveMeta,
        moveConflicts: moveConflictRows,
      };
    },

    async saveOutboxMutation(mutation) {
      const tx = db.transaction(['outbox'], 'readwrite');
      tx.objectStore('outbox').put(mutation);
      await txDone(tx);
    },

    async saveOutboxBatch({ removeIds = [], put = [], moveMetaPatch = null } = {}) {
      const stores = moveMetaPatch ? ['outbox', 'move_meta'] : ['outbox'];
      const tx = db.transaction(stores, 'readwrite');
      const outboxStore = tx.objectStore('outbox');
      for (const id of removeIds) outboxStore.delete(id);
      for (const m of put) outboxStore.put(m);
      if (moveMetaPatch) {
        const moveMetaStore = tx.objectStore('move_meta');
        for (const [k, v] of Object.entries(moveMetaPatch)) {
          if (v === undefined) moveMetaStore.delete(k);
          else moveMetaStore.put({ key: k, value: v });
        }
      }
      await txDone(tx);
    },

    async saveMoveMeta(patch = {}) {
      const tx = db.transaction(['move_meta'], 'readwrite');
      const moveMetaStore = tx.objectStore('move_meta');
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) moveMetaStore.delete(k);
        else moveMetaStore.put({ key: k, value: v });
      }
      await txDone(tx);
    },

    async deleteMoveConflict(id) {
      const tx = db.transaction(['move_conflicts'], 'readwrite');
      tx.objectStore('move_conflicts').delete(id);
      await txDone(tx);
    },

    async getPrecisionCache(dateKey) {
      const tx = db.transaction(['precision_cache'], 'readonly');
      const row = await reqToPromise(tx.objectStore('precision_cache').get(dateKey));
      return row || null;
    },

    async putPrecisionCache(record) {
      if (!record || !record.dateKey) return;
      const tx = db.transaction(['precision_cache'], 'readwrite');
      tx.objectStore('precision_cache').put(record);
      await txDone(tx);
    },

    async deletePrecisionCache(dateKey) {
      const tx = db.transaction(['precision_cache'], 'readwrite');
      tx.objectStore('precision_cache').delete(dateKey);
      await txDone(tx);
    },

    async applySyncResult({
      appliedMutationIds = [],
      changes = {},
      serverRev,
      syncedAt,
      moveSource,
      capabilities,
      conflicts = [],
      removeConflictIds = [],
    } = {}) {
      const tx = db.transaction(ALL_STORES, 'readwrite');
      const entriesStore = tx.objectStore('entries');
      const settingsStore = tx.objectStore('settings');
      const outboxStore = tx.objectStore('outbox');
      const metaStore = tx.objectStore('meta');
      const moveDaysStore = tx.objectStore('move_days');
      const moveMetaStore = tx.objectStore('move_meta');
      const moveConflictsStore = tx.objectStore('move_conflicts');
      const precisionStore = tx.objectStore('precision_cache');

      for (const id of appliedMutationIds) {
        outboxStore.delete(id);
      }
      for (const e of changes.entries || []) {
        if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) {
          entriesStore.delete(e.dateKey);
        } else {
          entriesStore.put(e);
        }
      }
      for (const s of changes.settings || []) {
        settingsStore.put(s);
      }
      const clearedDates = new Set();
      for (const d of changes.moveDays || []) {
        if (d && d.dateKey) {
          moveDaysStore.put(d);
          if (d.clearedAt) {
            clearedDates.add(d.dateKey);
            precisionStore.delete(d.dateKey);
          }
        }
      }
      for (const dateKey of changes.changedPrecisionDates || []) {
        if (clearedDates.has(dateKey)) continue;
        const existing = await reqToPromise(precisionStore.get(dateKey));
        if (existing) {
          precisionStore.put({ ...existing, stale: true });
        }
      }
      if (serverRev != null) {
        metaStore.put({ key: 'lastSyncedRev', value: serverRev });
      }
      if (syncedAt) {
        metaStore.put({ key: 'lastSyncedAt', value: syncedAt });
      }
      if (moveSource !== undefined) {
        moveMetaStore.put({ key: 'moveSource', value: moveSource });
      }
      if (capabilities !== undefined) {
        moveMetaStore.put({ key: 'capabilities', value: capabilities });
      }
      for (const c of conflicts) {
        if (c && c.id) moveConflictsStore.put(c);
      }
      for (const id of removeConflictIds) {
        moveConflictsStore.delete(id);
      }
      await txDone(tx);
    },

    async clearCacheAndCursor() {
      const tx = db.transaction(
        ['entries', 'settings', 'meta', 'move_days', 'move_meta', 'move_conflicts', 'precision_cache'],
        'readwrite',
      );
      tx.objectStore('entries').clear();
      tx.objectStore('settings').clear();
      tx.objectStore('move_days').clear();
      tx.objectStore('move_conflicts').clear();
      tx.objectStore('precision_cache').clear();
      tx.objectStore('meta').put({ key: 'lastSyncedRev', value: 0 });
      tx.objectStore('meta').delete('lastSyncedAt');
      tx.objectStore('move_meta').delete('moveSource');
      tx.objectStore('move_meta').delete('capabilities');
      tx.objectStore('move_meta').delete('moveBackfilled');
      tx.objectStore('move_meta').delete('precisionBackfilledDates');
      await txDone(tx);
    },

    async isolateBackend(prevBackendKey, nextBackendKey, { adoptUnconfigured = false } = {}) {
      const tx = db.transaction(ALL_STORES, 'readwrite');
      const outboxStore = tx.objectStore('outbox');
      const rows = await reqToPromise(outboxStore.getAll());
      for (const item of rows) {
        const effectiveKey = item.backendKey ?? prevBackendKey;
        if (adoptUnconfigured && prevBackendKey === '__unconfigured__' && effectiveKey === '__unconfigured__') {
          outboxStore.put({ ...item, backendKey: nextBackendKey });
        } else if (item.backendKey == null && prevBackendKey) {
          outboxStore.put({ ...item, backendKey: prevBackendKey });
        }
      }
      tx.objectStore('entries').clear();
      tx.objectStore('settings').clear();
      tx.objectStore('move_days').clear();
      tx.objectStore('move_conflicts').clear();
      tx.objectStore('precision_cache').clear();
      tx.objectStore('meta').put({ key: 'lastSyncedRev', value: 0 });
      tx.objectStore('meta').delete('lastSyncedAt');
      const moveMetaStore = tx.objectStore('move_meta');
      moveMetaStore.delete('moveSource');
      moveMetaStore.delete('capabilities');
      moveMetaStore.delete('moveBackfilled');
      moveMetaStore.delete('precisionBackfilledDates');
      moveMetaStore.put({ key: 'backendKey', value: nextBackendKey });
      await txDone(tx);
    },

    close() {
      db.close();
    },
  };
}
