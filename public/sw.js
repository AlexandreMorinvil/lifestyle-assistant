// Offline app-shell Service Worker for PWA use (API requests always bypass cache).
// Written by `npm run sync-version`: the app version plus a hash of the SHELL_ASSETS files. Never edit it by hand;
// after changing or adding a client file, list it below and run the script (tests/unit/sw-assets.test.mjs checks).
const CACHE_NAME = 'lifestyle-assistant-shell-v2.1.0-c5890415';
const SHELL_ASSETS = [
  './',
  './index.html',
  './css/base.css',
  './css/components.css',
  './css/pages.css',
  './css/sleep.css',
  './css/move.css',
  './css/body.css',
  './manifest.webmanifest',
  './icon.svg',
  './js/theme-init.js',
  './js/app.js',
  './js/startup/android.js',
  './js/core/state.js',
  './js/core/prefs.js',
  './js/core/dom.js',
  './js/core/dates.js',
  './js/core/data.js',
  './js/core/router.js',
  './js/ui/icons.js',
  './js/ui/toast.js',
  './js/ui/modal.js',
  './js/ui/gestures.js',
  './js/ui/sidebar.js',
  './js/ui/cards.js',
  './js/ui/stamp-modal.js',
  './js/ui/sync-status.js',
  './js/ui/theme.js',
  './js/ui/keys.js',
  './js/ui/overlays.js',
  './js/ui/period-nav.js',
  './js/ui/progress.js',
  './js/ui/forms.js',
  './js/ui/android-permissions.js',
  './js/ui/status-badges.js',
  './js/categories/registry.js',
  './js/categories/training/index.js',
  './js/categories/training/hero.js',
  './js/categories/training/summary.js',
  './training/client.js',
  './js/categories/sleep/index.js',
  './js/categories/sleep/metrics.js',
  './js/categories/sleep/heatmap.js',
  './js/categories/sleep/glance.js',
  './js/categories/sleep/week.js',
  './js/categories/sleep/dashboard.js',
  './js/categories/sleep/log.js',
  './js/categories/sleep/assist.js',
  './js/categories/sleep/stats.js',
  './js/categories/sleep/weekly-summary.js',
  './js/categories/sleep/history.js',
  './js/categories/sleep/objectives.js',
  './js/categories/sleep/settings.js',
  './js/categories/sleep/reminders-settings.js',
  './js/categories/move/index.js',
  './js/categories/move/metrics.js',
  './js/categories/move/heatmap.js',
  './js/categories/move/steps-modal.js',
  './js/categories/move/setup-modal.js',
  './js/categories/move/pedometer-state.js',
  './js/categories/move/timeline-chart.js',
  './js/categories/move/overview.js',
  './js/categories/move/trends.js',
  './js/categories/move/objectives.js',
  './js/categories/move/settings.js',
  './js/categories/move/counting-settings.js',
  './js/categories/body/index.js',
  './js/categories/body/actions.js',
  './js/categories/body/dialog.js',
  './js/categories/body/fields.js',
  './js/categories/body/files.js',
  './js/categories/body/format.js',
  './js/categories/body/guide.js',
  './js/categories/body/history.js',
  './js/categories/body/illustrations.js',
  './js/categories/body/measure-dialog.js',
  './js/categories/body/measurements.js',
  './js/categories/body/overview.js',
  './js/categories/body/provenance.js',
  './js/categories/body/reading-dialogs.js',
  './js/categories/body/report-sections.js',
  './js/categories/body/report.js',
  './js/categories/body/settings-page.js',
  './js/categories/body/store.js',
  './js/categories/body/trend-chart.js',
  './js/categories/body/types.js',
  './js/categories/body/scales/sampo-bf-z2401bl/index.js',
  './js/categories/body/model/metrics.js',
  './js/categories/body/model/readings.js',
  './js/categories/body/model/scores.js',
  './js/categories/body/model/settings.js',
  './js/categories/body/model/transfer.js',
  './js/categories/body/model/trend-lines.js',
  './js/categories/body/scales/measure.js',
  './js/categories/body/scales/registry.js',
  './js/categories/body/scales/sampo-bf-z2401bl/composition.js',
  './js/categories/body/scales/sampo-bf-z2401bl/protocol.js',
  './js/categories/body/scales/sampo-bf-z2401bl/results.js',
  './js/categories/body/scales/transport.js',
  './js/views/home.js',
  './js/views/profile.js',
  './js/views/data.js',
  './js/views/settings/hub.js',
  './js/views/settings/android.js',
  './js/views/settings/permissions.js',
  './js/views/settings/backend.js',
  './js/views/settings/routes.js',
  './js/charts.js',
  './js/config.js',
  './js/api.js',
  './js/db.js',
  './js/sync.js',
  './js/reminders.js',
  './js/pedometer-bridge.js',
  './js/body-bridge.js',
  './js/permissions.js',
  './shared/categories.js',
  './shared/dates.js',
  './shared/stats.js',
  './shared/activity.js',
  './shared/move-reconcile.js',
  './shared/pedometer-precision.js',
  './shared/insights.js',
  './shared/assisted.js',
  './shared/reminders.js',
  './shared/permissions.js',
  './shared/types.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for HTML/JS/CSS so updates land promptly, falling back to cache offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html'))),
  );
});
