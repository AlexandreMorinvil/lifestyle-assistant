// @ts-check
// Startup: opens the local store, wires the live updates, the theme, the sidebar and the Android app, then routes.
import { load, refreshStateFromStore, store } from './core/data.js';
import { isValidDateKey } from './core/dates.js';
import { bindView, html, main, setHtml } from './core/dom.js';
import { loadPrefs } from './core/prefs.js';
import { READ_ONLY_VIEWS, ROUTES, currentRoute, route, setupResizeRerender } from './core/router.js';
import { state } from './core/state.js';
import { ico } from './ui/icons.js';
import { setupKeyBindings } from './ui/keys.js';
import { setupSidebar } from './ui/sidebar.js';
import { setupSyncPill, updateSyncPill } from './ui/sync-status.js';
import { setupThemeToggle } from './ui/theme.js';
import { toast } from './ui/toast.js';
import { renderActivityOverview } from './categories/move/overview.js';
import { renderSettingsHub } from './views/settings/hub.js';
import { checkPendingNativeAction, setupCapacitorLifecycle } from './startup/android.js';

// ---------------- startup ----------------

bindView();

loadPrefs();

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

store.onRemoteChange(() => {
  refreshStateFromStore();
  const { view, arg, sub } = currentRoute();
  // The backend page shows none of the synced data, and re-rendering it would wipe a half-typed URL or token.
  if (view === 'settings' && arg === 'backend') return;
  const isReadOnlyActivity = (view === 'move' || view === 'activity') && !state.activeStampModal;
  const isReadOnlySettings =
    view === 'settings' && arg !== 'activity' && arg !== 'move' && !(arg === 'sleep' && sub === 'objectives');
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

// Register PWA Service Worker when running in browser (skip inside Capacitor native WebView)
function registerServiceWorker() {
  if (/** @type {any} */ (window).Capacitor?.isNativePlatform?.()) return;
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
    setHtml(
      main,
      html`<div class="card"><h2>${ico('alert')} Could not initialize local store</h2><p>${err.message}</p></div>`,
    );
  });
