// @ts-check
// Cached native pedometer runtime state, Home/Overview status helpers, and counting lifecycle actions.
import * as Act from '../../../shared/activity.js';
import { computeMeasuredSteps } from '../../../shared/move-reconcile.js';
import * as Pedometer from '../../pedometer-bridge.js';
import * as AndroidPermissions from '../../permissions.js';
import { moveDay, moveSource, store, transferMoveSource } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { state } from '../../core/state.js';

const PROMPT_DISMISSED_KEY = 'moveCountingPromptDismissed';

/** @type {Record<string, string>} */
export const MODE_LABELS = {
  hardware: 'Hardware step counter',
  software_normal: 'Accelerometer (Standard)',
  software_saving: 'Accelerometer (Energy saving)',
  none: 'Unavailable',
};

/** @param {string | null | undefined} mode */
export function formatTrackingMode(mode) {
  return (mode && MODE_LABELS[mode]) || 'Automatic';
}

/** @param {string | null | undefined} mode */
export function isSoftwareMode(mode) {
  return mode === 'software_normal' || mode === 'software_saving';
}

/** @param {string | null | undefined} iso */
export function formatLocalTimeHHMM(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

let cached = {
  supported: false,
  loaded: false,
  capabilities: {
    supported: false,
    native: false,
    hasStepCounter: false,
    hasStepDetector: false,
    hasAccelerometer: false,
    recommendedMode: 'none',
    supportedModes: /** @type {string[]} */ ([]),
  },
  status: {
    supported: false,
    enabled: false,
    running: false,
    paused: false,
    mode: 'none',
    countingEpoch: 0,
    installationId: /** @type {string | null} */ (null),
    todayDateKey: /** @type {string | null} */ (null),
    todayMeasuredSteps: 0,
    lastSnapshotAt: /** @type {string | null} */ (null),
    sensitivityNormal: 50,
    sensitivitySaving: 50,
    sleepEnabled: false,
    preferStepDetector: false,
    sensorWarning: /** @type {string | null} */ (null),
  },
  permissions: {
    supported: false,
    activityRecognition: 'unavailable',
    notifications: 'unavailable',
    batteryOptimizationIgnored: false,
  },
};

/** @type {Set<(snapshot: typeof cached) => void>} */
const listeners = new Set();

function emit() {
  const snap = getPedometerState();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* isolate listener errors */
    }
  }
}

export function getPedometerState() {
  return {
    supported: Pedometer.isPedometerSupported(),
    loaded: cached.loaded,
    capabilities: { ...cached.capabilities, supportedModes: [...cached.capabilities.supportedModes] },
    status: { ...cached.status },
    permissions: { ...cached.permissions },
  };
}

/** @param {(snapshot: typeof cached) => void} fn */
export function onPedometerStateChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function structuralSignature(s) {
  return JSON.stringify({
    supported: s.supported,
    loaded: s.loaded,
    capabilities: s.capabilities,
    permissions: s.permissions,
    enabled: s.status.enabled,
    running: s.status.running,
    paused: s.status.paused,
    mode: s.status.mode,
    countingEpoch: s.status.countingEpoch,
    installationId: s.status.installationId,
    sensitivityNormal: s.status.sensitivityNormal,
    sensitivitySaving: s.status.sensitivitySaving,
    sleepEnabled: s.status.sleepEnabled,
    preferStepDetector: s.status.preferStepDetector,
    sensorWarning: s.status.sensorWarning,
  });
}

/**
 * Merges a native status update into cache (called from `trackingState` event, step snapshots, or lifecycle actions).
 * Only emits to `onPedometerStateChange` listeners when structural tracking state changes — high-frequency step
 * reading updates (`todayDateKey`, `todayMeasuredSteps`, `lastSnapshotAt`) update the cache silently so live walking
 * never triggers a full page teardown/rebuild.
 * @param {Record<string, any> | null | undefined} statusPatch
 */
export function applyNativeTrackingStatus(statusPatch) {
  if (!statusPatch || typeof statusPatch !== 'object') return;
  const prevSig = structuralSignature(cached);
  const hasLifecycleField =
    statusPatch.enabled != null ||
    statusPatch.running != null ||
    statusPatch.paused != null ||
    typeof statusPatch.mode === 'string' ||
    statusPatch.countingEpoch != null ||
    typeof statusPatch.installationId === 'string' ||
    statusPatch.sensitivityNormal != null ||
    statusPatch.sensitivitySaving != null ||
    statusPatch.sleepEnabled != null ||
    statusPatch.preferStepDetector != null ||
    statusPatch.sensorWarning !== undefined;
  cached = {
    ...cached,
    supported: Pedometer.isPedometerSupported(),
    loaded: cached.loaded || hasLifecycleField,
    status: {
      ...cached.status,
      supported: true,
      enabled: statusPatch.enabled != null ? Boolean(statusPatch.enabled) : cached.status.enabled,
      running: statusPatch.running != null ? Boolean(statusPatch.running) : cached.status.running,
      paused: statusPatch.paused != null ? Boolean(statusPatch.paused) : cached.status.paused,
      mode: typeof statusPatch.mode === 'string' ? statusPatch.mode : cached.status.mode,
      countingEpoch: Number.isFinite(Number(statusPatch.countingEpoch))
        ? Number(statusPatch.countingEpoch)
        : cached.status.countingEpoch,
      installationId:
        typeof statusPatch.installationId === 'string' ? statusPatch.installationId : cached.status.installationId,
      todayDateKey:
        typeof statusPatch.todayDateKey === 'string' ? statusPatch.todayDateKey : cached.status.todayDateKey,
      todayMeasuredSteps: Number.isFinite(Number(statusPatch.todayMeasuredSteps))
        ? Number(statusPatch.todayMeasuredSteps)
        : cached.status.todayMeasuredSteps,
      lastSnapshotAt:
        typeof statusPatch.lastSnapshotAt === 'string' ? statusPatch.lastSnapshotAt : cached.status.lastSnapshotAt,
      sensitivityNormal: Number.isFinite(Number(statusPatch.sensitivityNormal))
        ? Number(statusPatch.sensitivityNormal)
        : cached.status.sensitivityNormal,
      sensitivitySaving: Number.isFinite(Number(statusPatch.sensitivitySaving))
        ? Number(statusPatch.sensitivitySaving)
        : cached.status.sensitivitySaving,
      sleepEnabled: statusPatch.sleepEnabled != null ? Boolean(statusPatch.sleepEnabled) : cached.status.sleepEnabled,
      preferStepDetector:
        statusPatch.preferStepDetector != null
          ? Boolean(statusPatch.preferStepDetector)
          : cached.status.preferStepDetector,
      sensorWarning:
        typeof statusPatch.sensorWarning === 'string' && statusPatch.sensorWarning
          ? statusPatch.sensorWarning
          : statusPatch.sensorWarning === null || statusPatch.sensorWarning === ''
            ? null
            : cached.status.sensorWarning,
    },
  };
  if (structuralSignature(cached) !== prevSig) {
    AndroidPermissions.setCachedPermissionsStatus({
      moveCountingEnabled: cached.status.enabled,
    });
    emit();
  }
}

export async function refreshPedometerState() {
  const prevSig = structuralSignature(cached);
  const supported = Pedometer.isPedometerSupported();
  if (!supported) {
    cached = {
      ...cached,
      supported: false,
      loaded: true,
    };
    if (structuralSignature(cached) !== prevSig) emit();
    return getPedometerState();
  }
  const [capabilities, status, permissions] = await Promise.all([
    Pedometer.getCapabilities(),
    Pedometer.getStatus(),
    Pedometer.getPermissionsStatus(),
  ]);
  cached = {
    supported: true,
    loaded: true,
    capabilities,
    status: {
      ...cached.status,
      ...status,
      sensorWarning: /** @type {any} */ (status)?.sensorWarning || null,
    },
    permissions,
  };
  AndroidPermissions.setCachedPermissionsStatus({
    activityRecognitionGranted: permissions.activityRecognition === 'granted',
    activityRecognitionStatus: permissions.activityRecognition,
    moveCountingEnabled: Boolean(status.enabled),
    ...(permissions.notifications === 'granted' ? { notificationsGranted: true } : {}),
    ...(permissions.batteryOptimizationIgnored ? { batteryOptimizationIgnored: true } : {}),
  });
  if (structuralSignature(cached) !== prevSig) emit();
  return getPedometerState();
}

export function isCountingPromptDismissed() {
  try {
    return localStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissCountingPrompt() {
  try {
    localStorage.setItem(PROMPT_DISMISSED_KEY, '1');
  } catch {
    /* ignore storage errors */
  }
}

export function clearCountingPromptDismissal() {
  try {
    localStorage.removeItem(PROMPT_DISMISSED_KEY);
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Returns the local installation id used to identify this device as a counting source.
 */
export function localInstallationId() {
  return store.getInstallationId() || cached.status.installationId || store.getConnectionConfig().clientId;
}

/**
 * True when another installation is currently registered as the active counting phone.
 */
export function isAnotherPhoneCounting() {
  const source = moveSource();
  const mine = localInstallationId();
  return Boolean(source?.installationId && mine && source.installationId !== mine);
}

/**
 * Computes the Home card status line for Move without ever claiming live status from cached remote data.
 * @returns {import('../../../shared/types.js').HomeCardStatus | null}
 */
export function computeMoveHomeStatus() {
  const ped = getPedometerState();
  if (ped.supported && ped.status.enabled) {
    if (ped.status.running && !ped.status.paused) {
      return { text: 'Counting', tone: 'active' };
    }
    return { text: 'Paused', tone: 'paused' };
  }

  const source = moveSource();
  const today = todayKey();
  const day = moveDay(today);
  const lastCapturedAt = day?.coverage?.lastCapturedAt || (day && computeMeasuredSteps(day) > 0 ? day.updatedAt : null);

  if (source?.installationId) {
    const hhmm = formatLocalTimeHHMM(lastCapturedAt);
    if (hhmm) return { text: `Updated ${hhmm}`, tone: 'muted' };
    return { text: 'Waiting for phone', tone: 'muted' };
  }

  if (lastCapturedAt) {
    const hhmm = formatLocalTimeHHMM(lastCapturedAt);
    if (hhmm) return { text: `Updated ${hhmm}`, tone: 'muted' };
  }

  return null;
}

/**
 * Syncs configured stride length (`objectives.steps.strideCm`) to the native Android pedometer plugin.
 * @param {number} [strideCm]
 */
export async function syncStrideToNative(strideCm) {
  if (!Pedometer.isPedometerSupported()) return;
  const cm = strideCm ?? Act.activityObjectives(state.settings).strideCm;
  if (Number.isFinite(cm) && cm > 0) {
    await Pedometer.setStepLengthCm(Math.round(cm)).catch(() => {});
  }
}

/**
 * Activates automatic counting on this Android phone: claims/transfers the active counting epoch when needed,
 * starts the native health service, and waits for confirmed running state.
 * @param {{ mode?: string, deviceLabel?: string }} [options]
 */
export async function activateCountingOnThisPhone({ mode, deviceLabel = 'Android phone' } = {}) {
  if (!Pedometer.isPedometerSupported()) {
    return { ok: false, running: false, reason: 'unsupported' };
  }

  const mine = localInstallationId();
  const source = moveSource();
  let targetEpoch = source?.countingEpoch || 0;

  if (targetEpoch <= 0 || source?.installationId !== mine) {
    await transferMoveSource({
      installationId: mine,
      deviceLabel,
      expectedEpoch: source?.countingEpoch || 0,
    });
    targetEpoch = moveSource()?.countingEpoch || targetEpoch + 1;
  }

  const obj = Act.activityObjectives(state.settings);
  const res = await Pedometer.enableCounting({
    countingEpoch: targetEpoch,
    installationId: mine,
    ...(mode ? { mode } : {}),
    strideCm: obj.strideCm,
  });

  if (res?.ok && res?.running) {
    clearCountingPromptDismissal();
    applyNativeTrackingStatus(res);
    await refreshPedometerState();
    return { ok: true, running: true, status: getPedometerState().status };
  }

  await refreshPedometerState();
  return {
    ok: false,
    running: false,
    reason: res?.reason || 'service_start_failed',
  };
}

export async function pauseCountingOnThisPhone() {
  const res = await Pedometer.pauseCounting();
  if (res?.ok) applyNativeTrackingStatus(res);
  await refreshPedometerState();
  return res;
}

export async function resumeCountingOnThisPhone() {
  const res = await Pedometer.resumeCounting();
  if (res?.ok) applyNativeTrackingStatus(res);
  await refreshPedometerState();
  return res;
}

export async function disableCountingOnThisPhone() {
  const res = await Pedometer.disableCounting();
  if (res?.ok) applyNativeTrackingStatus(res);
  await refreshPedometerState();
  return res;
}
