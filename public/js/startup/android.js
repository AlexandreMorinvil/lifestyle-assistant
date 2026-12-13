// @ts-check
// Android app integration: resume, back button, and sleep logged from a notification or by the overnight sleep guard.
import * as A from '../../shared/assisted.js';
import * as R from '../../shared/reminders.js';
import * as Reminders from '../reminders.js';
import { entries, refreshStateFromStore, saveEntries, store, syncAndroidRemindersSoon } from '../core/data.js';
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

export async function checkPendingNativeAction() {
  await drainPendingSleepGuardEvents();
  const action = await Reminders.consumePendingSleepAction();
  if (action) handleNativeSleepAction(action);
}

// Capacitor native Android integration (safe no-op in regular browsers)
export function setupCapacitorLifecycle() {
  const capApp = /** @type {any} */ (window).Capacitor?.Plugins?.App;
  if (!capApp) return;
  capApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      store.syncNow();
      syncAndroidRemindersSoon();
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
