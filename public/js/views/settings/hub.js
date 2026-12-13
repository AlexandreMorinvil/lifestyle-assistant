// @ts-check
// The settings hub (#/settings): one card per settings page, with its current status.
import * as Act from '../../../shared/activity.js';
import { store } from '../../core/data.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { androidPermissionsSummaryBadge, backendStatusBadge, refreshAndroidBadgeSlot } from '../../ui/status-badges.js';
import { sleepRemindersStatusBadge } from '../../categories/sleep/reminders-settings.js';

export function renderSettingsHub() {
  const sleepBadge = sleepRemindersStatusBadge();
  const actObj = Act.activityObjectives(state.settings);
  const activityBadge = html`<span class="rem-badge rem-badge-muted">${Act.formatCompactSteps(actObj.dailyGoal)}/day · ${Act.formatCompactSteps(actObj.weeklySteps)}/wk</span>`;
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

  setHtml(
    main,
    html`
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
            <span class="rem-badge ${bBadge.cls}">${bBadge.label}</span>
          </div>
          <p class="muted small">Server URL, API Bearer token, and multi-device synchronization · <span>${serverLabel}</span></p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`,
  );

  refreshAndroidBadgeSlot('settings-android-badge');
}
