// @ts-check
// The Sleep settings hub (#/settings/sleep): links to objectives and reminders.
import * as S from '../../../shared/stats.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { sleepRemindersStatusBadge } from './reminders-settings.js';

export function renderSleepSettingsHub() {
  const o = state.settings.objectives;
  const objSummary = `${S.formatHours(o.sleepHours?.goal)} · Bed ${o.bedtime?.goal || '—'} · Wake ${o.wake?.goal || '—'}`;
  const remBadge = sleepRemindersStatusBadge();

  setHtml(
    main,
    html`
  <div class="page-head">
    <h1>${ico('settings')} Sleep settings</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Choose what you want to configure for Sleep.</p>

  <div class="settings-choice-grid">
    <a href="#/settings/sleep/objectives" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-objectives">${ico('target')}</span>
        <span class="rem-badge rem-badge-muted">${objSummary}</span>
      </div>
      <div class="settings-choice-body">
        <h2>Objectives</h2>
        <p class="muted">Set your ideal, goal, and critical thresholds for sleep duration, bedtime, wake-up, out of bed, screen time, and sleep debt.</p>
      </div>
      <span class="settings-choice-foot">Edit objectives ${ico('chevronRight')}</span>
    </a>

    <a href="#/settings/sleep/reminders" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-sleep">${ico('bell')}</span>
        ${remBadge}
      </div>
      <div class="settings-choice-body">
        <h2>Sleep reminders</h2>
        <p class="muted">Configure the Android screen wind-down notification, full-screen bedtime alert, overnight sleep guard, and device permissions.</p>
      </div>
      <span class="settings-choice-foot">Manage reminders ${ico('chevronRight')}</span>
    </a>
  </div>`,
  );
}
