// @ts-check
// Hash router: parses #/view/arg/sub, sets the category nav, breadcrumb and title, and renders the page.
import { state } from './state.js';
import { todayKey, shortDate, isValidDateKey } from './dates.js';
import { ico } from '../ui/icons.js';
import { closeSidebar, updateSidebarActive } from '../ui/sidebar.js';
import { closeStampModal, closeStampConfirm } from '../ui/stamp-modal.js';
import { closeChartModal } from '../ui/modal.js';
import { applyCategoryTheme } from '../ui/theme.js';
import { renderActivity } from '../categories/move/routes.js';
import { renderAssist } from '../categories/sleep/assist.js';
import { renderDashboard } from '../categories/sleep/dashboard.js';
import { renderHistory } from '../categories/sleep/history.js';
import { renderLog } from '../categories/sleep/log.js';
import { renderGoals } from '../categories/sleep/objectives.js';
import { renderStats } from '../categories/sleep/stats.js';
import { renderData } from '../views/data.js';
import { renderHome } from '../views/home.js';
import { renderProfile } from '../views/profile.js';
import { renderSettings } from '../views/settings/routes.js';
import { html, setHtml } from './dom.js';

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
    setHtml(
      nav,
      html`${tabs.map((t) => html`<a href="${t.href}" data-view="${t.view}">${ico(t.icon)} <span>${t.label}</span></a>`)}`,
    );
    renderedNavCategory = category;
  }
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === activeView));
}

/**
 * Page renderers by the first hash segment (`#/dashboard` → `dashboard`), each called as `render(arg, sub)`.
 * @type {Record<string, (arg?: string, sub?: string) => unknown>}
 */
export const ROUTES = {
  home: renderHome,
  profile: renderProfile,
  data: renderData,
  settings: renderSettings,
  dashboard: renderDashboard,
  log: renderLog,
  assist: renderAssist,
  stats: renderStats,
  history: renderHistory,
  goals: renderGoals,
  move: renderActivity,
  activity: renderActivity,
};

/** Pages that only show data: they re-render in place when another device or the Android app changes it. */
export const READ_ONLY_VIEWS = new Set(['home', 'dashboard', 'stats', 'history', 'data']);

export function currentRoute() {
  const [, name = 'home', arg, sub] = location.hash.split('/');
  return { view: ROUTES[name] ? name : 'home', arg, sub };
}

/** Draws the current page again if it only shows data (see `READ_ONLY_VIEWS`), after its data changed. */
export function rerenderIfReadOnly() {
  const { view, arg } = currentRoute();
  if (READ_ONLY_VIEWS.has(view)) ROUTES[view](arg);
}

const APP_NAME = 'Lifestyle Assistant';

/**
 * Page titles, before " · Lifestyle Assistant", by route: `view/arg/sub`, then `view/arg`, then `view`, so the most
 * specific match wins. Views that are not listed are Sleep pages.
 * @type {Record<string, string>}
 */
const PAGE_TITLES = {
  profile: 'Profile',
  data: 'Data',
  settings: 'Settings',
  'settings/backend': 'Backend connection',
  'settings/android': 'Android settings',
  'settings/android/permissions': 'Permissions · Android settings',
  'settings/sleep': 'Sleep settings',
  'settings/sleep/objectives': 'Objectives · Sleep settings',
  'settings/sleep/reminders': 'Sleep reminders · Sleep settings',
  'settings/move': 'Goals · Move',
  'settings/activity': 'Goals · Move',
  goals: 'Objectives · Sleep settings',
  move: 'Move',
  'move/trends': 'Calendar & Trends · Move',
  'move/stats': 'Calendar & Trends · Move',
  'move/history': 'Calendar & Trends · Move',
  activity: 'Move',
  'activity/trends': 'Calendar & Trends · Move',
  'activity/stats': 'Calendar & Trends · Move',
  'activity/history': 'Calendar & Trends · Move',
};

/**
 * The browser tab title of a route. A past day on the Sleep dashboard or the Move overview shows that day.
 * @param {string} view
 * @param {string} [arg]
 * @param {string} [sub]
 */
export function pageTitle(view, arg, sub) {
  if (view === 'home') return APP_NAME;
  const isMove = view === 'move' || view === 'activity';
  const day = view === 'dashboard' ? arg : isMove && (!arg || arg === 'overview') ? sub : undefined;
  if (isValidDateKey(day) && day < todayKey()) {
    return `${shortDate(day)} · ${isMove ? 'Move' : 'Sleep'} · ${APP_NAME}`;
  }
  const title = PAGE_TITLES[`${view}/${arg}/${sub}`] ?? PAGE_TITLES[`${view}/${arg}`] ?? PAGE_TITLES[view] ?? 'Sleep';
  return `${title} · ${APP_NAME}`;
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
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico('user')} <span>Profile</span>`);
    } else if (isData) {
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico('database')} <span>Data</span>`);
    } else if (isGlobalSettings) {
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico('settings')} <span>Settings</span>`);
    } else if (isActivity) {
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico('activity')} <span>Move</span>`);
    } else if (!isHome) {
      setHtml(crumb, html`<span class="crumb-sep">/</span> ${ico('moon')} <span>Sleep</span>`);
    }
  }
  document.title = pageTitle(view, arg, sub);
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
