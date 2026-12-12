import * as Act from '../shared/activity.js';
import * as A from '../shared/assisted.js';
import * as I from '../shared/insights.js';
import * as P from '../shared/permissions.js';
import * as R from '../shared/reminders.js';
import * as S from '../shared/stats.js';
import { heatmap, hideTooltip, movingAverage, ring, timeChart } from './charts.js';
import { normalizeServerUrl } from './config.js';
import * as AndroidPermissions from './permissions.js';
import * as Reminders from './reminders.js';
import {
  activityLoggedKeys,
  activityOverviewHash,
  context,
  entries,
  load,
  loggedKeys,
  refreshStateFromStore,
  saveEntries,
  saveSettings,
  store,
  syncAndroidRemindersSoon,
} from './core/data.js';
import { isValidDateKey, longDate, shortDate, todayKey } from './core/dates.js';
import { bindView, esc, main } from './core/dom.js';
import { isCardOpen, loadPrefs, saveHomeView } from './core/prefs.js';
import { ROUTES, currentRoute, registerRoutes, route, setupResizeRerender } from './core/router.js';
import { state } from './core/state.js';
import { bindAndroidPermissionActions, renderAndroidPermissionRowsHtml } from './ui/android-permissions.js';
import { collapsibleCard, wireCollapsibles } from './ui/cards.js';
import { radio } from './ui/forms.js';
import { ico } from './ui/icons.js';
import { setupKeyBindings } from './ui/keys.js';
import { syncModalScrollLock } from './ui/modal.js';
import { closeTopOverlay } from './ui/overlays.js';
import { progressBar } from './ui/progress.js';
import { setupSidebar } from './ui/sidebar.js';
import { closeStampModal, openSleepScreenModal, showStampConfirm } from './ui/stamp-modal.js';
import { connectionBannerHtml, setupSyncPill, updateSyncPill } from './ui/sync-status.js';
import { setupThemeToggle } from './ui/theme.js';
import { toast } from './ui/toast.js';
import { renderAssist } from './categories/sleep/assist.js';
import { renderDashboard } from './categories/sleep/dashboard.js';
import { SLEEP_HEATMAP_LEGEND, renderSleepHeatmap } from './categories/sleep/heatmap.js';
import { renderHistory } from './categories/sleep/history.js';
import { renderLog } from './categories/sleep/log.js';
import { scoreTrendTitle } from './categories/sleep/metrics.js';
import { renderGoals } from './categories/sleep/objectives.js';
import {
  renderAndroidRemindersCard,
  renderSleepReminders,
  sleepRemindersStatusBadge,
} from './categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from './categories/sleep/settings.js';
import { openChartModal, renderStats } from './categories/sleep/stats.js';

// ---------------- landing page (categories) ----------------

const TREND_META = {
  up: { icon: 'trendUp', label: 'Trending up' },
  down: { icon: 'trendDown', label: 'Trending down' },
  flat: { icon: 'trendFlat', label: 'Stable' },
};

const ACTIVITY_HEATMAP_LEGEND =
  '<span class="legend"><i class="act-hm-0"></i>Sedentary <i class="act-hm-1"></i>Light <i class="act-hm-2"></i>Moderate <i class="act-hm-3"></i>Goal <i class="act-hm-4"></i>Peak</span>';

const ACTIVITY_LEVEL_COLORS = ['var(--act-0)', 'var(--act-1)', 'var(--act-2)', 'var(--act-3)', 'var(--act-stretch)'];

const activityHeatClass = (level) => (level == null ? 'hm-empty' : `act-hm-${Math.max(0, Math.min(4, level))}`);

function renderActivityHeatmap(container, { endDate = todayKey(), selectedKey = null } = {}) {
  if (!container) return;
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const hmKeys = S.dateRange(S.addDays(endDate, -364), endDate);
  heatmap(container, {
    keys: hmKeys,
    values: Object.fromEntries(hmKeys.map((k) => [k, Act.stepIntensityLevel(Act.daySteps(e, k), obj)])),
    classFor: activityHeatClass,
    label: (level, k) => {
      const st = Act.daySteps(e, k);
      const status = Act.stepStatus(st, obj);
      const dist = obj.showDistance && st != null ? ` · ~${Act.formatDistance(st, obj)}` : '';
      return `<b>${Act.formatSteps(st)}</b> steps${dist}${status ? `<br><span class="tt-muted">${Act.STEP_STATUS_LABELS[status]}</span>` : ''}`;
    },
    selectedKey,
    onClick: (k) => {
      location.hash = activityOverviewHash(k);
    },
  });
}

// Add future categories (and their landing-page summaries) here as they are implemented.
const CATEGORIES = [
  {
    id: 'sleep',
    name: 'Sleep',
    icon: 'moon',
    route: '#/dashboard',
    metrics: () => {
      const ctx = context();
      const today = todayKey();
      const score = ctx.scores[today];
      const trend = S.recentScoreTrend(entries(), state.settings, today);
      return [
        { label: 'Score', value: score == null ? '—' : `${score}` },
        {
          label: '14-day avg',
          value: trend.average == null ? '—' : `${Math.round(trend.average)}`,
          trend: trend.direction
            ? {
                direction: trend.direction,
                title: scoreTrendTitle(trend, today),
              }
            : null,
        },
      ];
    },
    summary: {
      subtitle: 'Sleep score – last 12 months',
      legendHtml: SLEEP_HEATMAP_LEGEND,
      render: (container) => renderSleepHeatmap(container),
    },
  },
  {
    id: 'activity',
    name: 'Move',
    icon: 'activity',
    route: '#/move/overview',
    metrics: () => {
      const today = todayKey();
      const obj = Act.activityObjectives(state.settings);
      const todaySteps = Act.daySteps(entries(), today);
      const week = Act.weekSummary(entries(), S.weekStart(today), state.settings, today);
      const paceTrend =
        week.loggedDays > 0
          ? week.weeklyGoalMet || week.paceDelta >= 500
            ? {
                direction: 'up',
                title: week.weeklyGoalMet
                  ? `Weekly goal reached (${Act.formatSteps(week.totalSteps)} steps)`
                  : `${Act.formatSteps(week.paceDelta)} steps ahead of weekly pace`,
              }
            : week.paceDelta > -1500
              ? {
                  direction: 'flat',
                  title: `On pace (${week.activeDays}/${obj.activeDaysPerWeek} active days this week)`,
                }
              : null
          : null;
      return [
        { label: 'Today', value: todaySteps == null ? '—' : Act.formatSteps(todaySteps) },
        {
          label: 'This week',
          value: `${Act.formatCompactSteps(week.totalSteps)} / ${Act.formatCompactSteps(obj.weeklySteps)}`,
          trend: paceTrend,
        },
      ];
    },
    summary: {
      subtitle: 'Daily steps – last 12 months',
      legendHtml: ACTIVITY_HEATMAP_LEGEND,
      render: (container) => renderActivityHeatmap(container),
    },
  },
];

function categoryCard(cat) {
  const metrics = cat.metrics
    ? `<div class="cat-metrics">${cat
        .metrics()
        .map((m) => {
          const meta = m.trend && TREND_META[m.trend.direction];
          const tip = meta ? m.trend.title || meta.label : '';
          const arrow = meta
            ? `<span class="cat-trend cat-trend-${esc(m.trend.direction)}" title="${esc(tip)}" aria-label="${esc(tip)}">${ico(meta.icon)}</span>`
            : '';
          return `<div class="cat-metric"><span>${esc(m.label)}</span><b>${esc(m.value)}${arrow}</b></div>`;
        })
        .join('')}</div>`
    : '';
  return `<a href="${cat.route}" class="cat-card cat-${cat.id}" data-category="${cat.id}">
    <div class="cat-head">
      <span class="cat-icon">${ico(cat.icon)}</span>
      <h3>${esc(cat.name)}</h3>
    </div>
    ${metrics}
  </a>`;
}

function summaryCard(cat) {
  const hasSummary = Boolean(cat.summary?.render);
  return `<article class="card summary-card summary-${cat.id}" data-summary="${cat.id}">
    <a href="${cat.route}" class="summary-head">
      <div class="summary-title">
        <span class="summary-icon">${ico(cat.icon)}</span>
        <div class="summary-title-text">
          <h3>${esc(cat.name)}</h3>
          ${cat.summary?.subtitle ? `<span class="summary-sub">${esc(cat.summary.subtitle)}</span>` : ''}
        </div>
      </div>
      <span class="summary-open"><span>Open</span>${ico('chevronRight')}</span>
    </a>
    ${
      hasSummary
        ? `
    <div class="summary-body">
      ${cat.summary.legendHtml ? `<div class="summary-legend">${cat.summary.legendHtml}</div>` : ''}
      <div id="home-summary-${cat.id}" class="scroll-x"></div>
    </div>`
        : ''
    }
  </article>`;
}

function renderHome() {
  hideTooltip();
  const today = todayKey();
  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = I.homeGreeting(hour, name);
  const isSummary = state.homeView === 'summary';

  main.innerHTML = `
  ${connectionBannerHtml()}
  <section class="hero home-hero">
    <h1>${esc(greet)}</h1>
    <p class="muted">${longDate(today)}</p>
  </section>

  <section>
    <div class="section-head home-section-head">
      <h2>${isSummary ? 'Summary' : 'Categories'}</h2>
      <div class="seg ranges home-view-toggle" role="tablist" aria-label="Landing page view">
        <button type="button" role="tab" aria-selected="${!isSummary}" class="${!isSummary ? 'active' : ''}" data-home-view="categories">Categories</button>
        <button type="button" role="tab" aria-selected="${isSummary}" class="${isSummary ? 'active' : ''}" data-home-view="summary">Summary</button>
      </div>
    </div>
    ${
      isSummary
        ? `<div class="summary-stack">${CATEGORIES.map(summaryCard).join('')}</div>`
        : `<div class="category-grid">${CATEGORIES.map(categoryCard).join('')}</div>`
    }
  </section>`;

  main.querySelectorAll('[data-home-view]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.homeView;
      if (next === state.homeView) return;
      saveHomeView(next);
      renderHome();
    };
  });

  if (isSummary) {
    for (const cat of CATEGORIES) {
      if (cat.summary?.render) {
        cat.summary.render(document.getElementById(`home-summary-${cat.id}`));
      }
    }
  }
}

// ---------------- profile ----------------

function renderProfile() {
  const { profile } = state.settings;
  main.innerHTML = `
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('user')} Profile</h1></div>
    <p class="muted">Personal information used across Lifestyle Assistant.</p>

    <form id="profile-form" class="card" autocomplete="off">
      <h3>Personal info</h3>
      <label>Your name
        <input name="name" value="${esc(profile.name)}" placeholder="e.g. Alex" autocomplete="name">
      </label>
      <p class="muted small">Used in greetings on your home screen and category dashboards, and synced across your devices.</p>
      <div class="row" style="margin-top:14px">
        <button type="submit" class="btn primary">${ico('save')} Save profile</button>
      </div>
    </form>
  </div>`;

  const form = document.getElementById('profile-form');
  const doSave = async () => {
    const f = new FormData(form);
    try {
      await saveSettings({ profile: { name: String(f.get('name') || '').trim() } });
      toast('Profile saved');
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}

// ---------------- settings ----------------

function backendStatusBadge(info = store.getStatus()) {
  if (info.status === 'synced')
    return { cls: 'rem-badge-ok', label: info.pendingCount ? `Pending (${info.pendingCount})` : 'Synced' };
  if (info.status === 'syncing') return { cls: 'rem-badge-muted', label: 'Syncing…' };
  if (info.status === 'offline')
    return { cls: 'rem-badge-warn', label: info.pendingCount ? `Offline (${info.pendingCount})` : 'Offline' };
  if (info.status === 'auth-required') return { cls: 'rem-badge-warn', label: 'Token needed' };
  if (info.status === 'unconfigured') return { cls: 'rem-badge-warn', label: 'Not connected' };
  if (info.status === 'error') return { cls: 'rem-badge-err', label: 'Sync error' };
  return { cls: 'rem-badge-muted', label: 'Ready' };
}

function androidPermissionsSummaryBadge(status = AndroidPermissions.getCachedPermissionsStatus()) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) {
    return '<span class="rem-badge rem-badge-muted">Android app</span>';
  }
  if (!status) {
    return '<span class="rem-badge rem-badge-muted">Checking…</span>';
  }
  const summary = P.summarizeAndroidPermissions(status);
  if (summary.allGranted) {
    return `<span class="rem-badge rem-badge-ok">${summary.grantedCount}/${summary.totalCount} allowed</span>`;
  }
  return `<span class="rem-badge rem-badge-warn">${summary.missingCount} needed</span>`;
}

function androidPermissionGroupBadge(evaluatedGroup, interactive) {
  if (!interactive) {
    const label = evaluatedGroup.totalCount === 1 ? '1 permission' : `${evaluatedGroup.totalCount} permissions`;
    return `<span class="rem-badge rem-badge-muted">${label}</span>`;
  }
  if (evaluatedGroup.allGranted) {
    return `<span class="rem-badge rem-badge-ok">${evaluatedGroup.grantedCount}/${evaluatedGroup.totalCount} allowed</span>`;
  }
  return `<span class="rem-badge rem-badge-warn">${evaluatedGroup.missingCount} needed</span>`;
}

function refreshAndroidBadgeSlot(slotId) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) return;
  AndroidPermissions.getAndroidPermissionsStatus()
    .then((status) => {
      const slot = document.getElementById(slotId);
      if (slot) slot.innerHTML = androidPermissionsSummaryBadge(status);
    })
    .catch(() => {});
}

function renderSettings(section, sub) {
  if (section === 'sleep') {
    if (sub === 'objectives') {
      renderGoals();
      return;
    }
    if (sub === 'reminders') {
      renderSleepReminders();
      return;
    }
    renderSleepSettingsHub();
    return;
  }
  if (section === 'move' || section === 'activity') {
    renderActivityGoals();
    return;
  }
  if (section === 'android') {
    if (sub === 'permissions') {
      renderAndroidPermissions();
      return;
    }
    renderAndroidSettingsHub();
    return;
  }
  if (section === 'backend') {
    renderBackendSettings();
    return;
  }
  renderSettingsHub();
}

function renderSettingsHub() {
  const sleepBadge = sleepRemindersStatusBadge();
  const actObj = Act.activityObjectives(state.settings);
  const activityBadge = `<span class="rem-badge rem-badge-muted">${Act.formatCompactSteps(actObj.dailyGoal)}/day · ${Act.formatCompactSteps(actObj.weeklySteps)}/wk</span>`;
  const androidBadge = androidPermissionsSummaryBadge();
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const bBadge = backendStatusBadge(syncInfo);
  let serverLabel = cfg.isNative ? 'No server configured' : 'Same-origin server';
  if (cfg.serverUrl) {
    try {
      serverLabel = new URL(cfg.serverUrl).host || cfg.serverUrl;
    } catch {
      serverLabel = cfg.serverUrl;
    }
  }

  main.innerHTML = `
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('settings')} Settings</h1></div>
    <p class="muted">Choose a settings category to configure this device.</p>

    <div class="settings-list">
      <a href="#/settings/sleep" class="settings-card">
        <span class="settings-card-ico is-sleep">${ico('moon')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Sleep settings</h3>
            ${sleepBadge}
          </div>
          <p class="muted small">Sleep objectives, Android wind-down &amp; bedtime reminders, overnight sleep guard, and permissions.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/move" class="settings-card">
        <span class="settings-card-ico is-activity">${ico('activity')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Move goals</h3>
            ${activityBadge}
          </div>
          <p class="muted small">Daily &amp; peak step goals, weekly volume and active-days rhythm, and distance estimates.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/android" class="settings-card">
        <span class="settings-card-ico is-android">${ico('smartphone')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Android settings</h3>
            <span id="settings-android-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Device-specific Android settings and centralized app permissions.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/backend" class="settings-card">
        <span class="settings-card-ico is-backend">${ico('server')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Backend connection</h3>
            <span class="rem-badge ${bBadge.cls}">${esc(bBadge.label)}</span>
          </div>
          <p class="muted small">Server URL, API Bearer token, and multi-device synchronization · <span>${esc(serverLabel)}</span></p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`;

  refreshAndroidBadgeSlot('settings-android-badge');
}

function renderAndroidSettingsHub() {
  const androidBadge = androidPermissionsSummaryBadge();
  const groupTitles = P.listPermissionGroups().map((g) => g.title);
  const groupSummary = groupTitles.length ? `Currently used by: ${groupTitles.join(', ')}.` : '';

  main.innerHTML = `
  <div class="settings-hub">
    <div class="settings-nav-top">
      <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
    </div>
    <div class="page-head">
      <h1>${ico('smartphone')} Android settings</h1>
    </div>
    <p class="muted">Settings specific to the Lifestyle Assistant Android app on this device.</p>

    <div class="settings-list">
      <a href="#/settings/android/permissions" class="settings-card">
        <span class="settings-card-ico is-permissions">${ico('shieldCheck')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Permissions</h3>
            <span id="android-perms-hub-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Centralized Android permissions requested across all features of the app. ${esc(groupSummary)}</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`;

  refreshAndroidBadgeSlot('android-perms-hub-badge');
}

function renderAndroidPermissions() {
  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const initialBadge = isAndroid
    ? androidPermissionsSummaryBadge()
    : '<span class="rem-badge rem-badge-muted">Android app only</span>';

  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/android">${ico('arrowLeft')} Android settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('shieldCheck')} Permissions</h1>
    <span id="android-perms-page-badge">${initialBadge}</span>
  </div>
  <p class="muted">${
    isAndroid
      ? 'Manage all Android permissions requested by Lifestyle Assistant in one place. Status stays synchronized with each feature’s settings.'
      : 'Android permissions are managed directly inside the Lifestyle Assistant Android app on your phone or tablet. Below are all permissions requested across the app.'
  }</p>
  <div id="android-perms-content"></div>`;

  renderAndroidPermissionsContent();
}

async function renderAndroidPermissionsContent() {
  const host = document.getElementById('android-perms-content');
  if (!host) return;

  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const status = isAndroid ? (await AndroidPermissions.getAndroidPermissionsStatus()) || {} : {};

  // Guard against route change while awaiting native status
  const currentHost = document.getElementById('android-perms-content');
  if (!currentHost || currentHost !== host) return;

  const summary = P.summarizeAndroidPermissions(status);
  const pageBadge = document.getElementById('android-perms-page-badge');
  if (pageBadge) {
    pageBadge.innerHTML = isAndroid
      ? androidPermissionsSummaryBadge(status)
      : '<span class="rem-badge rem-badge-muted">Android app only</span>';
  }

  currentHost.innerHTML = `
    ${summary.groups
      .map(
        (group) => `
      <section class="card perm-group-card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${ico(group.icon)} ${esc(group.title)}</h3>
            ${androidPermissionGroupBadge(group, isAndroid)}
          </div>
          ${
            group.settingsHref
              ? `<a class="btn btn-sm" href="${esc(group.settingsHref)}">${esc(group.settingsLabel || 'Open settings')} ${ico('chevronRight')}</a>`
              : ''
          }
        </div>
        <p class="muted small">${esc(group.description)}</p>
        <div class="rem-perms perm-group-list">
          ${renderAndroidPermissionRowsHtml(group, { interactive: isAndroid })}
        </div>
      </section>`,
      )
      .join('')}
    <p class="muted small perm-footnote">Permissions required by future app features will also appear here automatically.</p>`;

  if (isAndroid) {
    bindAndroidPermissionActions(currentHost, () => renderAndroidPermissionsContent());
  }
}

function renderBackendSettings() {
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);

  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('server')} Backend connection</h1>
    <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
  </div>
  <section class="card">
    <div class="card-head">
      <h3>Server connection &amp; multi-device sync</h3>
      <span class="small muted">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</span>
    </div>
    <p class="muted small">${
      cfg.isNative
        ? 'Enter your private Tailscale server URL (e.g. <code>https://lifestyle-assistant.&lt;tailnet&gt;.ts.net</code>) to synchronize this tablet with your server.'
        : 'Leave Server URL blank when opening this app directly from your server. On a tablet app, enter your Tailscale HTTPS URL.'
    }</p>
    <form id="conn-form" class="conn-form">
      <div class="grid cards2">
        <label>Server URL
          <input type="url" name="serverUrl" value="${esc(cfg.serverUrl)}" placeholder="${cfg.isNative ? 'https://lifestyle-assistant.tailnet.ts.net' : 'Same origin (blank)'}">
        </label>
        <label>API Bearer Token <span class="muted small">(optional)</span>
          <input type="password" name="apiToken" value="${esc(cfg.apiToken)}" placeholder="Leave blank if API_TOKEN is not set" autocomplete="off">
        </label>
      </div>
      <div class="row">
        <button type="submit" class="btn primary">${ico('save')} Save &amp; sync</button>
        <button type="button" class="btn" id="conn-test">Test connection</button>
        <button type="button" class="btn" id="conn-sync">Sync now</button>
      </div>
      <p class="muted small" id="conn-msg">Device ID: <code>${esc(cfg.clientId)}</code>${syncInfo.lastError ? ` · Last issue: ${esc(syncInfo.lastError)}` : ''}</p>
    </form>
  </section>`;

  const connForm = document.getElementById('conn-form');
  const connMsg = document.getElementById('conn-msg');
  connForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    const res = await store.updateConnection({ serverUrl, apiToken });
    refreshStateFromStore();
    if (res.ok) {
      toast('Connected & synced!');
      renderBackendSettings();
    } else {
      const msg = res.status?.lastError || 'Could not sync with server';
      toast(esc(msg), 'warn');
      renderBackendSettings();
    }
  };
  document.getElementById('conn-test').onclick = async () => {
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    connMsg.textContent = 'Testing connection…';
    try {
      const h = await store.testConnection({ serverUrl, apiToken });
      if (h.authRequired && !h.authenticated) {
        connMsg.textContent = `Server v${h.version} reachable, but a valid API Bearer token is required.`;
        toast('Server reachable — valid API token required', 'warn');
      } else {
        connMsg.textContent = `Connected to server v${h.version} (rev ${h.serverRev ?? 0}${h.authRequired ? ', token verified' : ''}).`;
        toast('Connection successful!');
      }
    } catch (err) {
      connMsg.textContent = `Connection failed: ${err.message}`;
      toast(`Connection failed: ${esc(err.message)}`, 'error');
    }
  };
  document.getElementById('conn-sync').onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderBackendSettings();
  };
}

// ---------------- data ----------------

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderData() {
  const keys = [...new Set([...loggedKeys(), ...activityLoggedKeys()])].sort();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);
  main.innerHTML = `
  <div class="page-head"><h1>${ico('database')} Your data</h1></div>

  <section class="grid cards2">
    <div class="card">
      <h3>Export</h3>
      <p class="muted">${keys.length} days logged${keys.length ? ` (${shortDate(keys[0])} → ${shortDate(keys.at(-1))})` : ''}. Server data is stored in SQLite (<code>data/lifestyle.db</code>) with daily JSON backups in <code>data/backups/</code>, and cached locally on this device for offline use.</p>
      <div class="row"><button class="btn primary" id="exp-json">${ico('download')} Download JSON backup</button><button class="btn" id="exp-csv">${ico('download')} Export CSV (Excel)</button></div>
    </div>
    <div class="card">
      <h3>Import</h3>
      <p class="muted">Restore a JSON backup exported from this app. Matching dates are merged cleanly and synced across all devices.</p>
      <input type="file" id="imp" accept=".json,application/json">
      <p class="muted small">To import an Excel workbook in the original template format, run:<br><code>python tools/import_excel.py "path\\to\\Habits Template.xlsx"</code></p>
    </div>
  </section>

  <section class="card data-sync-strip">
    <div>
      <div class="data-sync-title">
        <strong>${ico('server')} Backend connection</strong>
        <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
      </div>
      <p class="muted small">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</p>
    </div>
    <div class="row">
      <button type="button" class="btn" id="data-sync-now">Sync now</button>
      <a class="btn primary" href="#/settings/backend">${ico('settings')} Backend settings</a>
    </div>
  </section>`;

  document.getElementById('data-sync-now').onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderData();
  };

  document.getElementById('exp-json').onclick = () =>
    download(`lifestyle-backup-${todayKey()}.json`, JSON.stringify(state.doc, null, 2), 'application/json');
  document.getElementById('exp-csv').onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = ['date', 'score', 'sleepHours', ...S.SLEEP_FIELDS, ...Act.ACTIVITY_FIELDS];
    const lines = keys.map((k) => {
      const x = entries()[k] || {};
      const sl = S.nightSleepHours(entries(), k);
      return [
        k,
        S.dayScore(entries(), k, state.settings)?.score,
        sl == null ? null : sl.toFixed(2),
        ...S.SLEEP_FIELDS.map((f) => (f === 'napMin' ? S.napMinutes(x) : x[f])),
        ...Act.ACTIVITY_FIELDS.map((f) => x[f]),
      ]
        .map(q)
        .join(',');
    });
    download(`lifestyle-${todayKey()}.csv`, `\ufeff${[header.map(q).join(','), ...lines].join('\n')}`, 'text/csv');
  };
  document.getElementById('imp').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const doc = JSON.parse(await file.text());
      if (!doc.entries || typeof doc.entries !== 'object') throw new Error('No "entries" found in file');
      const n = Object.keys(doc.entries).length;
      if (!confirm(`Import ${n} days from ${file.name}? Matching dates will be updated.`)) return;
      const importSettings = Boolean(doc.settings && confirm('Also import objectives and profile from this file?'));
      const res = await store.importBackup(doc, { importSettings });
      refreshStateFromStore();
      const msg = res.mode === 'offline-queued' ? `Imported ${n} days offline (queued to sync)` : `Imported ${n} days`;
      toast(res.backup ? `${msg}. Previous data saved as ${esc(res.backup)}` : msg);
      renderData();
    } catch (err) {
      toast(`Import failed: ${esc(err.message)}`, 'error');
    }
  };
}

// ---------------- activity category ----------------

const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const ACTIVITY_TREND_RANGES = [
  ['1w', '1 week'],
  ['4w', '4 weeks'],
  ['12w', '12 weeks'],
  ['26w', '6 months'],
  ['52w', '1 year'],
  ['logged', 'Logged period'],
  ['all', 'All time'],
];

function activityLevelColor(level) {
  if (level == null) return 'var(--border)';
  return ACTIVITY_LEVEL_COLORS[Math.max(0, Math.min(4, level))] || 'var(--act-0)';
}

function miniStepRing(progress, level, dayNum) {
  const size = 34;
  const stroke = 3.2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress || 0));
  const color = level == null ? 'transparent' : activityLevelColor(level);
  return `<span class="act-cal-ring-wrap">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg" fill="none"/>
      ${level != null ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" fill="none" stroke="${color}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0.05, p))}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}
    </svg>
    <span class="act-cal-day-num">${dayNum}</span>
  </span>`;
}

/**
 * Lightweight inline Steps Editor Modal used from Today's Progress, the Mon–Sun week strip,
 * and the Monthly Calendar — eliminates the need for a separate Log page.
 */
function openStepsModal({ key, onSaved }) {
  closeStampModal({ cancelled: false });
  const modal = document.createElement('div');
  modal.id = 'stamp-modal';
  modal.className = 'stamp-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'stamp-modal-title');
  document.body.appendChild(modal);

  const today = todayKey();
  let activeKey = isValidDateKey(key) && key <= today ? key : today;
  let busy = false;
  state.activeStampModal = { el: modal, onCancel: null };
  syncModalScrollLock();

  const renderModal = () => {
    const obj = Act.activityObjectives(state.settings);
    const currentSteps = Act.daySteps(entries(), activeKey);
    const isToday = activeKey === today;
    const isYesterday = activeKey === S.addDays(today, -1);
    const dateLabel = isToday ? 'Today' : isYesterday ? 'Yesterday' : shortDate(activeKey);
    const prevKey = S.addDays(activeKey, -1);
    const nextKey = S.addDays(activeKey, 1);

    const presets = [
      ...new Set([3000, 5000, obj.dailyGoal, ...(obj.stretchGoal ? [obj.stretchGoal] : []), 12000, 15000]),
    ]
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

    modal.innerHTML = `
      <div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <div class="steps-modal-date-nav">
            <button type="button" class="btn btn-sm" id="steps-modal-prev" title="Previous day" aria-label="Previous day">←</button>
            <span class="stamp-time-pill">${ico('footprints')} ${esc(dateLabel)}</span>
            <button type="button" class="btn btn-sm" id="steps-modal-next" title="Next day" aria-label="Next day" ${nextKey > today ? 'disabled' : ''}>→</button>
          </div>
          <button type="button" class="stamp-modal-close" id="stamp-modal-close" aria-label="Close">${ico('x')}</button>
        </div>
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${currentSteps != null ? `Steps for ${esc(dateLabel)}` : `Log steps for ${esc(dateLabel)}`}</h2>
          <p>${esc(longDate(activeKey))}</p>
        </div>
        <form id="steps-quick-form" class="stamp-custom-form" autocomplete="off">
          <div class="stamp-custom-row">
            <input type="number" id="steps-quick-input" min="0" step="1" inputmode="numeric" value="${currentSteps != null ? esc(Math.round(currentSteps)) : ''}" placeholder="e.g. ${obj.dailyGoal}" required>
            <button type="submit" class="btn primary">${ico('check')} Save</button>
          </div>
        </form>
        <div id="steps-modal-preview" class="steps-modal-preview"></div>
        <div class="steps-modal-group">
          <span class="small muted">Quick add</span>
          <div class="stamp-duration-grid steps-add-grid">
            ${[500, 1000, 2500, 5000].map((d) => `<button type="button" class="stamp-dur-btn" data-add="${d}">+${d.toLocaleString()}</button>`).join('')}
          </div>
        </div>
        <div class="steps-modal-group">
          <span class="small muted">Quick set</span>
          <div class="stamp-duration-grid">
            ${presets.map((p) => `<button type="button" class="stamp-dur-btn" data-set="${p}">${p.toLocaleString()}</button>`).join('')}
          </div>
        </div>
        <div class="steps-modal-foot">
          ${currentSteps != null ? '<button type="button" class="btn danger btn-sm" id="steps-modal-clear">Clear day</button>' : '<span class="small muted">Rest days stay quiet — never marked as failures.</span>'}
          <button type="button" class="btn btn-sm" id="steps-modal-cancel">Close</button>
        </div>
      </div>`;

    const input = document.getElementById('steps-quick-input');
    const previewEl = document.getElementById('steps-modal-preview');

    const updateLivePreview = () => {
      const raw = input.value.trim();
      const val = raw === '' ? null : Number(raw);
      const valid = val != null && Number.isFinite(val) && val >= 0;
      const lvl = valid ? Act.stepIntensityLevel(val, obj) : null;
      const status = valid ? Act.stepStatus(val, obj) : null;
      const pct = valid ? Math.round((val / Math.max(1, obj.dailyGoal)) * 100) : 0;
      const dist = valid && obj.showDistance ? ` · ~${Act.formatDistance(val, obj)}` : '';
      const barMax = obj.stretchGoal && valid && val > obj.dailyGoal ? obj.stretchGoal : obj.dailyGoal;
      const barPct = valid ? Math.min(1, val / Math.max(1, barMax)) : 0;
      previewEl.innerHTML = `
        <div class="steps-modal-preview-top">
          <span>${valid ? `<b>${pct}%</b> of ${Act.formatSteps(obj.dailyGoal)} goal${dist}` : `Daily goal: <b>${Act.formatSteps(obj.dailyGoal)}</b>${obj.stretchGoal ? ` · Peak: ${Act.formatSteps(obj.stretchGoal)}` : ''}`}</span>
          <span class="small muted">${status ? Act.STEP_STATUS_LABELS[status] : 'Not logged'}</span>
        </div>
        ${progressBar(barPct, activityLevelColor(lvl))}`;
    };

    const commitSteps = async (valOrNull) => {
      if (busy) return;
      busy = true;
      modal.querySelectorAll('button, input').forEach((n) => {
        n.disabled = true;
      });
      try {
        const nextEntry = Act.mergeActivityLog(entries(), activeKey, { steps: valOrNull });
        await saveEntries({ [activeKey]: nextEntry });
        toast(valOrNull == null ? `Cleared steps for ${dateLabel}` : `Saved ${Act.formatSteps(valOrNull)} steps`);
        closeStampModal({ cancelled: false });
        if (onSaved) onSaved(activeKey);
      } catch (err) {
        busy = false;
        modal.querySelectorAll('button, input').forEach((n) => {
          n.disabled = false;
        });
        toast(`Could not save: ${esc(err.message)}`, 'error');
      }
    };

    document.getElementById('stamp-modal-close').onclick = () => closeStampModal({ cancelled: true });
    document.getElementById('steps-modal-cancel').onclick = () => closeStampModal({ cancelled: true });
    document.getElementById('steps-modal-prev').onclick = () => {
      activeKey = prevKey;
      renderModal();
    };
    document.getElementById('steps-modal-next').onclick = () => {
      if (nextKey <= today) {
        activeKey = nextKey;
        renderModal();
      }
    };
    const clearBtn = document.getElementById('steps-modal-clear');
    if (clearBtn) clearBtn.onclick = () => commitSteps(null);

    document.getElementById('steps-quick-form').onsubmit = (ev) => {
      ev.preventDefault();
      const raw = input.value.trim();
      const val = Number(raw);
      if (raw === '' || !Number.isFinite(val) || val < 0) {
        input.focus();
        return;
      }
      commitSteps(Math.round(val));
    };
    modal.querySelectorAll('[data-add]').forEach((btn) => {
      btn.onclick = () => {
        const cur = Number(input.value) || 0;
        input.value = String(Math.max(0, Math.round(cur + Number(btn.dataset.add))));
        updateLivePreview();
        input.focus();
      };
    });
    modal.querySelectorAll('[data-set]').forEach((btn) => {
      btn.onclick = () => commitSteps(Number(btn.dataset.set));
    });
    input.addEventListener('input', updateLivePreview);
    updateLivePreview();
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  };

  modal.onclick = (ev) => {
    if (ev.target === modal && !busy) closeStampModal({ cancelled: true });
  };
  renderModal();
}

function renderActivity(sub = 'overview', arg) {
  if (sub === 'trends' || sub === 'stats' || sub === 'history') {
    renderActivityTrends();
    return;
  }
  if (sub === 'log') {
    const key = isValidDateKey(arg) && arg <= todayKey() ? arg : todayKey();
    renderActivityOverview(key, { openEditorFor: key });
    return;
  }
  renderActivityOverview(arg);
}

function renderActivityOverview(focusKey, { openEditorFor = null, preserveWeek = false } = {}) {
  const today = todayKey();
  const viewDate = isValidDateKey(focusKey) && focusKey < today ? focusKey : today;
  const isPastDay = viewDate !== today;
  const obj = Act.activityObjectives(state.settings);
  const e = entries();
  const currentMonday = S.weekStart(today);

  if (!preserveWeek && isValidDateKey(focusKey) && focusKey <= today) {
    state.activityWeekStart = S.weekStart(focusKey);
  } else if (!preserveWeek || !state.activityWeekStart || state.activityWeekStart > currentMonday) {
    state.activityWeekStart = currentMonday;
  }

  const viewedMonday = state.activityWeekStart;
  const selectedDay = viewDate;
  const daySteps = Act.daySteps(e, viewDate);
  const dayStatus = Act.stepStatus(daySteps, obj);
  const thisWeek = Act.weekSummary(e, currentMonday, state.settings, today);
  const viewedWeek =
    viewedMonday === currentMonday ? thisWeek : Act.weekSummary(e, viewedMonday, state.settings, today);
  const wStreak = Act.weeklyStreak(e, state.settings, viewDate);
  const records = Act.activityRecords(e, state.settings, viewDate);
  const ins = Act.activityInsights(e, state.settings, viewDate);

  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const yesterday = S.addDays(today, -1);
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  const pastHeading =
    viewDate === yesterday
      ? 'Yesterday'
      : viewDate === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(viewDate);
  const pastMessage =
    daySteps != null
      ? 'You are viewing a previously logged day — you can still update its steps or navigate to another date.'
      : 'You are viewing a past day (not logged yet) — tap below to log steps for this date.';

  // Selected day's progress bar & ring math
  const dayGoalPct = daySteps != null ? Math.round((daySteps / Math.max(1, obj.dailyGoal)) * 100) : 0;
  const barScale =
    obj.stretchGoal && daySteps != null && daySteps > obj.dailyGoal
      ? Math.max(obj.stretchGoal, daySteps)
      : obj.stretchGoal || obj.dailyGoal;
  const dayBarPct = daySteps != null ? Math.min(100, (daySteps / Math.max(1, barScale)) * 100) : 0;
  const goalMarkerPct = obj.stretchGoal ? Math.min(98, (obj.dailyGoal / Math.max(1, barScale)) * 100) : null;
  const ringProgress = daySteps != null ? Math.min(1, daySteps / Math.max(1, obj.dailyGoal)) : 0;
  const ringColor = dayStatus === 'stretch' ? '#93c5fd' : dayStatus === 'goal' ? '#6ee7b7' : '#ffffff';

  // Mon–Sun bar chart scale
  const maxWeekVal = Math.max(
    obj.stretchGoal ? obj.stretchGoal * 1.1 : obj.dailyGoal * 1.15,
    obj.dailyGoal * 1.15,
    ...viewedWeek.days.map((d) => d.steps || 0),
  );
  const goalLineBottomPct = Math.max(4, Math.min(96, (obj.dailyGoal / maxWeekVal) * 100));
  const peakLineBottomPct = obj.stretchGoal ? Math.max(4, Math.min(96, (obj.stretchGoal / maxWeekVal) * 100)) : null;
  const goalLabelBelow = peakLineBottomPct != null && peakLineBottomPct - goalLineBottomPct < 20;

  // Weekly pace label & semantic bar color (Red → Amber → Green → Blue)
  const weeklyStretchTarget = obj.stretchGoal ? obj.stretchGoal * 7 : null;
  const weeklyStretchMet = weeklyStretchTarget != null && viewedWeek.totalSteps >= weeklyStretchTarget;
  const paceRatio = viewedWeek.expectedToDate > 0 ? viewedWeek.totalSteps / viewedWeek.expectedToDate : 0;
  let paceBadgeHtml;
  let weeklyBarColor = 'var(--act-3)';
  if (weeklyStretchMet) {
    paceBadgeHtml = `<span class="pill pill-act-stretch">${ico('trophy')} Peak week reached!</span>`;
    weeklyBarColor = 'var(--act-stretch)';
  } else if (viewedWeek.weeklyGoalMet) {
    paceBadgeHtml = `<span class="pill pill-act-ok">${ico('trophy')} Weekly goal reached!</span>`;
    weeklyBarColor = 'var(--act-3)';
  } else if (viewedWeek.loggedDays === 0) {
    paceBadgeHtml = '<span class="pill pill-act-calm">No steps logged yet</span>';
  } else if (viewedWeek.isCurrentWeek) {
    if (viewedWeek.paceDelta >= 500) {
      paceBadgeHtml = `<span class="pill pill-act-ok">+${Act.formatSteps(viewedWeek.paceDelta)} ahead of pace</span>`;
      weeklyBarColor = 'var(--act-3)';
    } else if (viewedWeek.paceDelta <= -500) {
      const isCritical = paceRatio < 0.6;
      paceBadgeHtml = `<span class="pill ${isCritical ? 'pill-act-low' : 'pill-act-warn'}">${Act.formatSteps(Math.abs(viewedWeek.paceDelta))} behind pace</span>`;
      weeklyBarColor = isCritical ? 'var(--act-1)' : 'var(--act-2)';
    } else {
      paceBadgeHtml = '<span class="pill pill-act-ok">Right on pace</span>';
      weeklyBarColor = 'var(--act-3)';
    }
  } else {
    const pastCls = viewedWeek.progress >= 0.6 ? 'pill-act-warn' : 'pill-act-low';
    paceBadgeHtml = `<span class="pill ${pastCls}">${Math.round(viewedWeek.progress * 100)}% of weekly goal</span>`;
    weeklyBarColor =
      viewedWeek.progress >= 0.6 ? 'var(--act-2)' : viewedWeek.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
  }

  const prevMonday = S.addDays(viewedMonday, -7);
  const nextMonday = S.addDays(viewedMonday, 7);
  const weekRangeLabel = `${shortDate(viewedWeek.weekStart)} – ${shortDate(viewedWeek.weekEnd)}`;

  const actWeekTitleText = viewedWeek.isCurrentWeek ? 'This week' : `Week of ${shortDate(viewedWeek.weekStart)}`;
  const actWeekSummary = `<b>${Act.formatSteps(viewedWeek.totalSteps)}</b> / ${Act.formatSteps(obj.weeklySteps)} steps · ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active`;
  const actStreakSummary = `<b>${wStreak.current}</b> ${wStreak.current === 1 ? 'week' : 'weeks'} · best ${wStreak.best}`;

  main.innerHTML = `
  ${connectionBannerHtml()}

  <section class="hero ${isPastDay ? 'hero-past' : 'hero-activity'} act-hero">
    ${
      isPastDay
        ? `
    <div class="hero-past-bar">
      <span class="hero-past-badge">${ico('history')} ${daySteps != null ? 'Previously logged day' : 'Past day'}</span>
      <div class="hero-day-nav">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
        <input type="date" id="act-date-pick" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="Choose overview date">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
      </div>
    </div>`
        : ''
    }
    <div class="act-hero-body">
      <div class="act-hero-left">
        <div class="act-hero-head">
          <h1>${isPastDay ? esc(pastHeading) : `${greet}${name ? `, ${esc(name)}` : ''}`}</h1>
          <p class="muted act-hero-date">${longDate(viewDate)}</p>
        </div>
        <button type="button" id="act-today-edit" class="act-hero-count-btn" title="${isPastDay ? 'Tap to log or update steps for this day' : "Tap to log or update today's steps"}">
          <span class="act-hero-count">${daySteps == null ? '—' : Act.formatSteps(daySteps)}</span>
          <span class="act-hero-target">/ ${Act.formatSteps(obj.dailyGoal)} steps</span>
        </button>
        <div class="act-hero-pills">
          ${dayStatus ? `<span class="act-hero-pill ${dayStatus === 'stretch' ? 'is-stretch' : dayStatus === 'goal' ? 'is-goal' : ''}">${dayStatus === 'stretch' ? ico('trophy') : dayStatus === 'goal' ? ico('checkCircle') : ico('footprints')} ${Act.STEP_STATUS_LABELS[dayStatus]}</span>` : ''}
          ${obj.showDistance && daySteps != null ? `<span class="act-hero-pill">~${Act.formatDistance(daySteps, obj)}</span>` : ''}
          ${obj.stretchGoal ? `<span class="act-hero-pill">Peak ${Act.formatSteps(obj.stretchGoal)}</span>` : ''}
        </div>
        <div class="act-hero-progress" aria-hidden="true">
          <div class="act-hero-progress-fill${dayStatus === 'stretch' ? ' is-stretch' : ''}" style="width:${dayBarPct.toFixed(1)}%"></div>
          ${goalMarkerPct != null ? `<span class="act-hero-progress-marker" style="left:${goalMarkerPct.toFixed(1)}%" title="Daily goal: ${Act.formatSteps(obj.dailyGoal)}"></span>` : ''}
        </div>
        <p class="act-hero-msg">${esc(isPastDay ? pastMessage : Act.activityOverviewMessage(daySteps, thisWeek, obj, records.totalLoggedDays > 0))}</p>
        ${
          isPastDay
            ? `
        <div class="hero-actions act-hero-actions">
          <a class="btn hero-ghost" href="#/move/overview">${ico('arrowLeft')} Back to today</a>
        </div>`
            : ''
        }
      </div>
      <div class="act-hero-right">
        <button type="button" id="act-today-ring" class="act-hero-ring-btn" title="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}" aria-label="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}">
          ${ring(ringProgress, { size: 112, stroke: 9, color: ringColor, label: daySteps == null ? 'Log' : `${dayGoalPct}%`, sub: daySteps == null ? (isPastDay ? 'day' : 'today') : 'of goal' })}
        </button>
        <button type="button" id="act-today-btn" class="btn primary">${ico('footprints')} ${daySteps != null ? (isPastDay ? 'Edit this day' : 'Update steps') : isPastDay ? 'Log this day' : 'Log steps'}</button>
      </div>
    </div>
  </section>

  ${collapsibleCard({
    id: 'move.overview.week',
    cardClass: 'act-week-card',
    titleHtml: `${ico('activity')} ${esc(actWeekTitleText)} <small class="muted collapsible-title-sub">${weekRangeLabel}</small>`,
    label: actWeekTitleText,
    summaryHtml: actWeekSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-week-prev" title="Previous week" aria-label="Previous week">←</button>
        ${!viewedWeek.isCurrentWeek ? '<button type="button" class="btn btn-sm" id="act-week-now">This week</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-week-next" title="Next week" aria-label="Next week" ${nextMonday > currentMonday ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-pace-box">
        <div class="act-pace-top">
          <div class="act-pace-total" data-testid="move-week-total">
            <strong>${Act.formatSteps(viewedWeek.totalSteps)}</strong>
            <span class="muted">/ ${Act.formatSteps(obj.weeklySteps)} steps</span>
            ${obj.showDistance && viewedWeek.totalSteps > 0 ? `<span class="small muted">· ~${Act.formatDistance(viewedWeek.totalSteps, obj)}</span>` : ''}
          </div>
          <div class="act-pace-pills">
            ${paceBadgeHtml}
            <span class="pill ${viewedWeek.activeDaysGoalMet ? 'pill-act-ok' : 'pill-act-calm'}">${ico('checkCircle')} ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active ${obj.activeDaysPerWeek === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
        ${progressBar(viewedWeek.progress, weeklyBarColor)}
      </div>

      <div class="act-week-strip">
        ${
          peakLineBottomPct != null
            ? `
        <div class="act-week-goal-line act-week-peak-line" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(peakLineBottomPct / 100).toFixed(4)})">
          <span>Peak ${Act.formatCompactSteps(obj.stretchGoal)}</span>
        </div>`
            : ''
        }
        <div class="act-week-goal-line${goalLabelBelow ? ' is-below' : ''}" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(goalLineBottomPct / 100).toFixed(4)})">
          <span>Goal ${Act.formatCompactSteps(obj.dailyGoal)}</span>
        </div>
        ${viewedWeek.days
          .map((d) => {
            const hPct = d.logged ? Math.max(6, Math.min(100, (d.steps / maxWeekVal) * 100)) : 0;
            const barCls = d.level != null ? `act-level-${d.level}` : '';
            const colCls = [
              'act-day-col',
              d.logged ? 'has-data' : '',
              d.isToday ? 'is-today' : '',
              selectedDay === d.key ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tip = d.isFuture
              ? `${shortDate(d.key)} (upcoming)`
              : d.key === viewDate
                ? `${shortDate(d.key)}: ${d.logged ? `${Act.formatSteps(d.steps)} steps` : 'not logged'} (selected)`
                : d.logged
                  ? `${shortDate(d.key)}: ${Act.formatSteps(d.steps)} steps — view day`
                  : `${shortDate(d.key)}: not logged — view day`;
            return `<button type="button" class="${colCls}" data-view-day="${d.key}" title="${esc(tip)}" ${d.isFuture ? 'disabled' : ''}>
            <span class="act-day-val">${d.logged ? Act.formatCompactSteps(d.steps) : '—'}</span>
            <span class="act-day-track">
              <span class="act-day-bar ${barCls}" style="height:${hPct.toFixed(1)}%"></span>
            </span>
            <span class="act-day-lbl">
              <strong>${DOW_SHORT[d.dowIndex]}</strong>
              <small>${S.fromKey(d.key).getDate()}</small>
            </span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-week-foot">
        <span class="small muted">Tap any day bar to view that day on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  ${collapsibleCard({
    id: 'move.overview.streak',
    cardClass: 'act-streak-card',
    titleHtml: `${ico('flame')} Weekly consistency`,
    label: 'Weekly consistency',
    summaryHtml: actStreakSummary,
    bodyHtml: `
      <div class="act-streak-row">
        <div class="act-streak-hero">
          <span class="act-streak-badge">${ico('flame')}</span>
          <div>
            <div class="act-streak-num">${wStreak.current} ${wStreak.current === 1 ? 'week' : 'weeks'}</div>
            <div class="small muted">Best: <b>${wStreak.best}</b> ${wStreak.best === 1 ? 'week' : 'weeks'} · ${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'} total</div>
          </div>
        </div>
        <p class="small muted act-streak-note">Hit either your <b>${Act.formatSteps(obj.weeklySteps)}</b> weekly steps target or <b>${obj.activeDaysPerWeek}</b> active days/week — planned rest days never break your streak.</p>
      </div>`,
  })}

  ${
    ins.length
      ? collapsibleCard({
          id: 'move.overview.insights',
          titleHtml: `${ico('bulb')} Move insights`,
          label: 'Move insights',
          summaryHtml: `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}`,
          bodyHtml: `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>`,
        })
      : ''
  }`;

  wireCollapsibles(main);

  const actDatePick = document.getElementById('act-date-pick');
  if (actDatePick) {
    actDatePick.onchange = (ev) => {
      if (ev.target.value) location.hash = activityOverviewHash(ev.target.value);
    };
  }

  const openEditor = (k) =>
    openStepsModal({
      key: k,
      onSaved: () => renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true }),
    });

  document.getElementById('act-today-edit').onclick = () => openEditor(viewDate);
  document.getElementById('act-today-ring').onclick = () => openEditor(viewDate);
  document.getElementById('act-today-btn').onclick = () => openEditor(viewDate);

  document.getElementById('act-week-prev').onclick = () => {
    state.activityWeekStart = prevMonday;
    renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
  };
  document.getElementById('act-week-next').onclick = () => {
    if (nextMonday <= currentMonday) {
      state.activityWeekStart = nextMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    }
  };
  const nowWeekBtn = document.getElementById('act-week-now');
  if (nowWeekBtn) {
    nowWeekBtn.onclick = () => {
      state.activityWeekStart = currentMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    };
  }

  main.querySelectorAll('[data-view-day]').forEach((btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.viewDay);
    };
  });

  if (openEditorFor) {
    openEditor(openEditorFor);
  }
}

function activityTrendDateBounds(range) {
  const today = todayKey();
  const all = activityLoggedKeys();
  if (range === 'logged' && all.length) {
    return { start: all[0], end: all.at(-1) };
  }
  if (range === 'all' && all.length) {
    return { start: all[0] < today ? all[0] : today, end: today };
  }
  const weeks = range === '52w' ? 52 : range === '26w' ? 26 : range === '4w' ? 4 : range === '1w' ? 1 : 12;
  const start = S.addDays(S.weekStart(today), -(weeks - 1) * 7);
  return { start, end: today };
}

function renderActivityTrends() {
  const today = todayKey();
  const todayDate = S.fromKey(today);
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const allKeys = activityLoggedKeys();

  if (state.activityCalYear == null || state.activityCalMonth == null) {
    const curMonthPrefix = today.slice(0, 7);
    const hasCurrentMonth = allKeys.some((k) => k.startsWith(curMonthPrefix));
    const anchor = hasCurrentMonth || !allKeys.length ? todayDate : S.fromKey(allKeys.at(-1));
    state.activityCalYear = anchor.getFullYear();
    state.activityCalMonth = anchor.getMonth();
  }

  const cal = Act.monthCalendarData(e, state.activityCalYear, state.activityCalMonth, state.settings, today);
  const monthName = new Date(cal.year, cal.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isCurrentMonth = cal.year === todayDate.getFullYear() && cal.month === todayDate.getMonth();

  const bounds = activityTrendDateBounds(state.activityTrendsRange);
  const dailyKeys = S.dateRange(bounds.start, bounds.end);
  const weeklySeries = Act.activityWeeklySeries(e, state.settings, bounds.start, bounds.end, today);
  const weekKeys = weeklySeries.map((w) => w.weekStart);
  const weekTotals = weeklySeries.map((w) => (w.loggedDays > 0 ? w.totalSteps : null));
  const dailySteps = dailyKeys.map((k) => Act.daySteps(e, k));
  const rangeLabel = ACTIVITY_TREND_RANGES.find(([v]) => v === state.activityTrendsRange)?.[1] || 'Selected period';
  const isAllTimeRange = state.activityTrendsRange === 'all';
  const records = Act.activityRecords(e, state.settings, today, bounds);
  const wStreak = Act.weeklyStreak(e, state.settings, today, bounds);
  const periodAvg = records.totalLoggedDays > 0 ? Math.round(records.totalSteps / records.totalLoggedDays) : null;

  const charts = {
    weekly: {
      title: `${ico('activity')} Weekly volume`,
      label: 'Weekly volume',
      kind: 'time',
      legend: [
        ...(obj.stretchGoal ? [{ name: 'Peak week', color: 'var(--act-stretch)' }] : []),
        { name: 'Weekly goal met', color: 'var(--act-3)' },
        { name: 'Active days met', color: 'var(--act-4)' },
        { name: 'Moderate', color: 'var(--act-2)' },
        { name: 'Light / sedentary', color: 'var(--act-1)' },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: weekKeys,
          yMin: 0,
          yFormat: (v) => Act.formatCompactSteps(v),
          xTooltipFormat: (k) => `Week of ${shortDate(k)}`,
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal * 7,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal * 7)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            {
              y: obj.weeklySteps,
              label: `weekly goal ${Act.formatCompactSteps(obj.weeklySteps)}`,
              color: 'var(--act-3)',
            },
          ],
          series: [
            {
              name: 'Weekly steps',
              type: 'bar',
              values: weekTotals,
              color: 'var(--act-3)',
              colorAt: (_v, i) => {
                const w = weeklySeries[i];
                if (!w) return 'var(--act-1)';
                if (obj.stretchGoal && w.totalSteps >= obj.stretchGoal * 7) return 'var(--act-stretch)';
                if (w.weeklyGoalMet) return 'var(--act-3)';
                if (w.activeDaysGoalMet) return 'var(--act-4)';
                if (w.progress >= 0.6) return 'var(--act-2)';
                return w.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
              },
            },
          ],
        }),
    },
    daily: {
      title: `${ico('footprints')} Daily steps`,
      label: 'Daily steps',
      kind: 'time',
      legend: [
        { name: 'Steps', color: 'var(--act-3)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: dailyKeys,
          yMin: 0,
          yFormat: (v) => Act.formatSteps(v),
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            { y: obj.dailyGoal, label: `goal ${Act.formatCompactSteps(obj.dailyGoal)}`, color: 'var(--act-3)' },
          ],
          series: [
            {
              name: 'Steps',
              type: 'bar',
              values: dailySteps,
              color: 'var(--act-3)',
              colorAt: (v) => activityLevelColor(Act.stepIntensityLevel(v, obj)),
            },
            {
              name: '7-day avg',
              values: movingAverage(dailySteps),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
  };

  const loggedTrendWeeks = weeklySeries.filter((w) => w.loggedDays > 0).length;
  const calSummary = cal.loggedDays
    ? `<b>${Act.formatSteps(cal.totalSteps)}</b> steps · ${cal.activeDays} active ${cal.activeDays === 1 ? 'day' : 'days'}`
    : 'No logs yet';
  const recordsSummary =
    [
      records.bestDay ? `Best day <b>${Act.formatSteps(records.bestDay.steps)}</b>` : null,
      records.totalSteps ? `Total <b>${Act.formatCompactSteps(records.totalSteps)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || esc(rangeLabel);
  const trendChartSummaries = {
    weekly: `${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}`,
    daily: periodAvg != null ? `avg <b>${Act.formatSteps(periodAvg)}</b>/day` : 'No data',
  };

  const chartCard = (id) =>
    collapsibleCard({
      id: `move.trends.${id}`,
      titleHtml: charts[id].title,
      label: charts[id].label,
      summaryHtml: trendChartSummaries[id] || '',
      headClass: 'chart-card-head',
      headExtraHtml: `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${esc(charts[id].label)}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: `<div id="c-act-${id}"></div>`,
    });

  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('calendar')} Calendar &amp; Trends</h1>
  </div>

  ${collapsibleCard({
    id: 'move.trends.calendar',
    cardClass: 'act-cal-card',
    titleHtml: `${ico('calendar')} ${esc(monthName)}`,
    label: monthName,
    summaryHtml: calSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-cal-prev" title="Previous month" aria-label="Previous month">←</button>
        ${!isCurrentMonth ? '<button type="button" class="btn btn-sm" id="act-cal-today">This month</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-cal-next" title="Next month" aria-label="Next month" ${isCurrentMonth ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-cal-summary">
        <div class="act-cal-stat">
          <span>Month total</span>
          <b>${cal.loggedDays ? Act.formatSteps(cal.totalSteps) : '—'}</b>
          <small>${obj.showDistance && cal.totalSteps > 0 ? `~${Act.formatDistance(cal.totalSteps, obj)}` : `${cal.loggedDays} ${cal.loggedDays === 1 ? 'day' : 'days'} logged`}</small>
        </div>
        <div class="act-cal-stat">
          <span>Active days</span>
          <b style="color:var(--act-3)">${cal.activeDays}</b>
          <small>≥ ${Act.formatSteps(obj.dailyGoal)} steps</small>
        </div>
        <div class="act-cal-stat">
          <span>Daily average</span>
          <b>${cal.avgSteps != null ? Act.formatSteps(cal.avgSteps) : '—'}</b>
          <small>${cal.stretchDays > 0 ? `${cal.stretchDays} peak ${cal.stretchDays === 1 ? 'day' : 'days'}` : 'logged days'}</small>
        </div>
        <div class="act-cal-stat">
          <span>Best day</span>
          <b>${cal.bestDay ? Act.formatSteps(cal.bestDay.steps) : '—'}</b>
          <small>${cal.bestDay ? shortDate(cal.bestDay.key) : 'no logs yet'}</small>
        </div>
      </div>

      <div class="act-cal-dow">${DOW_SHORT.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="act-cal-grid">
        ${cal.cells
          .map((c) => {
            if (c.blank) return '<div class="act-cal-cell is-blank" aria-hidden="true"></div>';
            const cls = ['act-cal-cell', c.logged ? 'has-data' : '', c.isToday ? 'is-today' : '']
              .filter(Boolean)
              .join(' ');
            const tip = c.isFuture
              ? `${shortDate(c.key)} (upcoming)`
              : c.logged
                ? `${shortDate(c.key)}: ${Act.formatSteps(c.steps)} steps — view day`
                : `${shortDate(c.key)}: not logged — view day`;
            return `<button type="button" class="${cls}" data-cal-day="${c.key}" title="${esc(tip)}" ${c.isFuture ? 'disabled' : ''}>
            ${miniStepRing(c.goalProgress, c.level, c.day)}
            <span class="act-cal-steps">${c.logged ? Act.formatCompactSteps(c.steps) : '—'}</span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-cal-foot">
        <span class="small muted">Tap any day to view it on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  <div class="page-head" style="margin-top:20px">
    <h2>${ico('chart')} Volume &amp; trends</h2>
    <div class="seg ranges">${ACTIVITY_TREND_RANGES.map(([v, l]) => `<button type="button" class="${state.activityTrendsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
  </div>
  <p class="muted small">${shortDate(bounds.start)} → ${shortDate(bounds.end)} · ${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}</p>

  ${chartCard('weekly')}
  ${chartCard('daily')}

  ${collapsibleCard({
    id: 'move.trends.records',
    cardClass: 'act-records-card',
    titleHtml: `${ico('trophy')} Milestones &amp; records`,
    label: 'Milestones & records',
    summaryHtml: recordsSummary,
    headExtraHtml: `<span class="small muted">${esc(rangeLabel)}</span>`,
    bodyHtml: `
      <div class="act-records-list">
        ${records.bestDay ? `<a href="${activityOverviewHash(records.bestDay.key)}" class="act-record-row" title="View ${shortDate(records.bestDay.key)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('trophy')}</span>
            <span><strong>Best day</strong><br><small class="muted">${records.bestDay ? shortDate(records.bestDay.key) : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestDay ? Act.formatSteps(records.bestDay.steps) : '—'}</b>
            ${obj.showDistance && records.bestDay ? `<small class="muted">~${Act.formatDistance(records.bestDay.steps, obj)}</small>` : ''}
          </span>
        ${records.bestDay ? '</a>' : '</div>'}

        ${records.bestWeek ? `<a href="${activityOverviewHash(records.bestWeek.weekStart)}" class="act-record-row" title="View week of ${shortDate(records.bestWeek.weekStart)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Best week</strong><br><small class="muted">${records.bestWeek ? `Week of ${shortDate(records.bestWeek.weekStart)}` : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestWeek ? Act.formatSteps(records.bestWeek.totalSteps) : '—'}</b>
            ${records.bestWeek ? `<small class="muted">${records.bestWeek.activeDays} active ${records.bestWeek.activeDays === 1 ? 'day' : 'days'}</small>` : ''}
          </span>
        ${records.bestWeek ? '</a>' : '</div>'}

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('flame')}</span>
            <span><strong>Best streak</strong><br><small class="muted">${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${wStreak.best} ${wStreak.best === 1 ? 'wk' : 'wks'}</b>
            <small class="muted">${bounds.end >= today ? `${wStreak.current} current` : 'in period'}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('footprints')}</span>
            <span><strong>${isAllTimeRange ? 'All-time steps' : 'Total steps'}</strong><br><small class="muted">${records.totalLoggedDays} ${records.totalLoggedDays === 1 ? 'day' : 'days'} logged</small></span>
          </span>
          <span class="act-record-right">
            <b>${Act.formatCompactSteps(records.totalSteps)}</b>
            <small class="muted">${Act.formatSteps(records.totalSteps)}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('checkCircle')}</span>
            <span><strong>Active days</strong><br><small class="muted">≥ ${Act.formatSteps(obj.dailyGoal)} steps</small></span>
          </span>
          <span class="act-record-right">
            <b${records.totalActiveDays > 0 ? ' style="color:var(--act-3)"' : ''}>${records.totalActiveDays}</b>
            <small class="muted">${records.totalLoggedDays ? `${Math.round((records.totalActiveDays / records.totalLoggedDays) * 100)}% of logged` : 'no logs in period'}</small>
          </span>
        </div>

        ${
          obj.showDistance
            ? `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Est. distance</strong><br><small class="muted">${isAllTimeRange ? 'all-time walked' : 'walked in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.totalSteps ? Act.formatDistance(records.totalSteps, obj) : '—'}</b>
            ${periodAvg != null ? `<small class="muted">~${Act.formatSteps(periodAvg)}/day</small>` : ''}
          </span>
        </div>`
            : `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('chart')}</span>
            <span><strong>Daily average</strong><br><small class="muted">${isAllTimeRange ? 'all logged days' : 'logged days in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${periodAvg != null ? Act.formatSteps(periodAvg) : '—'}</b>
            <small class="muted">steps / day</small>
          </span>
        </div>`
        }
      </div>`,
  })}`;

  const trendsExpandHandlers = {};
  for (const [id, chart] of Object.entries(charts)) {
    const cardKey = `move.trends.${id}`;
    const draw = () => chart.render(document.getElementById(`c-act-${id}`), 220, { expanded: false });
    trendsExpandHandlers[cardKey] = draw;
    if (isCardOpen(cardKey)) {
      draw();
    }
  }
  wireCollapsibles(main, trendsExpandHandlers);

  document.getElementById('act-cal-prev').onclick = () => {
    const prev = new Date(cal.year, cal.month - 1, 1);
    state.activityCalYear = prev.getFullYear();
    state.activityCalMonth = prev.getMonth();
    renderActivityTrends();
  };
  document.getElementById('act-cal-next').onclick = () => {
    if (isCurrentMonth) return;
    const next = new Date(cal.year, cal.month + 1, 1);
    state.activityCalYear = next.getFullYear();
    state.activityCalMonth = next.getMonth();
    renderActivityTrends();
  };
  const calTodayBtn = document.getElementById('act-cal-today');
  if (calTodayBtn) {
    calTodayBtn.onclick = () => {
      state.activityCalYear = todayDate.getFullYear();
      state.activityCalMonth = todayDate.getMonth();
      renderActivityTrends();
    };
  }

  main.querySelectorAll('[data-cal-day]').forEach((btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.calDay);
    };
  });

  main.querySelectorAll('.ranges button').forEach((b) => {
    b.onclick = () => {
      state.activityTrendsRange = b.dataset.r;
      renderActivityTrends();
    };
  });

  const expandModalOpts = {
    keys: dailyKeys,
    ranges: ACTIVITY_TREND_RANGES,
    activeRange: state.activityTrendsRange,
    onRangeSelect: (r) => {
      state.activityTrendsRange = r;
      renderActivityTrends();
    },
  };

  main.querySelectorAll('[data-expand]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.expand;
      if (!charts[id]) return;
      state.expandedChart = id;
      openChartModal(charts[id], expandModalOpts);
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], expandModalOpts);
  }
}

function renderActivityGoals() {
  const obj = Act.activityObjectives(state.settings);
  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('target')} Move goals</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Set positive daily and weekly movement targets — rest days are part of a healthy rhythm, never penalized.</p>

  <form id="act-goals" autocomplete="off">
    <section class="card">
      <h3>${ico('footprints')} Daily movement</h3>
      <div class="act-goals-grid">
        <label>Daily step goal
          <input type="number" name="dailyGoal" min="500" step="500" value="${esc(obj.dailyGoal)}" required>
          <small class="muted">Your everyday baseline for an active day.</small>
        </label>
        <label>Peak step goal <span class="muted small">(optional)</span>
          <input type="number" name="stretchGoal" min="0" step="500" value="${obj.stretchGoal ? esc(obj.stretchGoal) : ''}" placeholder="Leave blank to turn off">
          <small class="muted">Celebrated with a peak badge when exceeded.</small>
        </label>
      </div>
    </section>

    <section class="card">
      <h3>${ico('activity')} Weekly rhythm</h3>
      <div class="act-goals-grid">
        <div>
          <label>Weekly step goal
            <input type="number" name="weeklySteps" id="act-weekly-steps" min="1000" step="1000" value="${esc(obj.weeklySteps)}" required>
          </label>
          <div class="act-inline-hint">
            <small class="muted">Lets you balance busy days and rest days.</small>
            <button type="button" class="btn btn-sm" id="act-sync-7x">Set to 7 × daily</button>
          </div>
        </div>
        <div class="field">
          <span>Active days per week</span>
          <div class="seg act-days-picker">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => radio('activeDaysPerWeek', String(n), String(n), obj.activeDaysPerWeek === n)).join('')}
          </div>
          <small class="muted">Hitting either your weekly total or this many active days keeps your weekly streak alive.</small>
        </div>
      </div>
    </section>

    <section class="card">
      <h3>${ico('settings')} Distance estimate</h3>
      <label class="rem-toggle" style="margin-bottom:14px">
        <input type="checkbox" role="switch" class="rem-switch-input" name="showDistance" id="act-show-dist" ${obj.showDistance ? 'checked' : ''}>
        <span class="rem-switch" aria-hidden="true"></span>
        <strong>Show approximate walking distance</strong>
      </label>
      <div id="act-dist-options" class="act-goals-grid" ${obj.showDistance ? '' : 'hidden'}>
        <label>Unit
          <select name="distanceUnit">
            <option value="km" ${obj.distanceUnit === 'km' ? 'selected' : ''}>Kilometers (km)</option>
            <option value="mi" ${obj.distanceUnit === 'mi' ? 'selected' : ''}>Miles (mi)</option>
          </select>
        </label>
        <label>Average stride length (cm)
          <input type="number" name="strideCm" min="30" max="150" step="1" value="${esc(obj.strideCm)}">
          <small class="muted">Typical adult stride is ~72–78 cm.</small>
        </label>
      </div>
    </section>

    <section class="card act-roadmap-card">
      <h3>${ico('sparkles')} Built to grow with Move</h3>
      <p class="small muted" style="margin:0">Future additions planned for this category:</p>
      <ul class="act-roadmap-list">
        <li><b>Workouts &amp; active sessions:</b> quick "+ Log workout" flow and weekly workout targets alongside steps.</li>
        <li><b>Android Health Connect sync:</b> automatic daily step import managed via <a href="#/settings/android/permissions">Android permissions</a>.</li>
      </ul>
    </section>

    <div class="actions sticky">
      <button type="button" class="btn" id="reset">Reset to defaults</button>
      <button type="submit" class="btn primary big">${ico('save')} Save goals</button>
    </div>
  </form>`;

  const form = document.getElementById('act-goals');
  const distToggle = document.getElementById('act-show-dist');
  const distOptions = document.getElementById('act-dist-options');
  distToggle.onchange = () => {
    distOptions.hidden = !distToggle.checked;
  };

  document.getElementById('act-sync-7x').onclick = () => {
    const daily = Number(form.elements.dailyGoal.value) || 7000;
    document.getElementById('act-weekly-steps').value = String(Math.round(daily * 7));
  };

  document.getElementById('reset').onclick = async () => {
    if (!confirm('Reset Move goals to their default values?')) return;
    const resetPatch = Object.fromEntries(Object.keys(S.DEFAULT_ACTIVITY_OBJECTIVES).map((k) => [k, null]));
    await saveSettings({ objectives: resetPatch });
    toast('Move goals reset');
    renderActivityGoals();
  };

  const doSave = async () => {
    const f = new FormData(form);
    const dailyGoal = Math.max(500, Math.round(Number(f.get('dailyGoal')) || 7000));
    const rawStretch = String(f.get('stretchGoal') || '').trim();
    const parsedStretch = rawStretch === '' ? 0 : Math.round(Number(rawStretch) || 0);
    const stretchVal = parsedStretch > dailyGoal ? parsedStretch : 0;
    const weeklySteps = Math.max(1000, Math.round(Number(f.get('weeklySteps')) || dailyGoal * 7));
    const activeDaysPerWeek = Math.max(1, Math.min(7, Math.round(Number(f.get('activeDaysPerWeek')) || 5)));
    const showDistance = distToggle.checked;
    const distanceUnit = f.get('distanceUnit') === 'mi' ? 'mi' : 'km';
    const strideCm = Math.max(30, Math.min(150, Math.round(Number(f.get('strideCm')) || 76)));

    try {
      await saveSettings({
        objectives: {
          steps: {
            goal: dailyGoal,
            ideal: stretchVal,
            weeklySteps,
            activeDaysPerWeek,
            showDistance,
            distanceUnit,
            strideCm,
          },
        },
      });
      toast('Move goals saved');
      renderActivityGoals();
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}

// ---------------- startup ----------------

bindView();

loadPrefs();

registerRoutes({
  home: renderHome,
  dashboard: renderDashboard,
  log: renderLog,
  assist: renderAssist,
  stats: renderStats,
  history: renderHistory,
  goals: renderGoals,
  move: renderActivity,
  activity: renderActivity,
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
