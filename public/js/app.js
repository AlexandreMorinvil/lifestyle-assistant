import * as A from '../shared/assisted.js';
import * as R from '../shared/reminders.js';
import * as Reminders from './reminders.js';
import { entries, load, refreshStateFromStore, saveEntries, store, syncAndroidRemindersSoon } from './core/data.js';
import { isValidDateKey } from './core/dates.js';
import { bindView, esc, main } from './core/dom.js';
import { loadPrefs } from './core/prefs.js';
import { ROUTES, currentRoute, registerRoutes, route, setupResizeRerender } from './core/router.js';
import { state } from './core/state.js';
import { ico } from './ui/icons.js';
import { setupKeyBindings } from './ui/keys.js';
import { closeTopOverlay } from './ui/overlays.js';
import { setupSidebar } from './ui/sidebar.js';
import { closeStampModal, openSleepScreenModal, showStampConfirm } from './ui/stamp-modal.js';
import { refreshAndroidBadgeSlot } from './ui/status-badges.js';
import { setupSyncPill, updateSyncPill } from './ui/sync-status.js';
import { setupThemeToggle } from './ui/theme.js';
import { toast } from './ui/toast.js';
import { renderActivityOverview } from './categories/move/overview.js';
import { renderDashboard } from './categories/sleep/dashboard.js';
import { renderAndroidRemindersCard } from './categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from './categories/sleep/settings.js';
import { renderData } from './views/data.js';
import { renderHome } from './views/home.js';
import { renderProfile } from './views/profile.js';
import { renderSettingsHub } from './views/settings/hub.js';
import { renderAndroidPermissionsContent } from './views/settings/permissions.js';
import { renderSettings } from './views/settings/routes.js';

// ---------------- startup ----------------

bindView();

loadPrefs();

registerRoutes({
  home: renderHome,
  profile: renderProfile,
  data: renderData,
  settings: renderSettings,
});

window.addEventListener('hashchange', route);

setupKeyBindings();

setupResizeRerender();

setupThemeToggle();

setupSyncPill();

store.onStatus((info) => {
  updateSyncPill(info);
  if (!state.doc) return;
  const cur = currentRoute();
  if (cur.view === 'settings' && !cur.arg) {
    renderSettingsHub();
  }
});

const READ_ONLY_VIEWS = new Set(['home', 'dashboard', 'stats', 'history', 'data']);

store.onRemoteChange(() => {
  refreshStateFromStore();
  const { view, arg, sub } = currentRoute();
  const isReadOnlyActivity = (view === 'move' || view === 'activity') && !state.activeStampModal;
  const isReadOnlySettings =
    view === 'settings' &&
    arg !== 'backend' &&
    arg !== 'activity' &&
    arg !== 'move' &&
    !(arg === 'sleep' && sub === 'objectives');
  if (READ_ONLY_VIEWS.has(view) || isReadOnlyActivity || isReadOnlySettings) {
    const y = window.scrollY;
    if (isReadOnlyActivity && (!arg || arg === 'overview')) {
      const activeFocus = isValidDateKey(sub) ? sub : null;
      renderActivityOverview(activeFocus, { preserveWeek: true });
    } else {
      ROUTES[view](arg, sub);
    }
    window.scrollTo(0, y);
  } else {
    toast('Updated from another device');
  }
});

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
      const extra =
        screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
      const { key: targetKey, entry: updatedEntry } = A.applyQuickStamp(
        entries(),
        { mode: 'sleep', key: nightKey, field: 'bedtime', time: chosenTime },
        extra,
      );
      await saveEntries({ [targetKey]: updatedEntry });
      closeStampModal({ cancelled: false });
      if (currentRoute().view === 'dashboard') renderDashboard(currentRoute().arg);
      const parts = [];
      if (delayMin > 0) parts.push(`${ico('clock')} In ${delayMin} min`);
      if (extra?.screenInBedMin === 0) parts.push(`${ico('noScreen')} No screen in bed`);
      else if (extra?.screenInBedMin > 0) parts.push(`${ico('screen')} Screen: ${extra.screenInBedMin} min`);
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

async function checkPendingNativeAction() {
  await drainPendingSleepGuardEvents();
  const action = await Reminders.consumePendingSleepAction();
  if (action) handleNativeSleepAction(action);
}

// Capacitor native Android integration (safe no-op in regular browsers)
function setupCapacitorLifecycle() {
  const capApp = window.Capacitor?.Plugins?.App;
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

// Register PWA Service Worker when running in browser (skip inside Capacitor native WebView)
function registerServiceWorker() {
  if (window.Capacitor?.isNativePlatform?.()) return;
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

load()
  .then(() => {
    setupSidebar();
    updateSyncPill();
    setupCapacitorLifecycle();
    registerServiceWorker();
    route();
    checkPendingNativeAction();
  })
  .catch((err) => {
    main.innerHTML = `<div class="card"><h2>${ico('alert')} Could not initialize local store</h2><p>${esc(err.message)}</p></div>`;
  });
