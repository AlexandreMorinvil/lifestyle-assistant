// @ts-check
// The Move settings hub (#/settings/move): links to objectives and automatic counting.
import * as Act from '../../../shared/activity.js';
import * as Pedometer from '../../pedometer-bridge.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { moveCountingStatusBadge } from './counting-settings.js';
import { refreshPedometerState } from './pedometer-state.js';

/** Updates only the Automatic counting status badge on the Move settings hub in place. */
export function patchMoveSettingsHubBadge() {
  const slot = document.getElementById('move-counting-hub-badge');
  if (!slot) return false;
  setHtml(slot, moveCountingStatusBadge());
  return true;
}

export function renderMoveSettingsHub() {
  const obj = Act.activityObjectives(state.settings);
  const objSummary = `${Act.formatCompactSteps(obj.dailyGoal)}/day · ${Act.formatCompactSteps(obj.weeklySteps)}/wk`;
  const countingBadge = moveCountingStatusBadge();

  setHtml(
    main,
    html`
  <div class="page-head">
    <h1>${ico('settings')} Walk settings</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Choose what you want to configure for Walk.</p>

  <div class="settings-choice-grid">
    <a href="#/settings/move/objectives" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-activity">${ico('target')}</span>
        <span class="rem-badge rem-badge-muted">${objSummary}</span>
      </div>
      <div class="settings-choice-body">
        <h2>Objectives</h2>
        <p class="muted">Set your daily and peak step goals, weekly targets, active days per week, and walking distance estimates.</p>
      </div>
      <span class="settings-choice-foot">Edit objectives ${ico('chevronRight')}</span>
    </a>

    <a href="#/settings/move/counting" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-activity">${ico('smartphone')}</span>
        <span id="move-counting-hub-badge">${countingBadge}</span>
      </div>
      <div class="settings-choice-body">
        <h2>Automatic counting</h2>
        <p class="muted">Enable or pause passive step counting on your Android phone, manage phone transfers, sensor options, and device permissions.</p>
      </div>
      <span class="settings-choice-foot">Manage counting ${ico('chevronRight')}</span>
    </a>
  </div>`,
  );

  if (Pedometer.isPedometerSupported()) {
    refreshPedometerState()
      .then(() => patchMoveSettingsHubBadge())
      .catch(() => {});
  }
}
