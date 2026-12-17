// @ts-check
// Hash router: resolves #/<category>/<route>, legacy aliases and app routes, sets nav/breadcrumb/title, and renders.
import { state } from './state.js';
import { todayKey, shortDate, isValidDateKey } from './dates.js';
import { html, setHtml } from './dom.js';
import { ico } from '../ui/icons.js';
import { closeSidebar, updateSidebarActive } from '../ui/sidebar.js';
import { closeStampModal, closeStampConfirm } from '../ui/stamp-modal.js';
import { closeChartModal } from '../ui/modal.js';
import { applyCategoryTheme } from '../ui/theme.js';
import { categories, getCategory } from '../categories/registry.js';
import { renderData } from '../views/data.js';
import { renderHome } from '../views/home.js';
import { renderProfile } from '../views/profile.js';
import { renderSettings } from '../views/settings/routes.js';

/** @import { CategoryDefinition, CategoryRoute } from '../../shared/types.js' */

/**
 * @typedef {{
 *   kind: 'app',
 *   view: string,
 *   arg: string | undefined,
 *   sub: string | undefined,
 *   category: null,
 *   route: null,
 *   canonicalHash: string,
 *   redirected: boolean,
 * } | {
 *   kind: 'category',
 *   view: string,
 *   arg: string | undefined,
 *   sub: undefined,
 *   category: CategoryDefinition,
 *   route: CategoryRoute,
 *   canonicalHash: string,
 *   redirected: boolean,
 * } | {
 *   kind: 'category-settings',
 *   view: 'settings',
 *   arg: string,
 *   sub: string | undefined,
 *   category: CategoryDefinition,
 *   route: null,
 *   canonicalHash: string,
 *   redirected: boolean,
 * }} ResolvedRoute
 */

const APP_NAME = 'Lifestyle Assistant';

/** @type {Record<string, (arg?: string, sub?: string) => unknown>} */
const APP_ROUTES = {
  home: renderHome,
  profile: renderProfile,
  data: renderData,
  settings: renderSettings,
};

const APP_READ_ONLY_VIEWS = new Set(['home', 'data', 'settings']);

/** @type {Record<string, { icon: string, label: string }>} */
const APP_CRUMBS = {
  profile: { icon: 'user', label: 'Profile' },
  data: { icon: 'database', label: 'Data' },
  settings: { icon: 'settings', label: 'Settings' },
};

/** @type {Record<string, string>} */
const APP_TITLES = {
  profile: 'Profile',
  data: 'Data',
  settings: 'Settings',
  'settings/backend': 'Backend connection',
  'settings/android': 'Android settings',
  'settings/android/permissions': 'Permissions · Android settings',
};

/**
 * Legacy hash aliases collected from every category, sorted longest-prefix-first so more specific aliases match
 * before shorter ones.
 * @type {Array<[string, string]>}
 */
export const LEGACY_ALIASES = categories
  .flatMap((cat) => Object.entries(cat.legacyAliases || {}))
  .sort((a, b) => b[0].length - a[0].length);

/**
 * Rewrites a hash path (without leading `#/`), following chained aliases up to a small fixed depth.
 * @param {string} rawPath
 * @returns {{ path: string, wasAlias: boolean }}
 */
function applyAliases(rawPath) {
  let path = rawPath;
  let wasAlias = false;
  for (let step = 0; step < 4; step += 1) {
    let matched = false;
    for (const [from, to] of LEGACY_ALIASES) {
      if (path === from) {
        path = to;
        wasAlias = true;
        matched = true;
        break;
      }
      if (path.startsWith(`${from}/`)) {
        path = `${to}${path.slice(from.length)}`;
        wasAlias = true;
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  return { path, wasAlias };
}

/**
 * Resolves a location hash (for example `#/dashboard/2026-06-24` or `#/sleep/stats`) into a structured route with its
 * canonical hash and whether it matched a legacy alias or bare category redirect.
 * @param {string} [rawHash]
 * @returns {ResolvedRoute}
 */
export function resolveHash(rawHash = '') {
  const cleaned = rawHash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (!cleaned) {
    return {
      kind: 'app',
      view: 'home',
      arg: undefined,
      sub: undefined,
      category: null,
      route: null,
      canonicalHash: '#/home',
      redirected: false,
    };
  }

  const { path, wasAlias } = applyAliases(cleaned);
  const [head, seg1, seg2] = path.split('/');

  if (head === 'settings') {
    const cat = getCategory(seg1);
    if (cat?.settings) {
      const subPage = seg2 ? cat.settings.subPages?.[seg2] : undefined;
      const validSub = subPage ? seg2 : undefined;
      return {
        kind: 'category-settings',
        view: 'settings',
        arg: cat.id,
        sub: validSub,
        category: cat,
        route: null,
        canonicalHash: validSub ? `#/settings/${cat.id}/${validSub}` : `#/settings/${cat.id}`,
        redirected: wasAlias,
      };
    }
    const canonicalParts = ['settings', seg1, seg2].filter(Boolean);
    return {
      kind: 'app',
      view: 'settings',
      arg: seg1,
      sub: seg2,
      category: null,
      route: null,
      canonicalHash: `#/${canonicalParts.join('/')}`,
      redirected: wasAlias,
    };
  }

  const cat = getCategory(head);
  if (cat) {
    const defaultPath = cat.defaultRoute ?? cat.routes[0]?.path;
    const defaultRoute = cat.routes.find((r) => r.path === defaultPath) ?? cat.routes[0];
    const matchedRoute = seg1 ? cat.routes.find((r) => r.path === seg1) : undefined;
    const activeRoute = matchedRoute ?? defaultRoute;
    const activeArg = matchedRoute ? seg2 : undefined;
    const canonicalHash = activeArg
      ? `#/${cat.id}/${activeRoute.path}/${activeArg}`
      : `#/${cat.id}/${activeRoute.path}`;
    return {
      kind: 'category',
      view: cat.id,
      arg: activeArg,
      sub: undefined,
      category: cat,
      route: activeRoute,
      canonicalHash,
      redirected: wasAlias || !seg1,
    };
  }

  if (head in APP_ROUTES) {
    return {
      kind: 'app',
      view: head,
      arg: seg1,
      sub: seg2,
      category: null,
      route: null,
      canonicalHash: `#/${head}`,
      redirected: wasAlias,
    };
  }

  return {
    kind: 'app',
    view: 'home',
    arg: undefined,
    sub: undefined,
    category: null,
    route: null,
    canonicalHash: '#/home',
    redirected: false,
  };
}

/** @returns {ResolvedRoute} */
export function currentRoute() {
  return resolveHash(location.hash);
}

/** @type {string | null} */
let renderedNavCategoryId = null;

/**
 * Populates `#cat-nav` from the active category's nav routes (plus its settings tab, if any) and marks the active tab.
 * @param {CategoryDefinition} cat
 * @param {string} activeView
 */
function syncCategoryNav(cat, activeView) {
  const nav = document.getElementById('cat-nav');
  if (!nav) return;
  if (renderedNavCategoryId !== cat.id) {
    const tabs = cat.routes
      .filter((r) => r.nav)
      .map((r) => ({
        view: r.path,
        href: `#/${cat.id}/${r.path}`,
        icon: r.icon || 'dashboard',
        label: r.title,
      }));
    if (cat.settings) {
      tabs.push({
        view: 'settings',
        href: `#/settings/${cat.id}`,
        icon: cat.settings.navIcon ?? 'settings',
        label: cat.settings.navLabel ?? 'Settings',
      });
    }
    setHtml(
      nav,
      html`${tabs.map((t) => html`<a href="${t.href}" aria-label="${t.label}" data-view="${t.view}">${ico(t.icon)} <span>${t.label}</span></a>`)}`,
    );
    renderedNavCategoryId = cat.id;
  }
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === activeView));
}

/**
 * Renders the target of a resolved route.
 * @param {ResolvedRoute} resolved
 */
function renderResolved(resolved) {
  if (resolved.kind === 'category') {
    resolved.route.render(resolved.arg);
  } else if (resolved.kind === 'category-settings') {
    renderSettings(resolved.arg, resolved.sub);
  } else {
    APP_ROUTES[resolved.view](resolved.arg, resolved.sub);
  }
}

/**
 * Re-renders the current page if it is safe to refresh on a remote data update, preserving scroll position.
 * Returns true if the update was handled silently (re-rendered or ignored), false if the caller should show a toast.
 * @param {Record<string, any> | null} [meta]
 * @returns {boolean}
 */
export function rerenderForRemoteChange(meta = null) {
  const cur = currentRoute();
  // The backend page shows none of the synced data, and re-rendering it would wipe a half-typed URL or token.
  if (cur.kind === 'app' && cur.view === 'settings' && cur.arg === 'backend') return true;

  if (cur.kind === 'category') {
    const canRerender = cur.route.canRerenderOnRemoteChange
      ? cur.route.canRerenderOnRemoteChange(cur.arg)
      : Boolean(cur.route.readOnly);
    if (!canRerender) return false;
    const y = window.scrollY;
    if (cur.route.rerenderOnRemoteChange) cur.route.rerenderOnRemoteChange(cur.arg, meta);
    else cur.route.render(cur.arg);
    if (window.scrollY !== y) window.scrollTo(0, y);
    return true;
  }

  if (cur.kind === 'category-settings') {
    const subPage = cur.sub ? cur.category.settings?.subPages?.[cur.sub] : undefined;
    const readOnly = subPage ? Boolean(subPage.readOnly) : Boolean(cur.category.settings?.readOnly);
    if (!readOnly) return false;
    const y = window.scrollY;
    renderResolved(cur);
    window.scrollTo(0, y);
    return true;
  }

  if (APP_READ_ONLY_VIEWS.has(cur.view)) {
    const y = window.scrollY;
    renderResolved(cur);
    window.scrollTo(0, y);
    return true;
  }

  return false;
}

/** Draws the current page again if it only shows data, after its data changed. */
export function rerenderIfReadOnly() {
  rerenderForRemoteChange();
}

/**
 * The browser tab title of a route. Accepts either `(view, arg, sub)` segments or a `#/...` hash as the first argument.
 * A past day on a route with `dateInTitle: true` prefixes the title with that short date.
 * @param {string} viewOrHash
 * @param {string} [arg]
 * @param {string} [sub]
 * @returns {string}
 */
export function pageTitle(viewOrHash, arg, sub) {
  const rawHash = viewOrHash.startsWith('#')
    ? viewOrHash
    : `#/${[viewOrHash, arg, sub].filter((s) => s != null && s !== '').join('/')}`;
  const resolved = resolveHash(rawHash);

  if (resolved.kind === 'category') {
    if (resolved.route.dateInTitle && isValidDateKey(resolved.arg) && resolved.arg < todayKey()) {
      return `${shortDate(resolved.arg)} · ${resolved.category.name} · ${APP_NAME}`;
    }
    return `${resolved.route.pageTitle ?? resolved.category.name} · ${APP_NAME}`;
  }

  if (resolved.kind === 'category-settings') {
    const subPage = resolved.sub ? resolved.category.settings?.subPages?.[resolved.sub] : undefined;
    const title = subPage?.title ?? resolved.category.settings?.title ?? resolved.category.name;
    return `${title} · ${APP_NAME}`;
  }

  if (resolved.view === 'home') return APP_NAME;
  const title =
    APP_TITLES[`${resolved.view}/${resolved.arg}/${resolved.sub}`] ??
    APP_TITLES[`${resolved.view}/${resolved.arg}`] ??
    APP_TITLES[resolved.view] ??
    'Settings';
  return `${title} · ${APP_NAME}`;
}

export function route() {
  closeSidebar();
  closeChartModal();
  closeStampModal({ cancelled: false });
  closeStampConfirm();

  const resolved = currentRoute();
  if (resolved.redirected && location.hash !== resolved.canonicalHash && typeof history !== 'undefined') {
    history.replaceState(null, '', resolved.canonicalHash);
  }

  const activeCategory = resolved.category;
  const showCatNav = activeCategory !== null;
  applyCategoryTheme(activeCategory);

  document.querySelector('.topbar')?.classList.toggle('is-home', !showCatNav);
  const nav = document.getElementById('cat-nav');
  if (nav) {
    nav.hidden = !showCatNav;
    if (activeCategory) {
      const navActiveView =
        resolved.kind === 'category-settings' ? 'settings' : (resolved.route.navTarget ?? resolved.route.path);
      syncCategoryNav(activeCategory, navActiveView);
    }
  }

  const crumb = document.getElementById('cat-crumb');
  if (crumb) {
    const isHome = resolved.kind === 'app' && resolved.view === 'home';
    crumb.hidden = isHome;
    if (activeCategory) {
      setHtml(
        crumb,
        html`<span class="crumb-sep">/</span> ${ico(activeCategory.icon)} <span>${activeCategory.name}</span>`,
      );
    } else if (!isHome) {
      const info = APP_CRUMBS[resolved.view] ?? APP_CRUMBS.settings;
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico(info.icon)} <span>${info.label}</span>`);
    }
  }

  document.title = pageTitle(resolved.canonicalHash);
  const sidebarKey = resolved.kind === 'category' ? resolved.category.id : resolved.view;
  updateSidebarActive(sidebarKey);

  state.onSaveShortcut = null;
  renderResolved(resolved);
  window.scrollTo(0, 0);
}

/** Re-renders chart pages after the window is resized, so charts fit their new width. */
export function setupResizeRerender() {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const cur = currentRoute();
      const shouldRerender =
        (cur.kind === 'category' && Boolean(cur.route.rerenderOnResize)) ||
        (cur.kind === 'app' && cur.view === 'home' && state.homeView === 'summary');
      if (shouldRerender) {
        const y = window.scrollY;
        renderResolved(cur);
        window.scrollTo(0, y);
      }
    }, 250);
  });
}
