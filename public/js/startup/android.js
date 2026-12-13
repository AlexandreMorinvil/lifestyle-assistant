// @ts-check
// Android app integration: resume, back button, and sleep logged from a notification or by the overnight sleep guard.
import * as A from '../../shared/assisted.js';
import * as R from '../../shared/reminders.js';
import * as Reminders from '../reminders.js';
import { entries, refreshStateFromStore, saveEntries, store, syncAndroidRemindersSoon } from '../core/data.js';
import { READ_ONLY_VIEWS, ROUTES, currentRoute } from '../core/router.js';
import { ico } from '../ui/icons.js';
import { closeTopOverlay } from '../ui/overlays.js';
import { closeStampModal, openSleepScreenModal, showStampConfirm } from '../ui/stamp-modal.js';
import { refreshAndroidBadgeSlot } from '../ui/status-badges.js';
import { toast } from '../ui/toast.js';
import { renderDashboard } from '../categories/sleep/dashboard.js';
import { renderAndroidRemindersCard } from '../categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from '../categories/sleep/settings.js';
import { renderAndroidPermissionsContent } from '../views/settings/permissions.js';

function handleNativeSleepAction(action) {
  if (action !== 'log_sleep') return;
  if (currentRoute().view !== 'dashboard' || currentRoute().arg) {
    location.hash = '#/dashboard';
  }
  const now = new Date();
  const nightKey = R.currentNightKey(now);
  const clickTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  openSleepScreenModal({
    time: clickTime,
    startWithDefer: false,
    onComplete: async ({ time: chosenTime, delayMin, screenInBedMin, screenInBedPending }) => {
      /** @type {Record<string, any> | null} */
      const extra =
        screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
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
      if (currentRoute().view === 'dashboard') renderDashboard(currentRoute().arg);
      const parts = [];
      if (delayMin > 0) parts.push(`${ico('clock')} In ${delayMin} min`);
      if (extra?.screenInBedMin === 0) parts.push(`${ico('noScreen')} No screen in bed`);
      else if (extra?.screenInBedMin > 0)
        parts.push(`${ico('screen')} Screen: ${/** @type {Record<string, any>} */ (extra).screenInBedMin} min`);
      else if (extra?.screenInBedPending) parts.push(`${ico('screen')} Screen time: ask tomorrow`);
      showStampConfirm({ mode: 'sleep', time: chosenTime, detailHtml: parts.join(' · ') });
      return true;
    },
    onCancel: () => {},
  });
}

async function drainPendingSleepGuardEvents() {
  if (!Reminders.isAndroidRemindersSupported()) return;
  const events = await Reminders.consumePendingSleepEvents();
  if (!events.length) return;

  let needsServerPull = false;
  const workingEntries = { ...entries() };
  const localUpdates = {};
  const summaries = [];

  for (const ev of events) {
    if (ev.pushedToServer) {
      needsServerPull = true;
      continue;
    }
    const res = R.applySleepGuardEvent(workingEntries, ev);
    if (!res) continue;
    for (const [k, updated] of Object.entries(res.updatedEntries)) {
      workingEntries[k] = updated;
      localUpdates[k] = updated;
    }
    if (res.summary) summaries.push(res.summary);
  }

  if (Object.keys(localUpdates).length) {
    await saveEntries(localUpdates);
    const { view, arg } = currentRoute();
    if (READ_ONLY_VIEWS.has(view)) ROUTES[view](arg);
    toast(summaries.length === 1 ? summaries[0] : `Applied ${summaries.length} overnight sleep updates`);
  }

  if (needsServerPull) {
    const ok = await store.syncNow();
    if (ok) {
      refreshStateFromStore();
      const { view, arg } = currentRoute();
      if (READ_ONLY_VIEWS.has(view)) ROUTES[view](arg);
    }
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
