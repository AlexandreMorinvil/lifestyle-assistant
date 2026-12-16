// @ts-check
// Thin Capacitor adapter for the native Android Pedometer plugin.
// In regular browsers (!isNative or plugin absent), operates as a read/edit-only non-counting adapter.
import { isCapacitorNative } from './config.js';

const UNSUPPORTED_CAPABILITIES = Object.freeze({
  supported: false,
  native: false,
  hasStepCounter: false,
  hasStepDetector: false,
  hasAccelerometer: false,
  recommendedMode: 'none',
  supportedModes: [],
});

const UNSUPPORTED_STATUS = Object.freeze({
  supported: false,
  enabled: false,
  running: false,
  paused: false,
  mode: 'none',
  countingEpoch: 0,
  installationId: null,
  todayDateKey: null,
  todayMeasuredSteps: 0,
  lastSnapshotAt: null,
  sensitivityNormal: 50,
  sensitivitySaving: 50,
  sleepEnabled: false,
  preferStepDetector: false,
  sensorWarning: null,
});

const UNSUPPORTED_PERMISSIONS = Object.freeze({
  supported: false,
  activityRecognition: 'unavailable',
  notifications: 'unavailable',
  batteryOptimizationIgnored: false,
});

function getPlugin() {
  if (!isCapacitorNative()) return null;
  return /** @type {any} */ (globalThis).window?.Capacitor?.Plugins?.Pedometer || null;
}

export function isPedometerSupported() {
  return Boolean(getPlugin());
}

export async function getCapabilities() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getCapabilities !== 'function') {
    return { ...UNSUPPORTED_CAPABILITIES, supportedModes: [] };
  }
  try {
    const res = await plugin.getCapabilities();
    return {
      supported: true,
      native: true,
      hasStepCounter: Boolean(res?.hasStepCounter),
      hasStepDetector: Boolean(res?.hasStepDetector),
      hasAccelerometer: Boolean(res?.hasAccelerometer),
      recommendedMode: typeof res?.recommendedMode === 'string' ? res.recommendedMode : 'none',
      supportedModes: Array.isArray(res?.supportedModes) ? [...res.supportedModes] : [],
    };
  } catch {
    return { ...UNSUPPORTED_CAPABILITIES, supportedModes: [] };
  }
}

export async function getStatus() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getStatus !== 'function') {
    return { ...UNSUPPORTED_STATUS };
  }
  try {
    const res = await plugin.getStatus();
    return {
      supported: true,
      enabled: Boolean(res?.enabled),
      running: Boolean(res?.running),
      paused: Boolean(res?.paused),
      mode: typeof res?.mode === 'string' ? res.mode : 'none',
      countingEpoch: Number.isFinite(Number(res?.countingEpoch)) ? Number(res.countingEpoch) : 0,
      installationId: typeof res?.installationId === 'string' ? res.installationId : null,
      todayDateKey: typeof res?.todayDateKey === 'string' ? res.todayDateKey : null,
      todayMeasuredSteps: Number.isFinite(Number(res?.todayMeasuredSteps)) ? Number(res.todayMeasuredSteps) : 0,
      lastSnapshotAt: typeof res?.lastSnapshotAt === 'string' ? res.lastSnapshotAt : null,
      sensitivityNormal: Number.isFinite(Number(res?.sensitivityNormal)) ? Number(res.sensitivityNormal) : 50,
      sensitivitySaving: Number.isFinite(Number(res?.sensitivitySaving)) ? Number(res.sensitivitySaving) : 50,
      sleepEnabled: res?.sleepEnabled != null ? Boolean(res.sleepEnabled) : false,
      preferStepDetector: Boolean(res?.preferStepDetector),
      sensorWarning: typeof res?.sensorWarning === 'string' && res.sensorWarning ? res.sensorWarning : null,
    };
  } catch {
    return { ...UNSUPPORTED_STATUS };
  }
}

export async function getPermissionsStatus() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getPermissionsStatus !== 'function') {
    return { ...UNSUPPORTED_PERMISSIONS };
  }
  try {
    const res = await plugin.getPermissionsStatus();
    return {
      supported: true,
      activityRecognition: res?.activityRecognition || 'unavailable',
      notifications: res?.notifications || 'unavailable',
      batteryOptimizationIgnored: Boolean(res?.batteryOptimizationIgnored),
    };
  } catch {
    return { ...UNSUPPORTED_PERMISSIONS };
  }
}

export async function requestActivityPermission() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.requestActivityPermission !== 'function') {
    return { granted: false, status: 'unavailable' };
  }
  return plugin.requestActivityPermission();
}

export async function requestNotificationPermission() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.requestNotificationPermission !== 'function') {
    return { granted: false, status: 'unavailable' };
  }
  return plugin.requestNotificationPermission();
}

export async function openAppSettings() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.openAppSettings !== 'function') return;
  await plugin.openAppSettings();
}

export async function openBatterySettings() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.openBatterySettings !== 'function') return;
  await plugin.openBatterySettings();
}

/** @param {Record<string, unknown>} [options] */
export async function enableCounting(options = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.enableCounting !== 'function') {
    return { ok: false, running: false, reason: 'unsupported' };
  }
  return plugin.enableCounting(options);
}

/** @param {Record<string, unknown>} [options] */
export async function pauseCounting(options = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.pauseCounting !== 'function') {
    return { ok: false, paused: false, reason: 'unsupported' };
  }
  return plugin.pauseCounting(options);
}

/** @param {Record<string, unknown>} [options] */
export async function resumeCounting(options = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.resumeCounting !== 'function') {
    return { ok: false, running: false, reason: 'unsupported' };
  }
  return plugin.resumeCounting(options);
}

/** @param {Record<string, unknown>} [options] */
export async function disableCounting(options = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.disableCounting !== 'function') {
    return { ok: false, enabled: false, reason: 'unsupported' };
  }
  return plugin.disableCounting(options);
}

/** @param {{ afterSeq?: number }} [options] */
export async function drainPendingSnapshots(options = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.drainPendingSnapshots !== 'function') {
    return { snapshots: [], latestSeq: 0 };
  }
  const res = await plugin.drainPendingSnapshots(options);
  const snapshots = Array.isArray(res?.snapshots) ? res.snapshots : [];
  const latestSeq = Number.isFinite(Number(res?.latestSeq))
    ? Number(res.latestSeq)
    : snapshots.reduce((max, s) => Math.max(max, Number(s?.seq) || 0), 0);
  return { snapshots, latestSeq };
}

/** @param {{ upToSeq: number, ids?: string[] }} options */
export async function acknowledgeSnapshots(options) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.acknowledgeSnapshots !== 'function') {
    return { ok: false };
  }
  return plugin.acknowledgeSnapshots(options);
}

/** @param {{ dateKey: string, generation: number }} options */
export async function mirrorDayClear(options) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.mirrorDayClear !== 'function') {
    return { ok: false };
  }
  return plugin.mirrorDayClear(options);
}

/** @param {{ countingEpoch: number, activeInstallationId: string | null, isActivePhone: boolean }} options */
export async function mirrorEpochTransfer(options) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.mirrorEpochTransfer !== 'function') {
    return { ok: false };
  }
  return plugin.mirrorEpochTransfer(options);
}

/** @param {number} strideCm */
export async function setStepLengthCm(strideCm) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.setStepLengthCm !== 'function') {
    return { ok: false };
  }
  return plugin.setStepLengthCm({ strideCm });
}

/** @param {Record<string, unknown>} prefs */
export async function setTrackingPreferences(prefs) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.setTrackingPreferences !== 'function') {
    return { ok: false };
  }
  return plugin.setTrackingPreferences(prefs);
}

export async function consumePendingAction() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.consumePendingAction !== 'function') return null;
  try {
    const res = await plugin.consumePendingAction();
    return res?.action || null;
  } catch {
    return null;
  }
}

/**
 * Reads sparse 1-minute buckets and 24-hour rollups for one local calendar date from native SQLite.
 * @param {string} dateKey 'YYYY-MM-DD'
 */
export async function getDayPrecision(dateKey) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.getDayPrecision !== 'function') return null;
  try {
    const res = await plugin.getDayPrecision({ dateKey });
    if (!res || res.ok === false) return null;
    return {
      dateKey: typeof res.dateKey === 'string' ? res.dateKey : dateKey,
      generation: Number.isInteger(Number(res.generation)) ? Number(res.generation) : 0,
      sourceEpoch: Number.isInteger(Number(res.sourceEpoch)) ? Number(res.sourceEpoch) : 0,
      buckets: Array.isArray(res.buckets) ? res.buckets : [],
      hourly: res.hourly && typeof res.hourly === 'object' ? res.hourly : null,
      coverage: res.coverage && typeof res.coverage === 'object' ? res.coverage : null,
      clientUpdatedAt: typeof res.clientUpdatedAt === 'string' ? res.clientUpdatedAt : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Lists recent local calendar dates with native minute/hourly data (newest first, bounded by `limit`).
 * @param {{ limit?: number }} [options]
 * @returns {Promise<string[]>}
 */
export async function listPrecisionDates({ limit = 30 } = {}) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.listPrecisionDates !== 'function') return [];
  try {
    const res = await plugin.listPrecisionDates({ limit });
    return Array.isArray(res?.dates) ? res.dates.filter((d) => typeof d === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Registers a Capacitor plugin event listener with safe unsubscribe even if removed before `addListener` resolves.
 * @param {string} eventName
 * @param {(payload: any) => void} callback
 * @returns {() => void}
 */
function addPluginListener(eventName, callback) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  let removed = false;
  /** @type {{ remove?: () => void } | null} */
  let handle = null;
  Promise.resolve(
    plugin.addListener(eventName, (payload) => {
      if (!removed) callback(payload);
    }),
  )
    .then((h) => {
      if (removed) {
        try {
          h?.remove?.();
        } catch {
          /* listener already gone */
        }
      } else {
        handle = h;
      }
    })
    .catch(() => {});

  return () => {
    removed = true;
    try {
      handle?.remove?.();
    } catch {
      /* listener already gone */
    }
    handle = null;
  };
}

/** @param {(snapshot: any) => void} callback */
export function onStepSnapshot(callback) {
  return addPluginListener('stepSnapshot', callback);
}

/** @param {(state: any) => void} callback */
export function onTrackingStateChange(callback) {
  return addPluginListener('trackingState', callback);
}

/** @param {(action: string, payload?: any) => void} callback */
export function onPedometerAction(callback) {
  return addPluginListener('pedometerAction', (payload) => {
    if (payload?.action) callback(payload.action, payload);
  });
}

/** @type {WeakSet<object>} */
const drainingStores = new WeakSet();

/**
 * Durable native-to-IndexedDB snapshot handoff:
 * 1. Drains pending cumulative snapshots from native SQLite.
 * 2. Persists them atomically into IndexedDB (outbox + handoff cursor) BEFORE acknowledging native.
 * 3. Only calls `acknowledgeSnapshots` after IndexedDB commit succeeds.
 * If the app crashes or ack fails before step 3 finishes, the next launch replays idempotently via `(generation, sourceEpoch, seq)`.
 * @param {{ commitMoveSnapshotsBatch: Function }} store
 * @param {{ schedule?: boolean, deferPrecisionRefresh?: boolean }} [options]
 */
export async function handoffPendingSnapshots(store, { schedule = true, deferPrecisionRefresh = false } = {}) {
  if (!isPedometerSupported()) return { drained: 0, committed: 0, latestSeq: 0 };
  if (drainingStores.has(store)) return { drained: 0, committed: 0, latestSeq: 0, skipped: true };
  drainingStores.add(store);
  try {
    const { snapshots, latestSeq } = await drainPendingSnapshots();
    if (!snapshots.length) return { drained: 0, committed: 0, latestSeq };

    const { committed, changedDates = [] } = await store.commitMoveSnapshotsBatch(snapshots, {
      schedule,
      deferPrecisionRefresh,
      handoffMeta: {
        lastNativeHandoffSeq: latestSeq,
        lastNativeHandoffAt: new Date().toISOString(),
      },
    });

    await acknowledgeSnapshots({
      upToSeq: latestSeq,
      ids: snapshots.map((s) => s?.id).filter(Boolean),
    });

    return { drained: snapshots.length, committed, changedDates, latestSeq };
  } finally {
    drainingStores.delete(store);
  }
}
