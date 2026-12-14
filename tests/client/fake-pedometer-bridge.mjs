// Test-only fake Capacitor Pedometer plugin for unit & Playwright tests (never imported by production code).

/**
 * Creates a deterministic in-memory fake of the native Android `Pedometer` Capacitor plugin.
 * Mount onto `window.Capacitor.Plugins.Pedometer` via `installOnWindow(window)`.
 * @param {{
 *   hasStepCounter?: boolean,
 *   hasStepDetector?: boolean,
 *   hasAccelerometer?: boolean,
 *   recommendedMode?: string,
 *   supportedModes?: string[],
 *   activityRecognition?: 'granted' | 'denied' | 'prompt' | 'unavailable',
 *   notifications?: 'granted' | 'denied' | 'prompt' | 'unavailable',
 *   batteryOptimizationIgnored?: boolean,
 *   installationId?: string,
 *   todayDateKey?: string,
 *   strideCm?: number,
 * }} [options]
 */
export function createFakePedometerPlugin(options = {}) {
  const capabilities = {
    hasStepCounter: options.hasStepCounter ?? true,
    hasStepDetector: options.hasStepDetector ?? true,
    hasAccelerometer: options.hasAccelerometer ?? true,
    recommendedMode: options.recommendedMode ?? 'hardware',
    supportedModes: options.supportedModes ?? ['hardware', 'accelerometer_standard', 'accelerometer_energy_saving'],
  };

  const permissions = {
    activityRecognition: options.activityRecognition ?? 'granted',
    notifications: options.notifications ?? 'granted',
    batteryOptimizationIgnored: options.batteryOptimizationIgnored ?? true,
  };

  let enabled = false;
  let running = false;
  let paused = false;
  let mode = capabilities.recommendedMode;
  let countingEpoch = 0;
  let installationId = options.installationId ?? 'fake-phone-1';
  let todayDateKey = options.todayDateKey ?? '2026-06-10';
  let strideCm = options.strideCm ?? 76;
  let lastSnapshotAt = null;
  let nextSeq = 0;
  let pendingAction = null;
  let failNextAckCount = 0;

  /** @type {Map<string, { generation: number, measuredSteps: number, activeDurationMs: number, minuteBuckets: Map<number, [number, number]>, updatedAt: string | null }>} */
  const days = new Map();
  /** @type {Array<Record<string, any>>} */
  let pendingSnapshots = [];
  /** @type {Array<{ dateKey: string, generation: number }>} */
  const mirroredClears = [];
  /** @type {Array<{ countingEpoch: number, activeInstallationId: string | null, isActivePhone: boolean }>} */
  const mirroredTransfers = [];
  /** @type {Record<string, unknown>} */
  let trackingPreferences = {};

  /** @type {Map<string, Set<(payload: any) => void>>} */
  const listeners = new Map();

  function emit(eventName, payload) {
    const set = listeners.get(eventName);
    if (!set) return;
    for (const fn of [...set]) fn(payload);
  }

  function dayState(dateKey) {
    let d = days.get(dateKey);
    if (!d) {
      d = { generation: 0, measuredSteps: 0, activeDurationMs: 0, minuteBuckets: new Map(), updatedAt: null };
      days.set(dateKey, d);
    }
    return d;
  }

  function snapshotStatus() {
    const today = dayState(todayDateKey);
    return {
      enabled,
      running,
      paused,
      mode,
      countingEpoch,
      installationId,
      todayDateKey,
      todayMeasuredSteps: today.measuredSteps,
      lastSnapshotAt,
    };
  }

  const plugin = {
    async getCapabilities() {
      return { ...capabilities, supportedModes: [...capabilities.supportedModes] };
    },

    async getStatus() {
      return snapshotStatus();
    },

    async getPermissionsStatus() {
      return { ...permissions };
    },

    async requestActivityPermission() {
      if (permissions.activityRecognition === 'prompt') permissions.activityRecognition = 'granted';
      return { granted: permissions.activityRecognition === 'granted', status: permissions.activityRecognition };
    },

    async requestNotificationPermission() {
      if (permissions.notifications === 'prompt') permissions.notifications = 'granted';
      return { granted: permissions.notifications === 'granted', status: permissions.notifications };
    },

    async openAppSettings() {},
    async openBatterySettings() {},

    async enableCounting(opts = {}) {
      if (permissions.activityRecognition !== 'granted') {
        return { ok: false, running: false, reason: 'permission_denied' };
      }
      if (opts.countingEpoch != null) countingEpoch = Number(opts.countingEpoch);
      if (countingEpoch <= 0) countingEpoch = 1;
      if (opts.installationId) installationId = String(opts.installationId);
      if (opts.mode) mode = String(opts.mode);
      if (opts.strideCm != null) strideCm = Number(opts.strideCm);
      enabled = true;
      running = true;
      paused = false;
      emit('trackingState', snapshotStatus());
      return { ok: true, ...snapshotStatus() };
    },

    async pauseCounting() {
      if (!enabled) return { ok: false, paused: false, reason: 'not_enabled' };
      running = false;
      paused = true;
      emit('trackingState', snapshotStatus());
      return { ok: true, ...snapshotStatus() };
    },

    async resumeCounting() {
      if (!enabled) return { ok: false, running: false, reason: 'not_enabled' };
      running = true;
      paused = false;
      emit('trackingState', snapshotStatus());
      return { ok: true, ...snapshotStatus() };
    },

    async disableCounting() {
      enabled = false;
      running = false;
      paused = false;
      emit('trackingState', snapshotStatus());
      return { ok: true, ...snapshotStatus() };
    },

    async drainPendingSnapshots({ afterSeq = 0 } = {}) {
      const list = pendingSnapshots.filter((s) => s.seq > afterSeq).map((s) => ({ ...s }));
      const latestSeq = list.reduce((max, s) => Math.max(max, s.seq), afterSeq);
      return { snapshots: list, latestSeq };
    },

    async acknowledgeSnapshots({ upToSeq = 0 } = {}) {
      if (failNextAckCount > 0) {
        failNextAckCount -= 1;
        throw new Error('Simulated crash before native acknowledgement');
      }
      pendingSnapshots = pendingSnapshots.filter((s) => s.seq > upToSeq);
      return { ok: true, remaining: pendingSnapshots.length };
    },

    async mirrorDayClear({ dateKey, generation }) {
      const d = dayState(dateKey);
      d.generation = Math.max(d.generation + 1, Number(generation) || 0);
      d.measuredSteps = 0;
      d.activeDurationMs = 0;
      d.minuteBuckets.clear();
      pendingSnapshots = pendingSnapshots.filter((s) => !(s.dateKey === dateKey && s.generation < d.generation));
      mirroredClears.push({ dateKey, generation: d.generation });
      if (dateKey === todayDateKey && running) {
        running = false;
        paused = true;
        emit('trackingState', snapshotStatus());
      }
      return { ok: true, generation: d.generation };
    },

    async mirrorEpochTransfer({ countingEpoch: nextEpoch, activeInstallationId, isActivePhone }) {
      mirroredTransfers.push({ countingEpoch: nextEpoch, activeInstallationId, isActivePhone });
      countingEpoch = Number(nextEpoch) || countingEpoch;
      if (!isActivePhone) {
        enabled = false;
        running = false;
        paused = false;
        emit('trackingState', snapshotStatus());
      }
      return { ok: true, ...snapshotStatus() };
    },

    async setStepLengthCm({ strideCm: cm }) {
      strideCm = Number(cm);
      return { ok: true, strideCm };
    },

    async setTrackingPreferences(prefs = {}) {
      trackingPreferences = { ...trackingPreferences, ...prefs };
      if (prefs.mode) mode = String(prefs.mode);
      return { ok: true, preferences: { ...trackingPreferences } };
    },

    async consumePendingAction() {
      const action = pendingAction;
      pendingAction = null;
      return { action };
    },

    async getDayPrecision({ dateKey }) {
      const d = dayState(dateKey);
      const buckets = [...d.minuteBuckets.entries()].sort((a, b) => a[0] - b[0]).map(([m, [s, dur]]) => [m, s, dur]);
      const hourlySteps = new Array(24).fill(0);
      const hourlyDur = new Array(24).fill(0);
      for (const [m, s, dur] of buckets) {
        const h = Math.floor(m / 60);
        hourlySteps[h] += s;
        hourlyDur[h] += dur;
      }
      return {
        ok: true,
        dateKey,
        generation: d.generation,
        sourceEpoch: countingEpoch || 1,
        buckets,
        hourly: { steps: hourlySteps, activeDurationMs: hourlyDur },
        coverage: { kind: 'complete', tz: 'UTC', ...(d.updatedAt ? { lastCapturedAt: d.updatedAt } : {}) },
        ...(d.updatedAt ? { clientUpdatedAt: d.updatedAt } : {}),
      };
    },

    async listPrecisionDates({ limit = 30 } = {}) {
      const bounded = Math.max(1, Math.min(90, Number(limit) || 30));
      const dates = [...days.entries()]
        .filter(([, d]) => d.minuteBuckets.size > 0 || d.measuredSteps > 0)
        .map(([k]) => k)
        .sort()
        .reverse()
        .slice(0, bounded);
      return { dates };
    },

    addListener(eventName, cb) {
      let set = listeners.get(eventName);
      if (!set) {
        set = new Set();
        listeners.set(eventName, set);
      }
      set.add(cb);
      return Promise.resolve({
        remove: () => {
          set.delete(cb);
        },
      });
    },
  };

  // ---------------- Test control API ----------------

  return {
    plugin,

    /**
     * Records a monotonic step delta into native SQLite (pending buffer) and optionally fires a live `stepSnapshot` event.
     */
    emitSteps({
      dateKey = todayDateKey,
      stepsDelta,
      activeDurationMs = 0,
      minuteOfDay = null,
      coverage = null,
      clientUpdatedAt = new Date().toISOString(),
      deliverLive = true,
      sourceEpoch = countingEpoch || 1,
      generation = null,
    }) {
      if (!running && generation == null) {
        throw new Error('Cannot emitSteps while fake pedometer is not running');
      }
      todayDateKey = dateKey;
      const d = dayState(dateKey);
      if (generation != null) d.generation = generation;
      d.measuredSteps += stepsDelta;
      d.activeDurationMs += activeDurationMs;
      d.updatedAt = clientUpdatedAt;
      if (
        minuteOfDay != null &&
        Number.isInteger(minuteOfDay) &&
        minuteOfDay >= 0 &&
        minuteOfDay < 1440 &&
        stepsDelta > 0
      ) {
        const prev = d.minuteBuckets.get(minuteOfDay) || [0, 0];
        d.minuteBuckets.set(minuteOfDay, [prev[0] + stepsDelta, prev[1] + activeDurationMs]);
      }
      nextSeq += 1;
      lastSnapshotAt = clientUpdatedAt;

      const snapshot = {
        dateKey,
        generation: d.generation,
        sourceEpoch,
        seq: nextSeq,
        measuredSteps: d.measuredSteps,
        activeDurationMs: d.activeDurationMs,
        coverage: coverage ?? { kind: 'complete', tz: 'UTC', lastCapturedAt: clientUpdatedAt },
        clientUpdatedAt,
      };
      pendingSnapshots.push(snapshot);
      if (deliverLive) emit('stepSnapshot', { ...snapshot });
      return snapshot;
    },

    /** Simulates a crash / failure on the next `count` calls to `acknowledgeSnapshots`. */
    simulateCrashBeforeAck(count = 1) {
      failNextAckCount = count;
    },

    /** Simulates local midnight rollover onto `nextDateKey`. */
    simulateMidnightRollover(nextDateKey) {
      todayDateKey = nextDateKey;
      dayState(nextDateKey);
    },

    /** Simulates a reboot (hardware baseline resets while persisted day subtotal stays intact). */
    simulateReboot() {
      emit('trackingState', snapshotStatus());
    },

    setPermissions(patch) {
      Object.assign(permissions, patch);
    },

    setPendingAction(action) {
      pendingAction = action;
    },

    emitAction(action, extra = {}) {
      pendingAction = action;
      emit('pedometerAction', { action, ...extra });
    },

    getPendingSnapshots() {
      return pendingSnapshots.map((s) => ({ ...s }));
    },

    getMirroredClears() {
      return [...mirroredClears];
    },

    getMirroredTransfers() {
      return [...mirroredTransfers];
    },

    getStepLengthCm() {
      return strideCm;
    },

    getTrackingPreferences() {
      return { ...trackingPreferences };
    },

    getListenerCount(eventName) {
      return listeners.get(eventName)?.size || 0;
    },

    /** Installs this fake plugin on `win.Capacitor.Plugins.Pedometer` without clobbering sibling plugins. */
    installOnWindow(win) {
      const target = win || globalThis.window;
      target.Capacitor ||= {};
      target.Capacitor.isNativePlatform = () => true;
      target.Capacitor.Plugins ||= {};
      target.Capacitor.Plugins.Pedometer = plugin;
      return plugin;
    },
  };
}
