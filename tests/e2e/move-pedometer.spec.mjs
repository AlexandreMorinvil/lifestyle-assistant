/* global document, MutationObserver, window */
// End-to-end tests for Release 1 automatic daily step counting (Move UI, opt-in setup, live patching,
// corrections + unseen steps = 5,080, clear vs zero, conflicts, Move Settings, Android Permissions,
// dark mode, mobile viewport, and hostile input escaping) using a fake Capacitor Pedometer bridge.
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';

/**
 * Installs a deterministic in-page fake Capacitor Pedometer (and optional SleepReminder) plugin before page scripts run.
 * Exposes `window.__fakePedometer` test helpers so Playwright tests can simulate sensor ticks, permissions, and actions.
 */
async function installFakeAndroidPedometer(page, serverUrl, options = {}) {
  await page.addInitScript(
    ({ baseUrl, opts }) => {
      if (baseUrl && !localStorage.getItem('la.serverUrl')) {
        localStorage.setItem('la.serverUrl', baseUrl);
      }
      const capabilities = {
        hasStepCounter: opts.hasStepCounter ?? true,
        hasStepDetector: opts.hasStepDetector ?? true,
        hasAccelerometer: opts.hasAccelerometer ?? true,
        recommendedMode: opts.recommendedMode ?? 'hardware',
        supportedModes: opts.supportedModes ?? ['hardware', 'software_normal', 'software_saving'],
      };
      const permissions = {
        activityRecognition: opts.activityRecognition ?? 'granted',
        notifications: opts.notifications ?? 'granted',
        batteryOptimizationIgnored: opts.batteryOptimizationIgnored ?? true,
      };

      let enabled = Boolean(opts.enabled ?? false);
      let running = Boolean(opts.running ?? false);
      let paused = Boolean(opts.paused ?? false);
      let mode = capabilities.recommendedMode;
      let countingEpoch = Number(opts.countingEpoch ?? 0);
      let installationId = opts.installationId ?? 'e2e-phone-1';
      let todayDateKey = opts.todayDateKey ?? '2026-06-30';
      let strideCm = 76;
      let sensitivityNormal = 50;
      let sensitivitySaving = 50;
      let sleepEnabled = false;
      let preferStepDetector = false;
      let lastSnapshotAt = null;
      let nextSeq = 0;
      let pendingAction = opts.pendingAction ?? null;
      const days = new Map();
      let pendingSnapshots = [];
      const mirroredClears = [];
      const mirroredTransfers = [];
      const savedPrefs = [];
      const listeners = new Map();

      const emit = (name, payload) => {
        const set = listeners.get(name);
        if (!set) return;
        for (const fn of [...set]) fn(payload);
      };
      const dayState = (k) => {
        let d = days.get(k);
        if (!d) {
          d = { generation: 0, measuredSteps: 0, activeDurationMs: 0, buckets: new Map() };
          days.set(k, d);
        }
        return d;
      };
      const statusObj = () => ({
        enabled,
        running,
        paused,
        mode,
        countingEpoch,
        installationId,
        todayDateKey,
        todayMeasuredSteps: dayState(todayDateKey).measuredSteps,
        lastSnapshotAt,
        sensitivityNormal,
        sensitivitySaving,
        sleepEnabled,
        preferStepDetector,
      });

      const pedometerPlugin = {
        async getCapabilities() {
          return { ...capabilities, supportedModes: [...capabilities.supportedModes] };
        },
        async getStatus() {
          return statusObj();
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
        async enableCounting(arg = {}) {
          if (permissions.activityRecognition !== 'granted') {
            return { ok: false, running: false, reason: 'permission_denied' };
          }
          if (arg.countingEpoch != null) countingEpoch = Number(arg.countingEpoch);
          if (countingEpoch <= 0) countingEpoch = 1;
          if (arg.installationId) installationId = String(arg.installationId);
          if (arg.mode) mode = String(arg.mode);
          if (arg.strideCm != null) strideCm = Number(arg.strideCm);
          enabled = true;
          running = true;
          paused = false;
          emit('trackingState', statusObj());
          return { ok: true, ...statusObj() };
        },
        async pauseCounting() {
          if (!enabled) return { ok: false, paused: false, reason: 'not_enabled' };
          running = false;
          paused = true;
          emit('trackingState', statusObj());
          return { ok: true, ...statusObj() };
        },
        async resumeCounting() {
          if (!enabled) return { ok: false, running: false, reason: 'not_enabled' };
          running = true;
          paused = false;
          emit('trackingState', statusObj());
          return { ok: true, ...statusObj() };
        },
        async disableCounting() {
          enabled = false;
          running = false;
          paused = false;
          emit('trackingState', statusObj());
          return { ok: true, ...statusObj() };
        },
        async drainPendingSnapshots({ afterSeq = 0 } = {}) {
          const list = pendingSnapshots.filter((s) => s.seq > afterSeq).map((s) => ({ ...s }));
          const latestSeq = list.reduce((max, s) => Math.max(max, s.seq), afterSeq);
          return { snapshots: list, latestSeq };
        },
        async acknowledgeSnapshots({ upToSeq = 0 } = {}) {
          pendingSnapshots = pendingSnapshots.filter((s) => s.seq > upToSeq);
          return { ok: true };
        },
        async mirrorDayClear({ dateKey, generation }) {
          const d = dayState(dateKey);
          d.generation = Math.max(d.generation + 1, Number(generation) || 0);
          d.measuredSteps = 0;
          pendingSnapshots = pendingSnapshots.filter((s) => !(s.dateKey === dateKey && s.generation < d.generation));
          mirroredClears.push({ dateKey, generation: d.generation });
          if (dateKey === todayDateKey && running) {
            running = false;
            paused = true;
            emit('trackingState', statusObj());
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
            emit('trackingState', statusObj());
          }
          return { ok: true, ...statusObj() };
        },
        async setStepLengthCm({ strideCm: cm }) {
          strideCm = Number(cm);
          return { ok: true, strideCm };
        },
        async setTrackingPreferences(prefs = {}) {
          savedPrefs.push(prefs);
          if (prefs.mode) mode = String(prefs.mode);
          if (prefs.sensitivityNormal != null) sensitivityNormal = Number(prefs.sensitivityNormal);
          if (prefs.sensitivitySaving != null) sensitivitySaving = Number(prefs.sensitivitySaving);
          if (prefs.sleepEnabled != null) sleepEnabled = Boolean(prefs.sleepEnabled);
          if (prefs.preferStepDetector != null) preferStepDetector = Boolean(prefs.preferStepDetector);
          return { ok: true, ...statusObj() };
        },
        async consumePendingAction() {
          const a = pendingAction;
          pendingAction = null;
          return { action: a };
        },
        async getDayPrecision({ dateKey }) {
          const d = days.get(dateKey);
          if (!d || d.buckets.size === 0) return { ok: false };
          const buckets = [...d.buckets.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([minute, rec]) => [minute, rec.steps, rec.durationMs]);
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
            coverage: { kind: 'complete', tz: 'UTC', lastCapturedAt: lastSnapshotAt || undefined },
            clientUpdatedAt: lastSnapshotAt || undefined,
          };
        },
        async listPrecisionDates({ limit = 30 } = {}) {
          const list = [...days.entries()]
            .filter(([, d]) => d.buckets.size > 0)
            .map(([k]) => k)
            .sort()
            .reverse()
            .slice(0, limit);
          return { dates: list };
        },
        addListener(name, cb) {
          let set = listeners.get(name);
          if (!set) {
            set = new Set();
            listeners.set(name, set);
          }
          set.add(cb);
          return Promise.resolve({ remove: () => set.delete(cb) });
        },
      };

      const sleepPlugin = opts.withSleepPlugin
        ? {
            async getStatus() {
              return {
                notificationsGranted: permissions.notifications === 'granted',
                overlayGranted: true,
                exactAlarmsGranted: true,
                batteryOptimizationIgnored: permissions.batteryOptimizationIgnored,
              };
            },
            async syncConfig() {
              return {
                notificationsGranted: permissions.notifications === 'granted',
                overlayGranted: true,
                exactAlarmsGranted: true,
                batteryOptimizationIgnored: permissions.batteryOptimizationIgnored,
              };
            },
            async getPendingSleepEvents() {
              return { events: [] };
            },
            async acknowledgeSleepEvents() {
              return { ok: true };
            },
            async consumePendingSleepAction() {
              return { action: null };
            },
            addListener() {
              return Promise.resolve({ remove: () => {} });
            },
          }
        : null;

      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
          Pedometer: pedometerPlugin,
          ...(sleepPlugin ? { SleepReminder: sleepPlugin } : {}),
        },
      };

      window.__fakePedometer = {
        emitSteps({
          dateKey = todayDateKey,
          stepsDelta,
          deliverLive = true,
          minuteOfDay = 605,
          durationDeltaMs = 5_000,
          clientUpdatedAt = '2026-06-30T20:05:00.000Z',
        }) {
          todayDateKey = dateKey;
          const d = dayState(dateKey);
          d.measuredSteps += stepsDelta;
          const prevBucket = d.buckets.get(minuteOfDay) || { steps: 0, durationMs: 0 };
          d.buckets.set(minuteOfDay, {
            steps: prevBucket.steps + stepsDelta,
            durationMs: Math.min(60_000, prevBucket.durationMs + durationDeltaMs),
          });
          nextSeq += 1;
          lastSnapshotAt = clientUpdatedAt;
          const snap = {
            dateKey,
            generation: d.generation,
            sourceEpoch: countingEpoch || 1,
            seq: nextSeq,
            measuredSteps: d.measuredSteps,
            activeDurationMs: 60_000,
            coverage: { kind: 'complete', tz: 'UTC', lastCapturedAt: clientUpdatedAt },
            clientUpdatedAt,
          };
          pendingSnapshots.push(snap);
          if (deliverLive) emit('stepSnapshot', { ...snap });
          return snap;
        },
        getStatus: statusObj,
        getStrideCm: () => strideCm,
        getMirroredClears: () => [...mirroredClears],
        getSavedPrefs: () => [...savedPrefs],
        emitAction: (action) => emit('pedometerAction', { action }),
      };
    },
    { baseUrl: serverUrl, opts: options },
  );
}

test('manual-only browser user sees zero opt-in prompts, counting controls, or Walks tab', async ({ page }) => {
  await openRoute(page, 'home');
  await expect(page.locator('[data-cat-status="move"]')).toHaveCount(0);

  await openRoute(page, 'move/overview');
  await expect(page.locator('#move-optin-prompt')).toHaveCount(0);
  await expect(page.locator('[data-testid="move-counting-bar"]')).toHaveCount(0);
  await expect(page.locator('#cat-nav')).not.toContainText('Walks');
  await expect(page.locator('#cat-nav')).toContainText('Settings');
  await expect(page.locator('main')).not.toContainText('Start walk');
  await expect(page.locator('#act-today-btn')).toHaveText(/Log steps/);

  // Move settings hub separates Objectives and Automatic counting, with no Health Connect copy and a read-only note in browser.
  await openRoute(page, 'settings/move');
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/objectives"]')).toContainText('Objectives');
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/counting"]')).toContainText(
    'Automatic counting',
  );
  await expect(page.locator('main')).not.toContainText('Health Connect');

  await page.locator('a.settings-choice-card[href="#/settings/move/objectives"]').click();
  await expect(page.locator('form#act-goals')).toBeVisible();

  await page.locator('main a.btn[href="#/settings/move"]').click();
  await page.locator('a.settings-choice-card[href="#/settings/move/counting"]').click();
  await expect(page.locator('main')).not.toContainText('Health Connect');
  await expect(page.locator('#move-counting-settings')).toContainText('without location permissions');
});

test('eligible Android phone shows dismissible opt-in prompt and Later leaves setup in Move settings', async ({
  page,
  server,
}) => {
  await installFakeAndroidPedometer(page, server.baseURL, { withSleepPlugin: true });
  await openRoute(page, 'move/overview');

  const prompt = page.locator('#move-optin-prompt');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Count automatically on this phone');
  await expect(prompt).toContainText('Counts steps without location. You can still edit the total.');

  await page.locator('#move-optin-later').click();
  await expect(prompt).toHaveCount(0);

  // Reloading keeps it dismissed.
  await page.reload();
  await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
  await expect(page.locator('#move-optin-prompt')).toHaveCount(0);

  // Still available in Move settings → Automatic counting, and Permissions hub shows Move as Off (0 warnings).
  await openRoute(page, 'settings/move');
  await expect(page.locator('#move-counting-hub-badge')).toHaveText('Off');
  await page.locator('a.settings-choice-card[href="#/settings/move/counting"]').click();
  await expect(page.locator('#move-settings-enable')).toBeVisible();

  await openRoute(page, 'settings/android/permissions');
  await expect(page.locator('#android-perms-page-badge')).toHaveText('4/4 allowed');
  const moveGroup = page.locator('.perm-group-card').nth(1);
  await expect(moveGroup.locator('h3')).toHaveText('Move');
  await expect(moveGroup.locator('.card-head-title .rem-badge')).toHaveText('Off');
});

test('full Release 1 lifecycle: manual 3,200 → opt-in setup → live +2,000 → pause/resume → edit to 5,000 + unseen +80 = 5,080 across phone & desktop', async ({
  page,
  openDevice,
  server,
}) => {
  await installFakeAndroidPedometer(page, server.baseURL, { withSleepPlugin: true });
  await openRoute(page, 'move/overview');

  // 1. Existing manual 3,200 steps before opt-in.
  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill('3200');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(page.locator('.act-hero-count')).toHaveText('3,200');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 3200 });

  // 2. Opt-in setup shows "Keep 3,200 and count from now" and waits for confirmed running state.
  await page.locator('#move-optin-setup').click();
  const setupDialog = page.locator('#stamp-modal');
  await expect(setupDialog).toContainText('Hardware step counter');
  await expect(setupDialog.locator('[data-testid="setup-keep-existing"]')).toContainText(
    'Keep 3,200 and count from now',
  );
  await page.locator('#setup-enable-btn').click();
  await expect(setupDialog).toHaveCount(0);
  await expect(page.locator('[data-testid="move-counting-bar"]')).toContainText('Counting on this phone');

  // Home card shows "Counting" on the counting phone.
  await page.goto('/#/home');
  await expect(page.locator('[data-cat-status="move"]')).toHaveText('Counting');

  // 3. Emit +2,000 live steps → total becomes 5,200 in place on Move Overview.
  await page.goto('/#/move/overview');
  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 2000 }));
  await expect(page.locator('.act-hero-count')).toHaveText('5,200');
  await expect(page.locator('[data-testid="move-adjustment-note"]')).toContainText('Phone counted 2,000');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 5200 });

  // 4. Pause & Resume update UI and Home status.
  await page.locator('#move-pause-btn').click();
  await expect(page.locator('[data-testid="move-counting-bar"]')).toContainText('Counting paused');
  await page.goto('/#/home');
  await expect(page.locator('[data-cat-status="move"]')).toHaveText('Paused');
  await page.goto('/#/move/overview');
  await page.locator('#move-resume-btn').click();
  await expect(page.locator('[data-testid="move-counting-bar"]')).toContainText('Counting on this phone');

  // 5. Open desktop browser (second device) — shows "Updated HH:MM" (never "Counting") and 5,200 total.
  const desktop = await openDevice();
  await openRoute(desktop, 'home');
  await expect(desktop.locator('[data-cat-status="move"]')).toHaveText(/^Updated \d{2}:\d{2}$/);
  await openRoute(desktop, 'move/overview');
  await expect(desktop.locator('.act-hero-count')).toHaveText('5,200');

  // Desktop opens edit dialog, sees measured copy, corrects downward to 5,000 against observed 2,000.
  await desktop.locator('#act-today-btn').click();
  await expect(desktop.locator('[data-testid="steps-modal-measured-note"]')).toContainText('Phone counted 2,000.');
  await desktop.locator('#steps-quick-input').fill('5000');
  await expect(desktop.locator('[data-testid="steps-modal-measured-note"]')).toContainText(
    "Set today's total to 5,000. Future steps still count.",
  );
  await desktop.locator('#steps-quick-form button[type=submit]').click();
  await expect(desktop.locator('.act-hero-count')).toHaveText('5,000');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 5000 });

  // 6. Late unseen +80 steps arrive from phone → reconciles to 5,080 on BOTH phone and desktop!
  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 80 }));
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 5080 });
  await expect(page.locator('.act-hero-count')).toHaveText('5,080');
  await expect(desktop.locator('.act-hero-count')).toHaveText('5,080');

  // 7. Live incoming steps while modal is open keep typed value stable and display notice!
  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill('6100');
  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 40 }));
  await expect(page.locator('#steps-quick-input')).toHaveValue('6100');
  await expect(page.locator('#steps-modal-live-notice')).toBeVisible();
  await expect(page.locator('#steps-modal-live-notice')).toContainText('2,120');

  // 8. "Use phone count" removes the manual adjustment and sets total to phone measured count (2,120).
  await page.locator('#steps-modal-use-phone').click();
  await expect(page.locator('.act-hero-count')).toHaveText('2,120');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 2120 });
});

test('tracked day clear distinguishes blank vs zero, pauses counting for today, and offers Resume from now', async ({
  page,
  server,
}) => {
  await installFakeAndroidPedometer(page, server.baseURL, { enabled: true, running: true, countingEpoch: 1 });
  await openRoute(page, 'move/overview');

  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 1500 }));
  await expect(page.locator('.act-hero-count')).toHaveText('1,500');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 1500 });

  // Open editor → click Clear day → shows confirmation panel with "Set to 0 instead" and "Clear day".
  await page.locator('#act-today-btn').click();
  await page.locator('#steps-modal-clear').click();
  const confirmBox = page.locator('[data-testid="steps-clear-confirm-box"]');
  await expect(confirmBox).toBeVisible();
  await expect(confirmBox).toContainText('unlike logging 0');

  // Choosing "Set to 0 instead" logs explicit 0.
  await page.locator('#steps-modal-set-zero').click();
  await expect(page.locator('.act-hero-count')).toHaveText('0');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 0 });

  // Confirming clear makes day blank, mirrors clear to native, pauses today, and offers "Resume from now".
  await page.locator('#act-today-btn').click();
  await page.locator('#steps-modal-clear').click();
  await page.locator('#steps-modal-clear-confirm-btn').click();
  await expect(page.locator('.act-hero-count')).toHaveText('—');
  await expect.poll(async () => (await server.entry(TODAY))?.steps ?? null).toBeNull();
  await expect(page.locator('#move-resume-btn')).toContainText('Resume from now');
  const clears = await page.evaluate(() => window.__fakePedometer.getMirroredClears());
  expect(clears.length).toBeGreaterThanOrEqual(1);
});

test('competing manual edits surface a recoverable conflict banner with Keep server and Apply my edit', async ({
  page,
  openDevice,
  server,
}) => {
  await installFakeAndroidPedometer(page, server.baseURL, { enabled: true, running: true, countingEpoch: 1 });
  await openRoute(page, 'move/overview');
  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 2000 }));
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 2000 });

  // Device B syncs the tracked day, then goes offline.
  const desktop = await openDevice();
  await openRoute(desktop, 'move/overview');
  await expect(desktop.locator('.act-hero-count')).toHaveText('2,000');
  await desktop.context().setOffline(true);

  // Device A edits today to 3,000 and syncs to server (editRev 0 → 1).
  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill('3000');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 3000 });

  // Device B edits offline against stale editRev 0 to 4,500, then reconnects → conflict banner appears!
  await desktop.locator('#act-today-btn').click();
  await desktop.locator('#steps-quick-input').fill('4500');
  await desktop.locator('#steps-quick-form button[type=submit]').click();
  await desktop.context().setOffline(false);

  const banner = desktop.locator('[data-testid="move-conflicts-banner"]');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('4,500');
  await expect(banner).toContainText('3,000');

  // Resolving with "Apply my edit" updates server to 4,500 and dismisses the banner.
  await banner.locator('[data-conflict-action="apply_mine"]').click();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 4500 });
  await expect(desktop.locator('.act-hero-count')).toHaveText('4,500');
});

test('closing modal on #/move/log/:date does not reopen when a remote change arrives', async ({ page, server }) => {
  await openRoute(page, `move/log/${YESTERDAY}`);
  const dialog = page.locator('#stamp-modal');
  await expect(dialog).toBeVisible();
  await page.locator('#steps-modal-cancel').click();
  await expect(dialog).toHaveCount(0);

  // Trigger a remote update on the server via REST API (triggers SSE sync on the open page).
  const res = await fetch(`${server.baseURL}/api/v1/entries/${YESTERDAY}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { steps: 9123 } }),
  });
  expect(res.status).toBe(200);

  // Page updates to 9,123 and the closed steps modal stays CLOSED.
  await expect(page.locator('.act-hero-count')).toHaveText('9,123');
  await expect(page.locator('#stamp-modal')).toHaveCount(0);
});

test('Move Settings shows collapsed Advanced options, dark mode, mobile viewport, and escapes hostile deviceLabel', async ({
  page,
  server,
}) => {
  // Seed a hostile deviceLabel via sync API to verify escaping by construction.
  const hostileLabel = '<img src=x onerror=window.__xss=1>Phone';
  const syncRes = await fetch(`${server.baseURL}/api/v1/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: 'other-phone',
      lastSyncedRev: 0,
      mutations: [
        {
          id: 'hostile-transfer-1',
          type: 'move.transfer',
          installationId: 'other-phone-install',
          deviceLabel: hostileLabel,
          expectedEpoch: 0,
          clientUpdatedAt: '2026-06-30T18:00:00.000Z',
        },
      ],
    }),
  });
  expect(syncRes.status).toBe(200);

  await installFakeAndroidPedometer(page, server.baseURL, { withSleepPlugin: true });
  await page.setViewportSize({ width: 375, height: 667 });
  await openRoute(page, 'settings/move/counting');

  // Switch to dark mode and verify zero XSS execution and literal text rendering.
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => window.__xss ?? null)).toBeNull();
  await expect(page.locator('[data-testid="settings-transfer-preview"]')).toContainText(hostileLabel);

  // Advanced section starts collapsed and opens on click to save sensor preferences (and persists them on re-render).
  const adv = page.locator('#move-advanced-details');
  await expect(adv).not.toHaveAttribute('open', '');
  await adv.locator('summary').click();
  await expect(adv).toHaveAttribute('open', '');
  await expect(page.locator('#move-adv-mode option')).toHaveText([
    'Hardware step counter (recommended)',
    'Accelerometer (Standard)',
    'Accelerometer (Energy saving)',
  ]);
  await page.locator('#move-adv-mode').selectOption('software_saving');
  await page.locator('#move-adv-sensitivity').fill('8');
  await page.locator('label.rem-toggle', { has: page.locator('#move-adv-prefer-detector') }).click();
  await page.locator('#move-adv-save').click();
  await expect(page.locator('#toasts')).toContainText('Sensor options saved');
  const prefs = await page.evaluate(() => window.__fakePedometer.getSavedPrefs());
  expect(prefs.at(-1)).toMatchObject({
    mode: 'software_saving',
    sensitivityNormal: 80,
    sensitivitySaving: 80,
    preferStepDetector: true,
  });
  await page.locator('#move-advanced-details summary').click();
  await expect(page.locator('#move-adv-sensitivity')).toHaveValue('8');
  await expect(page.locator('#move-adv-prefer-detector')).toBeChecked();
});

test('live step detection updates Move Overview in place without collapsing Activity today or shaking This week', async ({
  page,
  server,
}) => {
  const precisionGets = [];
  page.on('request', (req) => {
    if (req.method() === 'GET' && req.url().includes('/api/v1/precision/')) {
      precisionGets.push(req.url());
    }
  });

  await installFakeAndroidPedometer(page, server.baseURL, { enabled: true, running: true, countingEpoch: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await openRoute(page, 'move/overview');

  // Seed initial steps and expand Activity today so the timeline sits directly above This week.
  await page.evaluate(() => window.__fakePedometer.emitSteps({ stepsDelta: 100, minuteOfDay: 600 }));
  await expect(page.locator('.act-hero-count')).toHaveText('100');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 100 });

  await page.locator('#move-timeline-card .collapse-chevron-btn').click();
  await expect(page.locator('[data-testid="move-timeline-chart"]')).toBeVisible();
  await expect(page.locator('[data-testid="move-timeline-measured"]')).toContainText('100 measured');
  // Let the collapsible card's 0.18s expand padding transition finish before capturing the baseline Y position.
  await page.evaluate(async () => {
    const card = document.getElementById('move-timeline-card');
    await Promise.all(card.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
  });
  const initialWeekSteps = Number(
    (await page.locator('[data-testid="move-week-total"] strong').textContent()).replace(/,/g, ''),
  );
  precisionGets.length = 0;

  // Instrument DOM stability and vertical position of the This week card across rapid live steps.
  await page.evaluate(() => {
    const timelineCard = document.getElementById('move-timeline-card');
    const timelineSlot = document.getElementById('move-timeline-slot');
    const weekCard = document.querySelector('.act-week-card');
    const mainEl = document.querySelector('main');
    const initialWeekTop = weekCard.getBoundingClientRect().top;
    const state = {
      timelineCard,
      timelineSlot,
      weekCard,
      initialWeekTop,
      maxWeekTopDelta: 0,
      sawLoadingPlaceholder: false,
      weekCardDisconnected: false,
      timelineCardDisconnected: false,
    };
    const sample = () => {
      if (!state.weekCard.isConnected) state.weekCardDisconnected = true;
      if (!state.timelineCard.isConnected) state.timelineCardDisconnected = true;
      const curWeek = document.querySelector('.act-week-card');
      if (curWeek) {
        const delta = Math.abs(curWeek.getBoundingClientRect().top - state.initialWeekTop);
        if (delta > state.maxWeekTopDelta) state.maxWeekTopDelta = delta;
      }
      if (document.getElementById('move-timeline-slot')?.textContent?.includes('Loading activity timeline')) {
        state.sawLoadingPlaceholder = true;
      }
    };
    const observer = new MutationObserver(sample);
    observer.observe(mainEl, { childList: true, subtree: true, characterData: true });
    window.__moveShakeProbe = { state, observer, sample };
  });

  // Walk 6 steps in sequence while letting sync round-trips complete between steps.
  for (let i = 1; i <= 6; i += 1) {
    await page.evaluate(
      (idx) =>
        window.__fakePedometer.emitSteps({
          stepsDelta: 1,
          minuteOfDay: 600,
          durationDeltaMs: 1_000,
          clientUpdatedAt: `2026-06-30T20:05:0${idx}.000Z`,
        }),
      i,
    );
    await expect(page.locator('.act-hero-count')).toHaveText(String(100 + i));
    await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 100 + i });
    await page.waitForTimeout(180);
  }

  await expect(page.locator('[data-testid="move-timeline-measured"]')).toContainText('106 measured');
  await expect(page.locator('[data-testid="move-week-total"] strong')).toHaveText(
    (initialWeekSteps + 6).toLocaleString('en-US'),
  );
  await expect(page.locator('#toasts')).not.toContainText('Updated from another device');

  const probe = await page.evaluate(() => {
    window.__moveShakeProbe.sample();
    window.__moveShakeProbe.observer.disconnect();
    const s = window.__moveShakeProbe.state;
    return {
      sameTimelineCard: document.getElementById('move-timeline-card') === s.timelineCard,
      sameTimelineSlot: document.getElementById('move-timeline-slot') === s.timelineSlot,
      sameWeekCard: document.querySelector('.act-week-card') === s.weekCard,
      weekCardDisconnected: s.weekCardDisconnected,
      timelineCardDisconnected: s.timelineCardDisconnected,
      sawLoadingPlaceholder: s.sawLoadingPlaceholder,
      maxWeekTopDelta: s.maxWeekTopDelta,
    };
  });

  expect(probe.sameTimelineCard).toBe(true);
  expect(probe.sameTimelineSlot).toBe(true);
  expect(probe.sameWeekCard).toBe(true);
  expect(probe.weekCardDisconnected).toBe(false);
  expect(probe.timelineCardDisconnected).toBe(false);
  expect(probe.sawLoadingPlaceholder).toBe(false);
  expect(probe.maxWeekTopDelta).toBeLessThanOrEqual(2);
  expect(precisionGets).toEqual([]);
});
