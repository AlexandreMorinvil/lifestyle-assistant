// @ts-check
// Startup: opens the local store, wires the live updates, the theme, the sidebar and the Android app, then routes.
import { load, refreshStateFromStore, store } from './core/data.js';
import { bindView, html, main, setHtml } from './core/dom.js';
import { loadPrefs } from './core/prefs.js';
import { currentRoute, rerenderForRemoteChange, route, setupResizeRerender } from './core/router.js';
import { state } from './core/state.js';
import { ico } from './ui/icons.js';
import { setupKeyBindings } from './ui/keys.js';
import { setupSidebar } from './ui/sidebar.js';
import { setupSyncPill, updateSyncPill } from './ui/sync-status.js';
import { setupThemeToggle } from './ui/theme.js';
import { toast } from './ui/toast.js';
import { categories } from './categories/registry.js';
import { renderHome } from './views/home.js';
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
  if (cur.kind === 'app' && cur.view === 'settings' && !cur.arg) {
    renderSettingsHub();
  }
});

store.onRemoteChange((_doc, meta) => {
  refreshStateFromStore();
  if (!rerenderForRemoteChange(meta)) {
    toast('Updated from another device');
  }
});

const refreshHomeInPlace = () => {
  const y = window.scrollY;
  renderHome();
  window.scrollTo(0, y);
};

for (const cat of categories) {
  cat.onStartup?.({ getRoute: currentRoute, refreshHome: refreshHomeInPlace });
}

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
    setupSidebar(
      categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        description: cat.description,
        icon: cat.icon,
        // The router picks the landing tab on click, so a tab that depends on live state (Training's open workout) stays right.
        href: '#/' + cat.id,
        accent: cat.theme.accent,
      })),
    );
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
