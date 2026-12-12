// @ts-check
// Hash router: parses #/view/arg/sub, sets the category nav, breadcrumb and title, and renders the page.
import { state } from './state.js';
import { todayKey, shortDate, isValidDateKey } from './dates.js';
import { ico } from '../ui/icons.js';
import { closeSidebar, updateSidebarActive } from '../ui/sidebar.js';
import { closeStampModal, closeStampConfirm } from '../ui/stamp-modal.js';
import { closeChartModal } from '../ui/modal.js';
import { applyCategoryTheme } from '../ui/theme.js';

const CATEGORY_NAV_TABS = {
  sleep: [
    { view: 'dashboard', href: '#/dashboard', icon: 'dashboard', label: 'Dashboard' },
    { view: 'stats', href: '#/stats', icon: 'chart', label: 'Statistics' },
    { view: 'history', href: '#/history', icon: 'history', label: 'History' },
    { view: 'log', href: '#/log', icon: 'edit', label: 'Log' },
    { view: 'settings', href: '#/settings/sleep', icon: 'settings', label: 'Settings' },
  ],
  activity: [
    { view: 'overview', href: '#/move/overview', icon: 'dashboard', label: 'Overview' },
    { view: 'trends', href: '#/move/trends', icon: 'calendar', label: 'Calendar & Trends' },
    { view: 'settings', href: '#/settings/move', icon: 'target', label: 'Goals' },
  ],
};

let renderedNavCategory = null;
function syncCategoryNav(category, activeView) {
  const nav = document.getElementById('cat-nav');
  if (!nav) return;
  if (renderedNavCategory !== category) {
    const tabs = CATEGORY_NAV_TABS[category] || CATEGORY_NAV_TABS.sleep;
    nav.innerHTML = tabs
      .map((t) => `<a href="${t.href}" data-view="${t.view}">${ico(t.icon)} <span>${t.label}</span></a>`)
      .join('');
    renderedNavCategory = category;
  }
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === activeView));
}

/**
 * Page renderers by the first hash segment (`#/dashboard` → `dashboard`), each called as `render(arg, sub)`.
 * Filled by registerRoutes() at startup.
 * @type {Record<string, (arg?: string, sub?: string) => unknown>}
 */
export const ROUTES = {};

/** @param {Record<string, (arg?: string, sub?: string) => unknown>} routes */
export function registerRoutes(routes) {
  Object.assign(ROUTES, routes);
}

export function currentRoute() {
  const [, name = 'home', arg, sub] = location.hash.split('/');
  return { view: ROUTES[name] ? name : 'home', arg, sub };
}

export function route() {
  closeSidebar();
  closeChartModal();
  closeStampModal({ cancelled: false });
  closeStampConfirm();
  const { view, arg, sub } = currentRoute();
  const isHome = view === 'home';
  const isProfile = view === 'profile';
  const isData = view === 'data';
  const isSleepSettings = view === 'settings' && arg === 'sleep';
  const isActivitySettings = view === 'settings' && (arg === 'move' || arg === 'activity');
  const isActivity = view === 'move' || view === 'activity' || isActivitySettings;
  const isGlobalSettings = view === 'settings' && !isSleepSettings && !isActivitySettings;
  const showCatNav = !isHome && !isProfile && !isData && !isGlobalSettings;
  const activeCategory = isActivity ? 'activity' : 'sleep';
  applyCategoryTheme(showCatNav ? (isActivity ? 'move' : 'sleep') : null);

  document.querySelector('.topbar')?.classList.toggle('is-home', !showCatNav);
  const nav = document.getElementById('cat-nav');
  const navActiveView = isActivity
    ? isActivitySettings
      ? 'settings'
      : ['trends', 'stats', 'history'].includes(arg)
        ? 'trends'
        : 'overview'
    : view === 'assist'
      ? 'log'
      : view === 'goals'
        ? 'settings'
        : view;
  if (nav) {
    nav.hidden = !showCatNav;
    if (showCatNav) syncCategoryNav(activeCategory, navActiveView);
  }
  const crumb = document.getElementById('cat-crumb');
  if (crumb) {
    crumb.hidden = isHome;
    if (isProfile) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('user')} <span>Profile</span>`;
    } else if (isData) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('database')} <span>Data</span>`;
    } else if (isGlobalSettings) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('settings')} <span>Settings</span>`;
    } else if (isActivity) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('activity')} <span>Move</span>`;
    } else if (!isHome) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('moon')} <span>Sleep</span>`;
    }
  }
  document.title = isHome
    ? 'Lifestyle Assistant'
    : isProfile
      ? 'Profile · Lifestyle Assistant'
      : isData
        ? 'Data · Lifestyle Assistant'
        : isGlobalSettings
          ? arg === 'backend'
            ? 'Backend connection · Lifestyle Assistant'
            : arg === 'android'
              ? sub === 'permissions'
                ? 'Permissions · Android settings · Lifestyle Assistant'
                : 'Android settings · Lifestyle Assistant'
              : 'Settings · Lifestyle Assistant'
          : isSleepSettings
            ? sub === 'objectives'
              ? 'Objectives · Sleep settings · Lifestyle Assistant'
              : sub === 'reminders'
                ? 'Sleep reminders · Sleep settings · Lifestyle Assistant'
                : 'Sleep settings · Lifestyle Assistant'
            : isActivitySettings
              ? 'Goals · Move · Lifestyle Assistant'
              : view === 'move' || view === 'activity'
                ? ['trends', 'stats', 'history'].includes(arg)
                  ? 'Calendar & Trends · Move · Lifestyle Assistant'
                  : (!arg || arg === 'overview') && isValidDateKey(sub) && sub < todayKey()
                    ? `${shortDate(sub)} · Move · Lifestyle Assistant`
                    : 'Move · Lifestyle Assistant'
                : view === 'goals'
                  ? 'Objectives · Sleep settings · Lifestyle Assistant'
                  : view === 'dashboard' && isValidDateKey(arg) && arg < todayKey()
                    ? `${shortDate(arg)} · Sleep · Lifestyle Assistant`
                    : 'Sleep · Lifestyle Assistant';
  updateSidebarActive(view);
  state.onSaveShortcut = null;
  ROUTES[view](arg, sub);
  window.scrollTo(0, 0);
}

/** Re-renders the chart pages after the window is resized, so charts fit their new width. */
export function setupResizeRerender() {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const { view, arg, sub } = currentRoute();
      const isActivityTrends = (view === 'move' || view === 'activity') && ['trends', 'stats', 'history'].includes(arg);
      if (
        view === 'stats' ||
        view === 'dashboard' ||
        isActivityTrends ||
        (view === 'home' && state.homeView === 'summary')
      ) {
        const y = window.scrollY;
        ROUTES[view](arg, sub);
        window.scrollTo(0, y);
      }
    }, 250);
  });
}
