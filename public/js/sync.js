// Offline-first store + bidirectional sync engine (outbox push, delta pull, Move reconciliation, live SSE).
import { categoryManagedFields } from '../shared/categories.js';
import {
  applyLegacyStepWrite,
  applyMoveClear,
  applyMoveCorrection,
  applyMoveSnapshot,
  applyMoveTransfer,
  computeMeasuredSteps,
  emptyMoveSource,
} from '../shared/move-reconcile.js';
import {
  emptyHourlyRollup,
  mergeHourlyRollups,
  mergeMinuteBuckets,
  rollupMinutesToHourly,
  sanitizeHourlyRollup,
  sanitizeMinuteBuckets,
} from '../shared/pedometer-precision.js';
import { getConnectionConfig, resolveBaseUrl, saveConnectionConfig } from './config.js';
import { apiRequest, checkHealth, fetchPrecisionDay, importDocument, streamEvents, syncBatch } from './api.js';
import { computeBackendKey, openLocalDb } from './db.js';

function genId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function deepClone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function stripLocalFields(mutation) {
  const wire = { ...mutation };
  delete wire.createdAt;
  delete wire.backendKey;
  return wire;
}

function moveDaySemanticKey(day) {
  if (!day) return null;
  return JSON.stringify([
    day.generation ?? 0,
    day.sourceEpoch ?? 0,
    day.lastSeq ?? 0,
    day.priorMeasured ?? 0,
    day.currentMeasured ?? 0,
    day.adjustment ?? 0,
    Boolean(day.hasExplicitValue),
    day.editRev ?? 0,
    day.coverage ?? null,
    Boolean(day.clearedAt),
  ]);
}

function moveSourceSemanticKey(src) {
  if (!src) return null;
  return JSON.stringify([src.installationId ?? null, src.countingEpoch ?? 0, src.deviceLabel ?? null]);
}

export function isMoveMutation(mutation) {
  const t = mutation?.type;
  return (
    t === 'move.snapshot' ||
    t === 'move.correct' ||
    t === 'move.clear' ||
    t === 'move.transfer' ||
    t === 'move.precisionPut'
  );
}

function normalizeCapabilities(raw) {
  if (!raw || typeof raw !== 'object') {
    return { moveDays: false, moveTransfer: false, precision: false };
  }
  return {
    moveDays: Boolean(raw.moveDays),
    moveTransfer: Boolean(raw.moveTransfer),
    precision: Boolean(raw.precision),
  };
}

export function isMutationSupportedByServer(mutation, capabilities) {
  if (!isMoveMutation(mutation)) return true;
  if (capabilities == null) return true;
  if (mutation.type === 'move.transfer') return Boolean(capabilities.moveTransfer);
  if (mutation.type === 'move.precisionPut') return Boolean(capabilities.precision);
  return Boolean(capabilities.moveDays);
}

/**
 * Computes a field-level patch between `oldEntry` and `nextEntry`.
 * Removed keys are encoded as `null` so the server clears them cleanly.
 */
export function diffEntryPatch(oldEntry, nextEntry) {
  const prev = oldEntry || {};
  const next = nextEntry || {};
  const fields = {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    const hasNext = k in next && next[k] !== undefined && next[k] !== '';
    const hasPrev = k in prev && prev[k] !== undefined && prev[k] !== '';
    if (!hasNext && hasPrev) {
      fields[k] = null;
    } else if (hasNext && JSON.stringify(prev[k]) !== JSON.stringify(next[k])) {
      fields[k] = next[k];
    }
  }
  return Object.keys(fields).length ? fields : null;
}

function projectStepsOntoEntries(doc, dateKey, publicSteps) {
  if (publicSteps == null) {
    if (!doc.entries[dateKey]) return;
    const cur = { ...doc.entries[dateKey] };
    delete cur.steps;
    if (Object.keys(cur).length) doc.entries[dateKey] = cur;
    else delete doc.entries[dateKey];
  } else {
    doc.entries[dateKey] = { ...(doc.entries[dateKey] || {}), steps: publicSteps };
  }
}

/**
 * Coalesces a pending `move.snapshot` into `outbox` when an unsent, non-in-flight snapshot for the same
 * `(dateKey, generation, sourceEpoch)` exists with no intervening ordering barriers (`move.correct`, `move.clear`,
 * `move.transfer`, or entry mutations on the same date). Never reorders edits, clears, or transfers.
 */
export function coalesceSnapshotIntoOutbox(outbox, candidate, inFlightIds = new Set()) {
  for (let i = outbox.length - 1; i >= 0; i -= 1) {
    const item = outbox[i];
    if (item.type === 'move.transfer') break;
    if (item.dateKey !== candidate.dateKey) continue;
    if (item.type !== 'move.snapshot') break;
    if (inFlightIds.has(item.id)) break;
    if (item.generation === candidate.generation && item.sourceEpoch === candidate.sourceEpoch) {
      if (candidate.seq <= item.seq && candidate.measuredSteps <= item.measuredSteps) {
        return { action: 'noop', index: i, removeId: null, mutation: item };
      }
      const merged = {
        ...candidate,
        seq: Math.max(item.seq, candidate.seq),
        measuredSteps: Math.max(item.measuredSteps, candidate.measuredSteps),
        createdAt: item.createdAt,
      };
      return { action: 'replace', index: i, removeId: item.id, mutation: merged };
    }
    break;
  }
  return { action: 'append', index: outbox.length, removeId: null, mutation: candidate };
}

/**
 * Coalesces a pending `move.precisionPut` into `outbox` when an unsent, non-in-flight precision update for the same
 * `(dateKey, generation)` exists with no intervening clear/transfer barrier. Merges sparse buckets via union-max.
 */
export function coalescePrecisionIntoOutbox(outbox, candidate, inFlightIds = new Set()) {
  for (let i = outbox.length - 1; i >= 0; i -= 1) {
    const item = outbox[i];
    if (item.type === 'move.transfer') break;
    if (item.dateKey !== candidate.dateKey) continue;
    if (item.type === 'move.clear' || item.type === 'entry.delete') break;
    if (item.type !== 'move.precisionPut') continue;
    if (inFlightIds.has(item.id)) break;
    if (item.generation === candidate.generation) {
      const mergedBuckets = mergeMinuteBuckets(item.buckets, candidate.buckets);
      const mergedHourly =
        mergedBuckets.length > 0
          ? (() => {
              const r = rollupMinutesToHourly(mergedBuckets);
              return { steps: r.hourlySteps, activeDurationMs: r.hourlyDurationMs };
            })()
          : mergeHourlyRollups(item.hourly, candidate.hourly);
      const merged = {
        ...candidate,
        buckets: mergedBuckets,
        hourly: mergedHourly,
        coverage: candidate.coverage ?? item.coverage ?? null,
        createdAt: item.createdAt,
      };
      return { action: 'replace', index: i, removeId: item.id, mutation: merged };
    }
    break;
  }
  return { action: 'append', index: outbox.length, removeId: null, mutation: candidate };
}

/**
 * Applies a single local mutation optimistically onto a mutable `{ entries, settings, moveDays, moveSource }` doc.
 */
function applyMutationToDoc(doc, mutation) {
  if (mutation.type === 'entry.patch') {
    const cur = { ...(doc.entries[mutation.dateKey] || {}) };
    for (const [k, v] of Object.entries(mutation.fields || {})) {
      if (v === null || v === undefined || v === '') delete cur[k];
      else cur[k] = v;
    }
    if (Object.keys(cur).length) doc.entries[mutation.dateKey] = cur;
    else delete doc.entries[mutation.dateKey];
    if (mutation.fields && Object.prototype.hasOwnProperty.call(mutation.fields, 'steps')) {
      const existingDay = doc.moveDays?.[mutation.dateKey];
      if (existingDay) {
        const legacy = applyLegacyStepWrite(existingDay, mutation.fields.steps, { now: mutation.clientUpdatedAt });
        if (legacy.day) doc.moveDays[mutation.dateKey] = legacy.day;
      }
    }
  } else if (mutation.type === 'entry.delete') {
    const cur = { ...(doc.entries[mutation.dateKey] || {}) };
    const fields = Array.isArray(mutation.fields)
      ? mutation.fields
      : categoryManagedFields(mutation.category ?? 'sleep') || [];
    for (const f of fields) delete cur[f];
    if (Object.keys(cur).length) doc.entries[mutation.dateKey] = cur;
    else delete doc.entries[mutation.dateKey];
    if (fields.includes('steps')) {
      const existingDay = doc.moveDays?.[mutation.dateKey];
      if (existingDay) {
        const legacy = applyLegacyStepWrite(existingDay, null, { now: mutation.clientUpdatedAt });
        if (legacy.day) doc.moveDays[mutation.dateKey] = legacy.day;
      }
    }
  } else if (mutation.type === 'settings.patch') {
    for (const [section, incoming] of Object.entries(mutation.sections || {})) {
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        const base =
          doc.settings[section] && typeof doc.settings[section] === 'object' && !Array.isArray(doc.settings[section])
            ? { ...doc.settings[section] }
            : {};
        for (const [k, v] of Object.entries(incoming)) {
          if (v === null || v === undefined) delete base[k];
          else base[k] = v;
        }
        doc.settings[section] = base;
      } else {
        doc.settings[section] = incoming;
      }
    }
  } else if (mutation.type === 'move.snapshot') {
    try {
      const res = applyMoveSnapshot(doc.moveDays[mutation.dateKey], mutation, {
        activeSource: doc.moveSource,
        existingSteps: doc.entries[mutation.dateKey]?.steps,
      });
      if (res.applied) {
        doc.moveDays[mutation.dateKey] = res.day;
        projectStepsOntoEntries(doc, mutation.dateKey, res.publicSteps);
      }
    } catch {
      // Invalid optimistic snapshot is left for server validation.
    }
  } else if (mutation.type === 'move.correct') {
    try {
      const res = applyMoveCorrection(doc.moveDays[mutation.dateKey], mutation, {
        existingSteps: doc.entries[mutation.dateKey]?.steps,
      });
      if (res.applied) {
        doc.moveDays[mutation.dateKey] = res.day;
        projectStepsOntoEntries(doc, mutation.dateKey, res.publicSteps);
      }
    } catch {
      // Invalid optimistic correction is left for server validation.
    }
  } else if (mutation.type === 'move.clear') {
    try {
      const res = applyMoveClear(doc.moveDays[mutation.dateKey], mutation, {
        existingSteps: doc.entries[mutation.dateKey]?.steps,
        now: mutation.clientUpdatedAt,
      });
      if (res.applied) {
        doc.moveDays[mutation.dateKey] = res.day;
        projectStepsOntoEntries(doc, mutation.dateKey, null);
      }
    } catch {
      // Invalid optimistic clear is left for server validation.
    }
  } else if (mutation.type === 'move.transfer') {
    try {
      const res = applyMoveTransfer(doc.moveSource, Object.values(doc.moveDays), mutation, {
        now: mutation.clientUpdatedAt,
      });
      if (res.applied) {
        doc.moveSource = res.source;
        for (const day of res.updatedDays) {
          doc.moveDays[day.dateKey] = day;
        }
      }
    } catch {
      // Invalid optimistic transfer is left for server validation.
    }
  }
}

export function createSyncStore() {
  let db = null;
  let baseDoc = { entries: {}, settings: {}, moveDays: {}, moveSource: emptyMoveSource() };
  let viewDoc = {
    version: 1,
    rev: 0,
    updatedAt: null,
    entries: {},
    settings: {},
    moveDays: {},
    moveSource: emptyMoveSource(),
  };
  let outbox = [];
  let moveConflicts = [];
  let serverCapabilities = null;
  let moveBackfilled = false;
  let activeBackendKey = computeBackendKey('', false);
  let installationId = null;
  let moveMetaCache = {};
  const inFlightPrecisionFetches = new Map();

  let lastSyncedRev = 0;
  let lastSyncedAt = null;
  let lastCreatedAt = 0;
  let status = 'idle'; // idle | syncing | synced | offline | auth-required | unconfigured | error

  function nextCreatedAt() {
    const now = Date.now();
    lastCreatedAt = now > lastCreatedAt ? now : lastCreatedAt + 1;
    return lastCreatedAt;
  }
  let lastError = null;

  /** @type {Promise<boolean> | null} */
  let inFlightSync = null;
  let inFlightGen = -1;
  /** @type {Promise<boolean> | null} */
  let queuedSync = null;
  let queuedForceFullPull = false;
  let inFlightIds = new Set();
  let connectionGen = 0;
  let syncTimer = null;
  let retryTimer = null;
  let retryMs = 2000;

  let sseAbort = null;
  let sseReconnectTimer = null;
  let sseRetryMs = 1500;

  const statusListeners = new Set();
  const remoteChangeListeners = new Set();
  const moveChangeListeners = new Set();

  function rebuildViewDoc() {
    const next = {
      version: 1,
      rev: lastSyncedRev,
      updatedAt: lastSyncedAt,
      entries: deepClone(baseDoc.entries),
      settings: deepClone(baseDoc.settings),
      moveDays: deepClone(baseDoc.moveDays),
      moveSource: deepClone(baseDoc.moveSource || emptyMoveSource()),
    };
    for (const m of outbox) {
      applyMutationToDoc(next, m);
    }
    viewDoc = next;
  }

  function countDeferredMoveMutations() {
    if (serverCapabilities == null) return 0;
    let count = 0;
    for (const m of outbox) {
      if (!isMutationSupportedByServer(m, serverCapabilities)) count += 1;
    }
    return count;
  }

  function emitStatus() {
    const snapshot = getStatus();
    for (const fn of statusListeners) fn(snapshot);
  }

  function emitRemoteChange(meta = null) {
    for (const fn of remoteChangeListeners) fn(viewDoc, meta);
  }

  function emitMoveChange(event) {
    for (const fn of moveChangeListeners) fn({ doc: viewDoc, ...event });
  }

  function setStatus(nextStatus, errMsg = null) {
    status = nextStatus;
    lastError = errMsg;
    emitStatus();
  }

  function getStatus() {
    const deferredMoveCount = countDeferredMoveMutations();
    return {
      status,
      pendingCount: outbox.length,
      deferredMoveCount,
      waitingForServerUpdate: deferredMoveCount > 0,
      conflictCount: moveConflicts.length,
      capabilities: serverCapabilities ? { ...serverCapabilities } : null,
      lastSyncedRev,
      lastSyncedAt,
      lastError,
      online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    };
  }

  function scheduleSync(delayMs = 60) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncNow();
    }, delayMs);
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      syncNow();
    }, retryMs);
    retryMs = Math.min(60_000, retryMs * 2);
  }

  async function hydrateFromSnapshot(snap, cfg) {
    baseDoc = {
      entries: snap.entries || {},
      settings: snap.settings || {},
      moveDays: snap.moveDays || {},
      moveSource: snap.moveMeta?.moveSource || emptyMoveSource(),
    };
    outbox = snap.outbox || [];
    for (const m of outbox) {
      if (Number(m.createdAt) > lastCreatedAt) lastCreatedAt = Number(m.createdAt);
    }
    moveConflicts = snap.moveConflicts || [];
    lastSyncedRev = snap.lastSyncedRev || 0;
    lastSyncedAt = snap.lastSyncedAt || null;
    serverCapabilities = snap.moveMeta?.capabilities ?? null;
    moveBackfilled = Boolean(snap.moveMeta?.moveBackfilled);
    moveMetaCache = { ...(snap.moveMeta || {}) };
    installationId = snap.moveMeta?.installationId || cfg.clientId || genId();
    if (db && !snap.moveMeta?.installationId) {
      moveMetaCache.installationId = installationId;
      await db.saveMoveMeta({ installationId });
    }
    rebuildViewDoc();
  }

  async function executeSync(cfg, myGen, forceFullPull) {
    setStatus('syncing');

    let nextForceFullPull = forceFullPull;
    let pass = 0;
    let anyRemoteEntriesChanged = false;
    let anyRemoteSettingsChanged = false;
    let anyRemoteMoveSourceChanged = false;
    const remoteMoveDayDates = new Set();
    const remotePrecisionDates = new Set();

    try {
      while (pass < 2) {
        pass += 1;
        const sendable = outbox.filter((m) => isMutationSupportedByServer(m, serverCapabilities));
        inFlightIds = new Set(sendable.map((m) => m.id));
        const previousRev = lastSyncedRev;
        const pullSinceRev = nextForceFullPull ? 0 : lastSyncedRev;
        const wasMoveCapable = Boolean(serverCapabilities?.moveDays);
        const wasPrecisionCapable = Boolean(serverCapabilities?.precision);

        const res = await syncBatch({
          clientId: cfg.clientId,
          lastSyncedRev: pullSinceRev,
          mutations: sendable.map(stripLocalFields),
        });

        // Connection changed while the request was in flight: discard stale backend response.
        if (myGen !== connectionGen) {
          return false;
        }

        const nextCapabilities = normalizeCapabilities(res.capabilities);
        const nowMoveCapable = nextCapabilities.moveDays;
        const nowPrecisionCapable = nextCapabilities.precision;
        const appliedIds = res.appliedMutationIds || [];
        const sendableById = new Map(sendable.map((m) => [m.id, m]));
        const rawRejected = (res.rejectedMutations || []).filter((r) => r && sendableById.has(r.id));

        const doneIds = [...appliedIds];
        const newConflicts = [];
        const fatalRejected = [];

        for (const r of rawRejected) {
          const orig = sendableById.get(r.id);
          if (isMoveMutation(orig) && !isMutationSupportedByServer(orig, nextCapabilities)) {
            // Older server does not support this Move mutation yet: retain durably in outbox.
            continue;
          }
          if (r.conflict) {
            doneIds.push(r.id);
            newConflicts.push({
              id: r.id,
              type: orig.type,
              dateKey: orig.dateKey || null,
              reason: r.reason || 'edit_rev_conflict',
              error: r.error || 'Move conflict; review before applying.',
              mutation: stripLocalFields(orig),
              serverState: r.serverState ?? null,
              currentEpoch: r.currentEpoch ?? null,
              createdAt: Date.now(),
            });
          } else {
            doneIds.push(r.id);
            fatalRejected.push(r);
          }
        }

        const syncedAt = new Date().toISOString();
        const moveSource = res.moveSource !== undefined ? res.moveSource : undefined;

        const appliedPrecisionDates = new Set();
        for (const id of appliedIds) {
          const orig = sendableById.get(id);
          if (orig?.type === 'move.precisionPut' && orig.dateKey) {
            appliedPrecisionDates.add(orig.dateKey);
          }
        }

        const rawChangedPrecisionDates = Array.isArray(res.changes?.changedPrecisionDates)
          ? res.changes.changedPrecisionDates
          : [];
        const incomingMoveDaysByKey = new Map(
          (res.changes?.moveDays || []).filter((d) => d && d.dateKey).map((d) => [d.dateKey, d]),
        );
        // Echoed `changedPrecisionDates` from our own accepted `move.precisionPut` must not stale our fresh local cache
        // unless another device also altered that date's Move state.
        const stalePrecisionDates = rawChangedPrecisionDates.filter((dateKey) => {
          if (!appliedPrecisionDates.has(dateKey)) return true;
          const incomingDay = incomingMoveDaysByKey.get(dateKey);
          if (incomingDay && moveDaySemanticKey(incomingDay) !== moveDaySemanticKey(viewDoc.moveDays[dateKey])) {
            return true;
          }
          return false;
        });

        await db.applySyncResult({
          appliedMutationIds: doneIds,
          changes: res.changes ? { ...res.changes, changedPrecisionDates: stalePrecisionDates } : res.changes,
          serverRev: res.serverRev,
          syncedAt,
          moveSource,
          capabilities: nextCapabilities,
          conflicts: newConflicts,
        });

        const prevViewDoc = viewDoc;
        const doneSet = new Set(doneIds);
        outbox = outbox.filter((m) => !doneSet.has(m.id));
        if (newConflicts.length) {
          const existingIds = new Set(moveConflicts.map((c) => c.id));
          for (const c of newConflicts) {
            if (!existingIds.has(c.id)) moveConflicts.push(c);
          }
        }

        const entryChanges = res.changes?.entries || [];
        const settingChanges = res.changes?.settings || [];
        const moveDayChanges = res.changes?.moveDays || [];

        for (const e of entryChanges) {
          if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) {
            delete baseDoc.entries[e.dateKey];
          } else {
            baseDoc.entries[e.dateKey] = e.data;
          }
        }
        for (const s of settingChanges) {
          baseDoc.settings[s.section] = s.value;
        }
        for (const d of moveDayChanges) {
          if (d && d.dateKey) baseDoc.moveDays[d.dateKey] = d;
        }
        if (moveSource !== undefined) {
          baseDoc.moveSource = moveSource || emptyMoveSource();
        }

        serverCapabilities = nextCapabilities;
        lastSyncedRev = res.serverRev;
        lastSyncedAt = syncedAt;
        retryMs = 2000;

        const upgradedToMove = !wasMoveCapable && nowMoveCapable;
        const upgradedToPrecision = !wasPrecisionCapable && nowPrecisionCapable;
        const shouldBackfillMove =
          nowMoveCapable && !moveBackfilled && ((upgradedToMove && previousRev > 0) || pullSinceRev > 0);
        const newlyUnblockedMove =
          (upgradedToMove || upgradedToPrecision) &&
          outbox.some((m) => isMoveMutation(m) && isMutationSupportedByServer(m, serverCapabilities));

        if (nowMoveCapable && pullSinceRev === 0) {
          moveBackfilled = true;
          await db.saveMoveMeta({ moveBackfilled: true });
        }

        rebuildViewDoc();

        if (
          entryChanges.some(
            (e) =>
              JSON.stringify(prevViewDoc.entries[e.dateKey] ?? null) !==
              JSON.stringify(viewDoc.entries[e.dateKey] ?? null),
          )
        ) {
          anyRemoteEntriesChanged = true;
        }
        if (
          settingChanges.some(
            (s) =>
              JSON.stringify(prevViewDoc.settings[s.section] ?? null) !==
              JSON.stringify(viewDoc.settings[s.section] ?? null),
          )
        ) {
          anyRemoteSettingsChanged = true;
        }
        for (const d of moveDayChanges) {
          if (
            d &&
            d.dateKey &&
            moveDaySemanticKey(prevViewDoc.moveDays[d.dateKey]) !== moveDaySemanticKey(viewDoc.moveDays[d.dateKey])
          ) {
            remoteMoveDayDates.add(d.dateKey);
          }
        }
        for (const d of stalePrecisionDates) {
          remotePrecisionDates.add(d);
        }
        if (
          moveSource !== undefined &&
          moveSourceSemanticKey(prevViewDoc.moveSource) !== moveSourceSemanticKey(viewDoc.moveSource)
        ) {
          anyRemoteMoveSourceChanged = true;
        }

        if (pass === 1 && (shouldBackfillMove || newlyUnblockedMove)) {
          nextForceFullPull = shouldBackfillMove;
          continue;
        }

        const deferredCount = countDeferredMoveMutations();
        const errMsg = fatalRejected.length
          ? `The server refused ${fatalRejected.length} change(s), which were discarded: ${fatalRejected[0].error}`
          : deferredCount > 0
            ? 'Waiting for server update to sync automatic step history'
            : null;
        setStatus('synced', errMsg);

        const remoteMoveDatesList = [...remoteMoveDayDates];
        const remotePrecisionDatesList = [...remotePrecisionDates];
        const receivedRemoteData =
          anyRemoteEntriesChanged ||
          anyRemoteSettingsChanged ||
          remoteMoveDatesList.length > 0 ||
          remotePrecisionDatesList.length > 0 ||
          anyRemoteMoveSourceChanged;

        if (
          remoteMoveDatesList.length > 0 ||
          remotePrecisionDatesList.length > 0 ||
          anyRemoteMoveSourceChanged ||
          newConflicts.length > 0
        ) {
          emitMoveChange({
            changedDates: remoteMoveDatesList,
            changedPrecisionDates: remotePrecisionDatesList,
            sourceChanged: anyRemoteMoveSourceChanged,
            conflictsChanged: newConflicts.length > 0,
            reason: newConflicts.length > 0 ? 'conflict' : 'remote',
          });
        }

        if (receivedRemoteData || fatalRejected.length > 0 || newConflicts.length > 0) {
          emitRemoteChange({
            entriesChanged: anyRemoteEntriesChanged,
            settingsChanged: anyRemoteSettingsChanged,
            moveDaysChanged: remoteMoveDatesList.length > 0,
            changedPrecisionDates: remotePrecisionDatesList,
            moveSourceChanged: anyRemoteMoveSourceChanged,
            conflictsChanged: newConflicts.length > 0,
          });
        }

        return true;
      }
      return true;
    } catch (err) {
      if (myGen !== connectionGen) return false;
      if (err.code === 'AUTH' || err.status === 401) {
        setStatus('auth-required', 'Invalid or missing API token');
      } else if (err.code === 'UNCONFIGURED') {
        setStatus('unconfigured', 'Server URL not configured');
      } else if (err.code === 'NETWORK' || err.status === 0) {
        setStatus('offline', err.message);
        scheduleRetry();
      } else {
        setStatus('error', err.message);
        scheduleRetry();
      }
      return false;
    }
  }

  /** @returns {Promise<boolean>} */
  async function syncNow({ forceFullPull = false } = {}) {
    if (!db) return false;
    const cfg = getConnectionConfig();
    if (resolveBaseUrl(cfg) === null) {
      setStatus('unconfigured', 'Set your server URL in Data → Server connection');
      return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return false;
    }
    if (inFlightSync && inFlightGen === connectionGen) {
      if (forceFullPull) queuedForceFullPull = true;
      if (!queuedSync) {
        const expectedGen = connectionGen;
        queuedSync = inFlightSync.then(() => {
          const nextForce = queuedForceFullPull;
          queuedSync = null;
          queuedForceFullPull = false;
          if (expectedGen !== connectionGen) return false;
          return syncNow({ forceFullPull: nextForce });
        });
      }
      const pending = queuedSync;
      return pending;
    }

    const myGen = connectionGen;
    clearTimeout(syncTimer);
    clearTimeout(retryTimer);
    let resolveRun;
    const runPromise = new Promise((resolve) => {
      resolveRun = resolve;
    });
    inFlightSync = runPromise;
    inFlightGen = myGen;

    let ok = false;
    try {
      ok = await executeSync(cfg, myGen, forceFullPull);
    } finally {
      if (inFlightSync === runPromise) {
        inFlightIds = new Set();
        inFlightSync = null;
        inFlightGen = -1;
      }
      resolveRun(ok);
    }
    return ok;
  }

  function stopLiveEvents() {
    clearTimeout(sseReconnectTimer);
    if (sseAbort) {
      sseAbort.abort();
      sseAbort = null;
    }
  }

  function startLiveEvents() {
    stopLiveEvents();
    const cfg = getConnectionConfig();
    if (resolveBaseUrl(cfg) === null) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const ac = new AbortController();
    sseAbort = ac;

    streamEvents({
      signal: ac.signal,
      onOpen() {
        sseRetryMs = 1500;
      },
      onEvent(eventName, data) {
        if (eventName === 'ready' && data?.rev > lastSyncedRev) {
          scheduleSync(20);
        } else if (eventName === 'sync' && data?.rev > lastSyncedRev) {
          if (data.sourceClientId !== cfg.clientId) {
            scheduleSync(20);
          }
        }
      },
    })
      .then(() => {
        if (ac.signal.aborted) return;
        scheduleSseReconnect();
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        if (err.code === 'AUTH' || err.status === 401 || err.code === 'UNCONFIGURED') return;
        scheduleSseReconnect();
      });
  }

  function scheduleSseReconnect() {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = setTimeout(() => {
      startLiveEvents();
    }, sseRetryMs);
    sseRetryMs = Math.min(30_000, sseRetryMs * 2);
  }

  async function init() {
    db = await openLocalDb();
    const cfg = getConnectionConfig();
    activeBackendKey = computeBackendKey(cfg.serverUrl, cfg.isNative);

    let snap = await db.loadSnapshot({ backendKey: activeBackendKey });
    if (snap.moveMeta?.backendKey && snap.moveMeta.backendKey !== activeBackendKey) {
      await db.isolateBackend(snap.moveMeta.backendKey, activeBackendKey);
      snap = await db.loadSnapshot({ backendKey: activeBackendKey });
    } else if (!snap.moveMeta?.backendKey) {
      await db.saveMoveMeta({ backendKey: activeBackendKey });
    }

    await hydrateFromSnapshot(snap, cfg);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        retryMs = 2000;
        syncNow();
        startLiveEvents();
      });
      window.addEventListener('offline', () => {
        stopLiveEvents();
        setStatus('offline');
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          syncNow();
          if (!sseAbort) startLiveEvents();
        }
      });
    }

    // Attempt initial sync (if offline with cached data, UI still renders immediately)
    if (resolveBaseUrl(cfg) !== null) {
      await syncNow();
      startLiveEvents();
    } else {
      setStatus('unconfigured');
    }

    return viewDoc;
  }

  async function enqueue(mutation, { schedule = true } = {}) {
    const full = {
      id: genId(),
      createdAt: nextCreatedAt(),
      clientUpdatedAt: new Date().toISOString(),
      backendKey: activeBackendKey,
      ...mutation,
    };
    await db.saveOutboxMutation(full);
    outbox.push(full);
    rebuildViewDoc();
    emitStatus();
    if (schedule) scheduleSync(50);
    return full;
  }

  /**
   * Commits a batch of native sensor snapshots atomically into IndexedDB (coalescing consecutive unsent snapshots
   * for the same `(dateKey, generation, sourceEpoch)`) before the caller acknowledges native storage.
   * @param {Array<Record<string, any>>} snapshots
   * @param {{ handoffMeta?: Record<string, unknown> | null, schedule?: boolean, deferPrecisionRefresh?: boolean }} [options]
   */
  async function commitMoveSnapshotsBatch(
    snapshots,
    { handoffMeta = null, schedule = true, deferPrecisionRefresh = false } = {},
  ) {
    if (!db) throw new Error('Store not initialized');
    const list = Array.isArray(snapshots) ? snapshots : [];
    const working = [...outbox];
    const removeIds = new Set();
    const putMap = new Map();
    const changedDates = new Set();
    let changedCount = 0;

    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const baseDay = baseDoc.moveDays[raw.dateKey];
      // Skip snapshots already reflected in synced server state (idempotent crash replay).
      if (
        baseDay &&
        baseDay.generation === raw.generation &&
        baseDay.sourceEpoch === raw.sourceEpoch &&
        raw.seq <= baseDay.lastSeq
      ) {
        continue;
      }
      if (baseDay && raw.generation < baseDay.generation) continue;

      const candidate = {
        id: raw.id || genId(),
        type: 'move.snapshot',
        dateKey: raw.dateKey,
        generation: raw.generation,
        sourceEpoch: raw.sourceEpoch,
        seq: raw.seq,
        measuredSteps: raw.measuredSteps,
        ...(raw.coverage !== undefined ? { coverage: raw.coverage } : {}),
        createdAt: nextCreatedAt(),
        clientUpdatedAt: raw.clientUpdatedAt || new Date().toISOString(),
        backendKey: activeBackendKey,
      };

      const outcome = coalesceSnapshotIntoOutbox(working, candidate, inFlightIds);
      if (outcome.action === 'noop') continue;
      if (outcome.action === 'replace') {
        if (putMap.has(outcome.removeId)) putMap.delete(outcome.removeId);
        else removeIds.add(outcome.removeId);
        working[outcome.index] = outcome.mutation;
        putMap.set(outcome.mutation.id, outcome.mutation);
      } else {
        working.push(outcome.mutation);
        putMap.set(outcome.mutation.id, outcome.mutation);
      }
      changedDates.add(candidate.dateKey);
      changedCount += 1;
    }

    if (removeIds.size > 0 || putMap.size > 0 || handoffMeta) {
      await db.saveOutboxBatch({
        removeIds: [...removeIds],
        put: [...putMap.values()],
        moveMetaPatch: handoffMeta,
      });
    }

    if (changedCount > 0) {
      outbox = working;
      rebuildViewDoc();
      emitStatus();
      emitMoveChange({
        changedDates: [...changedDates],
        sourceChanged: false,
        conflictsChanged: false,
        reason: 'local',
        ...(deferPrecisionRefresh ? { deferPrecisionRefresh: true } : {}),
      });
      if (schedule) scheduleSync(50);
    }

    return { committed: changedCount, changedDates: [...changedDates] };
  }

  /**
   * @param {Record<string, any>} snapshot
   * @param {{ handoffMeta?: Record<string, unknown> | null, schedule?: boolean }} [options]
   */
  async function commitMoveSnapshot(snapshot, options = {}) {
    return commitMoveSnapshotsBatch([snapshot], options);
  }

  async function commitMoveCorrection(op) {
    const day = viewDoc.moveDays[op.dateKey] || null;
    const generation = op.generation ?? (day ? day.generation : 0);
    const sourceEpoch = op.sourceEpoch ?? (day ? day.sourceEpoch : 0);
    const baseEditRev = op.baseEditRev ?? (day ? day.editRev : 0);
    const payload = {
      type: 'move.correct',
      dateKey: op.dateKey,
      generation,
      sourceEpoch,
      baseEditRev,
      ...(op.resetAdjustment === true
        ? { resetAdjustment: true }
        : {
            desiredSteps: op.desiredSteps,
            observedMeasured: op.observedMeasured ?? computeMeasuredSteps(day),
          }),
      ...(op.clientUpdatedAt ? { clientUpdatedAt: op.clientUpdatedAt } : {}),
    };
    const m = await enqueue(payload);
    emitMoveChange({
      changedDates: [op.dateKey],
      sourceChanged: false,
      conflictsChanged: false,
      reason: 'local',
    });
    return m;
  }

  async function commitMoveClear(op) {
    const day = viewDoc.moveDays[op.dateKey] || null;
    const payload = {
      type: 'move.clear',
      dateKey: op.dateKey,
      generation: op.generation ?? (day ? day.generation : 0),
      baseEditRev: op.baseEditRev ?? (day ? day.editRev : 0),
      ...(op.clientUpdatedAt ? { clientUpdatedAt: op.clientUpdatedAt } : {}),
    };
    const m = await enqueue(payload);
    if (db?.deletePrecisionCache) {
      await db.deletePrecisionCache(op.dateKey);
    }
    emitMoveChange({
      changedDates: [op.dateKey],
      changedPrecisionDates: [op.dateKey],
      sourceChanged: false,
      conflictsChanged: false,
      reason: 'local',
    });
    return m;
  }

  /**
   * Queues a coalesced `move.precisionPut` mutation and updates the local `precision_cache` immediately.
   * Large minute arrays never enter routine sync pulls; they sync up via outbox and are lazy-fetched on other devices.
   */
  async function commitMovePrecision(op, { schedule = true } = {}) {
    if (!db) throw new Error('Store not initialized');
    const dateKey = op?.dateKey;
    if (!dateKey) return null;
    const day = viewDoc.moveDays[dateKey] || null;
    const generation = op.generation ?? (day ? day.generation : 0);
    if (day && generation < day.generation) return null;

    const cleanBuckets = sanitizeMinuteBuckets(op.buckets);
    const cleanHourly =
      cleanBuckets.length > 0
        ? (() => {
            const rolled = rollupMinutesToHourly(cleanBuckets);
            return { steps: rolled.hourlySteps, activeDurationMs: rolled.hourlyDurationMs };
          })()
        : sanitizeHourlyRollup(op.hourly);

    const hasDetail = cleanBuckets.length > 0 || cleanHourly.steps.some((v) => v > 0);
    if (!hasDetail) return null;

    const nowIso = op.clientUpdatedAt || new Date().toISOString();
    const candidate = {
      id: op.id || genId(),
      type: 'move.precisionPut',
      dateKey,
      generation,
      buckets: cleanBuckets,
      hourly: cleanHourly,
      ...(op.coverage !== undefined ? { coverage: op.coverage } : {}),
      createdAt: nextCreatedAt(),
      clientUpdatedAt: nowIso,
      backendKey: activeBackendKey,
    };

    const working = [...outbox];
    const outcome = coalescePrecisionIntoOutbox(working, candidate, inFlightIds);
    const removeIds = [];
    if (outcome.action === 'replace') {
      removeIds.push(outcome.removeId);
      working[outcome.index] = outcome.mutation;
    } else {
      working.push(outcome.mutation);
    }

    await db.saveOutboxBatch({ removeIds, put: [outcome.mutation] });
    const cachedRecord = {
      dateKey,
      generation: outcome.mutation.generation,
      rev: lastSyncedRev,
      buckets: outcome.mutation.buckets,
      hourly: outcome.mutation.hourly,
      coverage: outcome.mutation.coverage ?? null,
      updatedAt: nowIso,
      deletedAt: null,
      stale: false,
      missing: false,
      localPending: true,
      fetchedAt: nowIso,
    };
    await db.putPrecisionCache(cachedRecord);

    outbox = working;
    emitStatus();
    emitMoveChange({
      changedDates: [dateKey],
      changedPrecisionDates: [dateKey],
      sourceChanged: false,
      conflictsChanged: false,
      reason: 'local',
    });
    if (schedule) scheduleSync(120);
    return outcome.mutation;
  }

  /**
   * Lazy-reads a single date's precision detail:
   * 1. Returns pending local outbox precision if unsynced.
   * 2. Returns fresh IndexedDB `precision_cache` entry when not marked stale and matching current generation.
   * 3. Fetches ONLY `GET /api/v1/precision/:dateKey` on demand, caching the result (or 404 absence) in IndexedDB.
   * 4. Falls back gracefully offline (cached copy if available, else `offline-uncached`).
   */
  async function getDayPrecision(dateKey, { forceRefresh = false } = {}) {
    if (!db || !dateKey) return { status: 'empty', data: null };
    const day = viewDoc.moveDays[dateKey] || null;
    const minGen = day ? day.generation : 0;

    if (day?.clearedAt) {
      return { status: 'empty', data: null };
    }

    // Check unsent local outbox for this date (respecting any intervening clear).
    for (let i = outbox.length - 1; i >= 0; i -= 1) {
      const m = outbox[i];
      if (m.dateKey !== dateKey) continue;
      if (m.type === 'move.clear') return { status: 'empty', data: null };
      if (m.type === 'move.precisionPut' && (m.generation ?? 0) >= minGen) {
        return {
          status: 'ready',
          fromCache: true,
          data: {
            dateKey,
            generation: m.generation ?? 0,
            rev: lastSyncedRev,
            buckets: m.buckets || [],
            hourly: m.hourly || emptyHourlyRollup(),
            coverage: m.coverage ?? null,
            updatedAt: m.clientUpdatedAt,
            deletedAt: null,
          },
        };
      }
    }

    const cached = await db.getPrecisionCache(dateKey);
    const cacheGenValid = Boolean(cached && (cached.generation ?? 0) >= minGen);
    if (cached && cacheGenValid && !cached.stale && !forceRefresh) {
      if (cached.missing) return { status: 'empty', data: null, fromCache: true };
      return { status: 'ready', data: cached, fromCache: true };
    }

    const cfg = getConnectionConfig();
    const isUnconfigured = resolveBaseUrl(cfg) === null;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const serverLacksPrecision = serverCapabilities != null && !serverCapabilities.precision;

    if (isUnconfigured || isOffline || serverLacksPrecision) {
      if (cached && cacheGenValid && !cached.missing) {
        return { status: 'ready', data: cached, fromCache: true, offlineStale: Boolean(cached.stale) };
      }
      if (isOffline && !isUnconfigured) {
        return { status: 'offline-uncached', data: null };
      }
      return { status: 'empty', data: null };
    }

    const existingPromise = inFlightPrecisionFetches.get(dateKey);
    if (existingPromise) return existingPromise;

    const myGen = connectionGen;
    const fetchPromise = (async () => {
      try {
        const fetched = await fetchPrecisionDay(dateKey);
        if (myGen !== connectionGen) {
          return { status: 'empty', data: null };
        }
        const fetchedAt = new Date().toISOString();
        if (!fetched || fetched.deletedAt) {
          await db.putPrecisionCache({
            dateKey,
            generation: minGen,
            rev: lastSyncedRev,
            buckets: [],
            hourly: emptyHourlyRollup(),
            coverage: null,
            updatedAt: fetchedAt,
            deletedAt: null,
            stale: false,
            missing: true,
            fetchedAt,
          });
          return { status: 'empty', data: null, fromCache: false };
        }
        const record = {
          ...fetched,
          stale: false,
          missing: false,
          fetchedAt,
        };
        await db.putPrecisionCache(record);
        return { status: 'ready', data: record, fromCache: false };
      } catch (err) {
        if (cached && cacheGenValid && !cached.missing) {
          return { status: 'ready', data: cached, fromCache: true, offlineStale: true };
        }
        return { status: 'offline-uncached', data: null, error: err?.message || 'Unavailable' };
      } finally {
        inFlightPrecisionFetches.delete(dateKey);
      }
    })();

    inFlightPrecisionFetches.set(dateKey, fetchPromise);
    return fetchPromise;
  }

  function getMoveMeta(key) {
    return key == null ? { ...moveMetaCache } : moveMetaCache[key];
  }

  async function saveMoveMeta(patch = {}) {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete moveMetaCache[k];
      else moveMetaCache[k] = v;
    }
    if (db) await db.saveMoveMeta(patch);
  }

  async function commitMoveTransfer(op = {}) {
    const payload = {
      type: 'move.transfer',
      installationId: op.installationId || installationId || getConnectionConfig().clientId,
      ...(op.deviceLabel !== undefined ? { deviceLabel: op.deviceLabel } : {}),
      expectedEpoch: op.expectedEpoch ?? (viewDoc.moveSource?.countingEpoch || 0),
      ...(op.clientUpdatedAt ? { clientUpdatedAt: op.clientUpdatedAt } : {}),
    };
    const m = await enqueue(payload);
    emitMoveChange({
      changedDates: Object.keys(viewDoc.moveDays),
      sourceChanged: true,
      conflictsChanged: false,
      reason: 'local',
    });
    return m;
  }

  async function dismissMoveConflict(id) {
    const idx = moveConflicts.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    const removed = moveConflicts[idx];
    if (db) await db.deleteMoveConflict(id);
    moveConflicts.splice(idx, 1);
    emitStatus();
    emitMoveChange({
      changedDates: removed.dateKey ? [removed.dateKey] : [],
      sourceChanged: false,
      conflictsChanged: true,
      reason: 'conflict',
    });
    return true;
  }

  async function resolveMoveConflict(id, resolution = 'keep_server') {
    const conflict = moveConflicts.find((c) => c.id === id);
    if (!conflict) return false;
    await dismissMoveConflict(id);
    if (resolution !== 'apply_mine') return true;

    const orig = conflict.mutation || {};
    if (conflict.type === 'move.correct' && conflict.dateKey) {
      await commitMoveCorrection({
        dateKey: conflict.dateKey,
        ...(orig.resetAdjustment === true ? { resetAdjustment: true } : { desiredSteps: orig.desiredSteps }),
      });
    } else if (conflict.type === 'move.clear' && conflict.dateKey) {
      await commitMoveClear({ dateKey: conflict.dateKey });
    } else if (conflict.type === 'move.transfer') {
      await commitMoveTransfer({
        installationId: orig.installationId,
        deviceLabel: orig.deviceLabel,
      });
    }
    return true;
  }

  /**
   * Commits field-level entry changes (map of `{ [dateKey]: nextEntryOrUndefined }`)
   * computed against the current `viewDoc.entries`.
   */
  async function commitEntries(updatedEntriesByKey) {
    const mutations = [];
    for (const [dateKey, nextEntry] of Object.entries(updatedEntriesByKey)) {
      const prevEntry = viewDoc.entries[dateKey];
      const fields = diffEntryPatch(prevEntry, nextEntry);
      if (!fields) continue;
      mutations.push({ type: 'entry.patch', dateKey, fields });
    }
    for (const m of mutations) {
      await enqueue(m);
    }
    return mutations.length;
  }

  /**
   * Commits property-level settings updates (`{ profile?: {...}, objectives?: {...} }`).
   */
  async function commitSettings(sectionsPatch) {
    await enqueue({ type: 'settings.patch', sections: sectionsPatch });
  }

  /**
   * Imports a backup JSON document (uses fast server import when online,
   * falls back to queued offline mutations if unreachable).
   */
  async function importBackup(doc, { importSettings = true } = {}) {
    const cfg = getConnectionConfig();
    const canCallServer =
      resolveBaseUrl(cfg) !== null && (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (canCallServer) {
      try {
        // Flush any pending local edits first so nothing is lost
        if (outbox.length) await syncNow();
        const res = await importDocument(doc, { mode: 'merge', importSettings });
        await syncNow();
        return { mode: 'server', backup: res?.backup || null };
      } catch (err) {
        if (err.code === 'AUTH' || err.status === 401) throw err;
        // Fall through to offline queueing on network errors
      }
    }

    for (const [dateKey, entryData] of Object.entries(doc.entries || {})) {
      if (entryData && typeof entryData === 'object') {
        await enqueue({ type: 'entry.patch', dateKey, fields: entryData });
      }
    }
    if (importSettings && doc.settings && typeof doc.settings === 'object') {
      await enqueue({ type: 'settings.patch', sections: doc.settings });
    }
    return { mode: 'offline-queued' };
  }

  /**
   * Updates server URL / API token. When switching servers, stops active uploads/streams immediately,
   * isolates the previous backend's outbox so it is never uploaded to the new server, clears cached
   * server state, and reconnects.
   */
  async function updateConnection({ serverUrl, apiToken, adoptUnconfigured = false }) {
    const prev = getConnectionConfig();
    const next = saveConnectionConfig({ serverUrl, apiToken });
    const prevKey = computeBackendKey(prev.serverUrl, prev.isNative);
    const nextKey = computeBackendKey(next.serverUrl, next.isNative);
    const serverChanged = prevKey !== nextKey;

    stopLiveEvents();
    clearTimeout(syncTimer);
    clearTimeout(retryTimer);
    queuedSync = null;
    queuedForceFullPull = false;

    if (serverChanged && db) {
      connectionGen += 1;
      activeBackendKey = nextKey;
      await db.isolateBackend(prevKey, nextKey, { adoptUnconfigured });
      const snap = await db.loadSnapshot({ backendKey: activeBackendKey });
      await hydrateFromSnapshot(snap, next);
      emitStatus();
    }

    if (resolveBaseUrl(next) === null) {
      setStatus('unconfigured');
      return { ok: false, reason: 'unconfigured' };
    }

    const ok = await syncNow();
    if (ok) startLiveEvents();
    return { ok, status: getStatus() };
  }

  return {
    init,
    get doc() {
      return viewDoc;
    },
    getStatus,
    getMoveDay(dateKey) {
      return viewDoc.moveDays[dateKey] || null;
    },
    getMoveSource() {
      return viewDoc.moveSource;
    },
    getServerCapabilities() {
      return serverCapabilities ? { ...serverCapabilities } : null;
    },
    getMoveConflicts() {
      return moveConflicts.map((c) => deepClone(c));
    },
    getInstallationId() {
      return installationId;
    },
    getBackendKey() {
      return activeBackendKey;
    },
    syncNow,
    commitEntries,
    async commitEntryPatch(dateKey, fields, id, editMs) {
      if (outbox.some((mutation) => mutation.id === id)) return;
      await enqueue({ type: 'entry.patch', dateKey, fields, id, clientUpdatedAt: new Date(editMs).toISOString() });
    },
    commitSettings,
    commitMoveSnapshot,
    commitMoveSnapshotsBatch,
    commitMoveCorrection,
    commitMoveClear,
    commitMoveTransfer,
    commitMovePrecision,
    getDayPrecision,
    getMoveMeta,
    saveMoveMeta,
    dismissMoveConflict,
    resolveMoveConflict,
    importBackup,
    updateConnection,
    testConnection: checkHealth,
    getConnectionConfig,
    apiRequest,
    onStatus(fn) {
      statusListeners.add(fn);
      return () => statusListeners.delete(fn);
    },
    onRemoteChange(fn) {
      remoteChangeListeners.add(fn);
      return () => remoteChangeListeners.delete(fn);
    },
    onMoveChange(fn) {
      moveChangeListeners.add(fn);
      return () => moveChangeListeners.delete(fn);
    },
    destroy() {
      connectionGen += 1;
      queuedSync = null;
      queuedForceFullPull = false;
      stopLiveEvents();
      clearTimeout(syncTimer);
      clearTimeout(retryTimer);
      db?.close?.();
    },
  };
}
