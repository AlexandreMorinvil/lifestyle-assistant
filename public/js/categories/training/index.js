// @ts-check
// Training adapter. The tracker owns its database, sync queue, screens and scoped styles.
import { TRAINING_CATEGORY } from '../../../shared/categories.js';
import { apiRequest } from '../../api.js';
import { html, main, setHtml } from '../../core/dom.js';
import { homeCard, setupSummary, updateSummary } from './summary.js';

/** @typedef {import('../../../shared/types.js').CategoryDefinition} Category */
/** @typedef {typeof import('../../../training/client.js')} Client */

/** @param {string} path @param {unknown} [body] */
function request(path, body) {
  return apiRequest('/api/v1/training/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    body,
    signal: AbortSignal.timeout(30000),
  });
}

/** @param {() => {at:number, grams:number}[]} weights */
export function createTraining(weights) {
  /** @type {ReturnType<Client['mount']> | undefined} */
  let screen;
  /** @type {string[]} */
  let route = [];

  /** @param {string} path @param {string} [id] */
  async function render(path, id) {
    route = [path];
    if (id) {
      try {
        route.push(decodeURIComponent(id));
      } catch {
        route.push(id);
      }
    }
    if (screen) return screen.render(route, weights());
    setHtml(main, html`<la-training><p role="status">Loading Training…</p></la-training>`);
    const host = /** @type {HTMLElement} */ (main.querySelector('la-training'));
    try {
      const client = await import('../../../training/client.js');
      if (!host.isConnected) return;
      client.initialize(request, updateSummary, () => Boolean(screen));
      screen = client.mount(host);
      screen.render(route, weights());
      const bar = /** @type {HTMLElement} */ (document.querySelector('.topbar'));
      const resize = new ResizeObserver(() => host.style.setProperty('--topbar-height', bar.offsetHeight + 'px'));
      resize.observe(bar);
      const cleanup = new MutationObserver(() => {
        if (host.isConnected) return;
        cleanup.disconnect();
        resize.disconnect();
        screen?.unmount();
        screen = undefined;
      });
      cleanup.observe(main, { childList: true });
    } catch {
      if (host.isConnected)
        setHtml(host, html`<p role="alert">Training could not load. Check your connection and reload the page.</p>`);
    }
  }

  /** @param {string} path @param {string} title @param {string} icon @param {string} [navTarget] */
  const page = (path, title, icon, navTarget) => ({
    path,
    title,
    icon,
    nav: !navTarget,
    navTarget,
    pageTitle: title + ' · Training',
    render: (/** @type {string | undefined} */ id) => render(path, id),
    // Passing fresh Body readings to the existing root preserves forms, drafts and dialogs.
    rerenderOnRemoteChange: (_id, meta) => {
      if (!meta || meta.entriesChanged) screen?.render(route, weights());
    },
    readOnly: true,
  });

  /** @type {Category} */
  const category = {
    ...TRAINING_CATEGORY,
    name: 'Training',
    description: 'Workouts, plans & progress',
    icon: 'dumbbell',
    theme: {
      accent: 'var(--training-accent)',
      className: 'cat-training',
      cardBg: 'var(--cat-training-bg)',
      themeColor: { light: '#a12760', dark: '#56213f' },
    },
    defaultRoute: 'today',
    routes: [
      page('today', 'Today', 'dashboard'),
      page('history', 'History', 'calendar'),
      page('progress', 'Progress', 'chart'),
      page('exercises', 'Exercises', 'dumbbell'),
      page('session', 'Session', 'dumbbell', 'today'),
      page('data', 'Export & import', 'database', 'settings'),
    ],
    settings: {
      hubTitle: 'Training settings',
      hubDescription: 'Session types, routines, rest timer, sync and Training backups.',
      title: 'Training settings',
      render: () => render('settings'),
      readOnly: true,
    },
    homeCard,
    hasData: () => false,
    onStartup: (ctx) => setupSummary(ctx, request),
  };
  return category;
}
