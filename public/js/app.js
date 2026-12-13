import * as Act from '../shared/activity.js';
import * as A from '../shared/assisted.js';
import * as I from '../shared/insights.js';
import * as P from '../shared/permissions.js';
import * as R from '../shared/reminders.js';
import * as S from '../shared/stats.js';
import { hideTooltip } from './charts.js';
import { normalizeServerUrl } from './config.js';
import * as AndroidPermissions from './permissions.js';
import * as Reminders from './reminders.js';
import {
  activityLoggedKeys,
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
import { loadPrefs, saveHomeView } from './core/prefs.js';
import { ROUTES, currentRoute, registerRoutes, route, setupResizeRerender } from './core/router.js';
import { state } from './core/state.js';
import { bindAndroidPermissionActions, renderAndroidPermissionRowsHtml } from './ui/android-permissions.js';
import { ico } from './ui/icons.js';
import { setupKeyBindings } from './ui/keys.js';
import { closeTopOverlay } from './ui/overlays.js';
import { setupSidebar } from './ui/sidebar.js';
import { closeStampModal, openSleepScreenModal, showStampConfirm } from './ui/stamp-modal.js';
import { connectionBannerHtml, setupSyncPill, updateSyncPill } from './ui/sync-status.js';
import { setupThemeToggle } from './ui/theme.js';
import { toast } from './ui/toast.js';
import { renderActivityGoals } from './categories/move/goals.js';
import { ACTIVITY_HEATMAP_LEGEND, renderActivityHeatmap } from './categories/move/heatmap.js';
import { renderActivityOverview } from './categories/move/overview.js';
import { renderActivity } from './categories/move/routes.js';
import { renderDashboard } from './categories/sleep/dashboard.js';
import { SLEEP_HEATMAP_LEGEND, renderSleepHeatmap } from './categories/sleep/heatmap.js';
import { scoreTrendTitle } from './categories/sleep/metrics.js';
import { renderGoals } from './categories/sleep/objectives.js';
import {
  renderAndroidRemindersCard,
  renderSleepReminders,
  sleepRemindersStatusBadge,
} from './categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from './categories/sleep/settings.js';

// ---------------- landing page (categories) ----------------

const TREND_META = {
  up: { icon: 'trendUp', label: 'Trending up' },
  down: { icon: 'trendDown', label: 'Trending down' },
  flat: { icon: 'trendFlat', label: 'Stable' },
};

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

// ---------------- startup ----------------

bindView();

loadPrefs();

registerRoutes({
  home: renderHome,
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
