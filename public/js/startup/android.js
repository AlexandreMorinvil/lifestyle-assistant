// @ts-check
// Android app integration: resume, back button, Sleep Guard/reminders, and Pedometer snapshot handoff & mirroring.
import * as A from '../../shared/assisted.js';
import * as R from '../../shared/reminders.js';
import * as Reminders from '../reminders.js';
import * as Pedometer from '../pedometer-bridge.js';
import {
  entries,
  moveDay,
  moveSource,
  onMoveLiveUpdate,
  refreshStateFromStore,
  saveEntries,
  store,
  syncAndroidRemindersSoon,
} from '../core/data.js';
import { clockTime } from '../core/dates.js';
import { currentRoute, rerenderIfReadOnly } from '../core/router.js';
import { closeTopOverlay } from '../ui/overlays.js';
import {
  bedtimeConfirmDetail,
  closeStampModal,
  openSleepScreenModal,
  showStampConfirm,
  sleepScreenFields,
} from '../ui/stamp-modal.js';
import { refreshAndroidBadgeSlot } from '../ui/status-badges.js';
import { toast } from '../ui/toast.js';
import { renderDashboard } from '../categories/sleep/dashboard.js';
import { renderAndroidRemindersCard } from '../categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from '../categories/sleep/settings.js';
import { renderAndroidPermissionsContent } from '../views/settings/permissions.js';
import {
  applyNativeTrackingStatus,
  localInstallationId,
  refreshPedometerState,
  syncStrideToNative,
} from '../categories/move/pedometer-state.js';

function handleNativeSleepAction(action) {
  if (action !== 'log_sleep') return;
  const cur = currentRoute();
  if (cur.category?.id !== 'sleep' || cur.route?.path !== 'dashboard' || cur.arg) {
    location.hash = '#/sleep/dashboard';
  }
  const now = new Date();
  const nightKey = R.currentNightKey(now);
  const clickTime = clockTime(now);
  openSleepScreenModal({
    time: clickTime,
    startWithDefer: false,
    onComplete: async ({ time: chosenTime, delayMin, screenInBedMin, screenInBedPending }) => {
      const extra = sleepScreenFields({ screenInBedMin, screenInBedPending });
      const { key: targetKey, entry: updatedEntry } = A.applyQuickStamp(
        entries(),
        /** @type {import('../../shared/assisted.js').QuickStampAction} */ ({
          mode: 'sleep',
          key: nightKey,
          field: 'bedtime',
          time: chosenTime,
        }),
        extra,
      );
      await saveEntries({ [targetKey]: updatedEntry });
      closeStampModal({ cancelled: false });
      const after = currentRoute();
      if (after.category?.id === 'sleep' && after.route?.path === 'dashboard') renderDashboard(after.arg);
      showStampConfirm({ mode: 'sleep', time: chosenTime, detailHtml: bedtimeConfirmDetail(delayMin, extra) });
      return true;
    },
    onCancel: () => {},
  });
}

function handleNativePedometerAction(action) {
  if (action === 'open_move_overview') {
    const cur = currentRoute();
    if (cur.category?.id !== 'move' || cur.route?.path !== 'overview' || cur.arg) {
      location.hash = '#/move/overview';
    }
  }
}

let draining = false;

async function drainPendingSleepGuardEvents() {
  if (draining || !Reminders.isAndroidRemindersSupported()) return;
  draining = true;
  try {
    const events = await Reminders.getPendingSleepEvents();
    if (!events.length) return;
    if (events.some((event) => event.pushedToServer)) await store.syncNow();
    const summaries = [];
    for (const event of events) {
      if (event.pushedToServer) continue;
      const summary = await Reminders.replaySleepEvent(store, event);
      if (summary) summaries.push(summary);
    }
    // Only remove the events we read, after IndexedDB has accepted their mutations.
    await Reminders.acknowledgeSleepEvents(events.map((event) => event.id));
    refreshStateFromStore();
    rerenderIfReadOnly();
    if (summaries.length) {
      toast(summaries.length === 1 ? summaries[0] : `Applied ${summaries.length} overnight sleep updates`);
    }
  } catch {
    toast('Could not save overnight sleep updates. Will retry on resume.');
  } finally {
    draining = false;
  }
}

let drainingPedometer = false;
let drainPedometerAgain = false;

export async function drainPendingPedometerSnapshots() {
  if (!Pedometer.isPedometerSupported()) return;
  if (drainingPedometer) {
    drainPedometerAgain = true;
    return;
  }
  drainingPedometer = true;
  try {
    do {
      drainPedometerAgain = false;
      await Pedometer.handoffPendingSnapshots(store);
    } while (drainPedometerAgain);
  } catch {
    // Unacknowledged snapshots remain safely in native SQLite and replay idempotently on next resume.
  } finally {
    drainingPedometer = false;
  }
}

export async function checkPendingNativeAction() {
  await drainPendingSleepGuardEvents();
  await drainPendingPedometerSnapshots();
  const sleepAction = await Reminders.consumePendingSleepAction();
  if (sleepAction) handleNativeSleepAction(sleepAction);
  const pedAction = await Pedometer.consumePendingAction();
  if (pedAction) handleNativePedometerAction(pedAction);
}

let pedometerWired = false;

function setupPedometerLifecycle() {
  if (pedometerWired || !Pedometer.isPedometerSupported()) return;
  pedometerWired = true;

  refreshPedometerState().catch(() => {});
  syncStrideToNative().catch(() => {});

  Pedometer.onStepSnapshot((snapshot) => {
    if (snapshot?.measuredSteps != null) {
      applyNativeTrackingStatus({
        todayDateKey: snapshot.dateKey,
        todayMeasuredSteps: snapshot.measuredSteps,
        lastSnapshotAt: snapshot.clientUpdatedAt || new Date().toISOString(),
      });
    }
    drainPendingPedometerSnapshots();
  });

  Pedometer.onTrackingStateChange((status) => {
    applyNativeTrackingStatus(status);
  });

  Pedometer.onPedometerAction((action) => {
    Pedometer.consumePendingAction().catch(() => {});
    handleNativePedometerAction(action);
  });

  // Mirror remote day clears and remote counting-phone transfers back to native Android storage/service.
  onMoveLiveUpdate((event) => {
    if (event.reason !== 'remote') return;
    for (const dateKey of event.changedDates || []) {
      const day = moveDay(dateKey);
      if (day?.clearedAt) {
        Pedometer.mirrorDayClear({ dateKey, generation: day.generation }).catch(() => {});
      }
    }
    if (event.sourceChanged) {
      const source = moveSource();
      const mine = localInstallationId();
      const isActivePhone = Boolean(source?.installationId && mine && source.installationId === mine);
      Pedometer.mirrorEpochTransfer({
        countingEpoch: source?.countingEpoch || 0,
        activeInstallationId: source?.installationId || null,
        isActivePhone,
      })
        .then(() => refreshPedometerState())
        .catch(() => {});
    }
  });
}

// Capacitor native Android integration (safe no-op in regular browsers)
export function setupCapacitorLifecycle() {
  setupPedometerLifecycle();

  const capApp = /** @type {any} */ (window).Capacitor?.Plugins?.App;
  if (!capApp) return;
  capApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      store.syncNow();
      syncAndroidRemindersSoon();
      refreshPedometerState().catch(() => {});
      syncStrideToNative().catch(() => {});
      checkPendingNativeAction();
      const cur = currentRoute();
      if (cur.view === 'settings' && cur.arg === 'sleep' && cur.sub === 'reminders') {
        renderAndroidRemindersCard();
      } else if (cur.view === 'settings' && cur.arg === 'sleep' && !cur.sub) {
        renderSleepSettingsHub();
      } else if (cur.view === 'settings' && cur.arg === 'android' && cur.sub === 'permissions') {
        renderAndroidPermissionsContent();
      } else if (cur.view === 'settings' && cur.arg === 'android' && !cur.sub) {
        refreshAndroidBadgeSlot('android-perms-hub-badge');
      } else if (cur.view === 'settings' && !cur.arg) {
        refreshAndroidBadgeSlot('settings-android-badge');
      }
    }
  });
  Reminders.onAndroidSleepAction((action) => {
    // Consume persisted copy too so it isn't processed twice on resume.
    Reminders.consumePendingSleepAction().catch(() => {});
    handleNativeSleepAction(action);
  });
  capApp.addListener('backButton', ({ canGoBack }) => {
    if (closeTopOverlay()) return;
    const { view } = currentRoute();
    if (view !== 'home') {
      if (canGoBack) history.back();
      else location.hash = '#/home';
    } else {
      capApp.exitApp();
    }
  });
}
