// @ts-check
// Sleep reminders (#/settings/sleep/reminders): the Android reminder settings, or a summary in the browser.
import * as P from '../../../shared/permissions.js';
import * as R from '../../../shared/reminders.js';
import * as S from '../../../shared/stats.js';
import * as AndroidPermissions from '../../permissions.js';
import * as Reminders from '../../reminders.js';
import { entries } from '../../core/data.js';
import { shortDate } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { bindAndroidPermissionActions, renderAndroidPermissionRowsHtml } from '../../ui/android-permissions.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';

export function sleepRemindersStatusBadge() {
  if (!Reminders.isAndroidRemindersSupported()) {
    return '<span class="rem-badge rem-badge-muted">Android app</span>';
  }
  const prefs = Reminders.getReminderPrefs();
  const enabledCount = [prefs.windDownEnabled, prefs.bedtimeAlertEnabled, prefs.sleepGuardEnabled].filter(
    Boolean,
  ).length;
  return enabledCount > 0
    ? `<span class="rem-badge rem-badge-ok">${enabledCount} active</span>`
    : '<span class="rem-badge rem-badge-muted">All off</span>';
}

export function renderSleepReminders() {
  const isAndroid = Reminders.isAndroidRemindersSupported();
  if (isAndroid) {
    main.innerHTML = `
    <div class="settings-nav-top">
      <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
    </div>
    <div class="page-head">
      <h1>${ico('bell')} Sleep reminders</h1>
    </div>
    <section class="card reminders-card" id="android-reminders-card"></section>`;
    renderAndroidRemindersCard();
    return;
  }

  const sched = R.computeReminderSchedule(state.settings.objectives, Reminders.getReminderPrefs());
  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('bell')} Sleep reminders</h1>
  </div>
  <section class="card">
    <div class="card-head">
      <h3>${ico('bell')} Android sleep reminders</h3>
      <span class="rem-badge rem-badge-muted">Android app only</span>
    </div>
    <p class="muted">Screen wind-down notifications, full-screen bedtime alerts, overnight Sleep Guard, and Android permissions are configured directly inside the Lifestyle Assistant Android app on your tablet or phone.</p>
    <div class="rem-list">
      <div class="rem-row">
        <div class="rem-info">
          <strong>Screen wind-down notification</strong>
          <p class="small muted">Default schedule from your sleep objectives: <b>${esc(sched.windDownTime || '—')}</b> (${sched.windDownLeadMin} min before Ideal bedtime ${esc(sched.idealBedtime)}).</p>
        </div>
      </div>
      <div class="rem-row">
        <div class="rem-info">
          <strong>Full-screen bedtime alert</strong>
          <p class="small muted">Default schedule from your sleep objectives: <b>${esc(sched.bedtimeAlertTime || '—')}</b> (${sched.bedtimeAlertLeadMin} min before Goal bedtime ${esc(sched.goalBedtime)}).</p>
        </div>
      </div>
      <div class="rem-row">
        <div class="rem-info">
          <strong>Overnight sleep guard</strong>
          <p class="small muted">Default window from your sleep objectives: <b>${esc(sched.sleepGuardStartTime || '—')}</b> to <b>${esc(sched.sleepGuardEndTime || '—')}</b>.</p>
        </div>
      </div>
    </div>
    <div class="row" style="margin-top:16px">
      <a class="btn" href="#/settings/sleep/objectives">${ico('target')} Edit sleep objectives</a>
      <a class="btn" href="#/settings/android/permissions">${ico('shieldCheck')} Android permissions</a>
    </div>
  </section>`;
}

export async function renderAndroidRemindersCard() {
  const host = document.getElementById('android-reminders-card');
  if (!host || !Reminders.isAndroidRemindersSupported()) return;

  const prefs = Reminders.getReminderPrefs();
  const sched = R.computeReminderSchedule(state.settings.objectives, prefs);
  const status = /** @type {Record<string, any>} */ ((await AndroidPermissions.getAndroidPermissionsStatus()) || {});
  if (document.getElementById('android-reminders-card') !== host) return;
  const sleepPerms = P.evaluatePermissionGroup(
    /** @type {import('../../../shared/permissions.js').PermissionGroup} */ (P.getPermissionGroup('sleep')),
    status,
  );

  const fmtNext = (ms) => {
    if (!ms) return 'Not scheduled';
    const d = new Date(ms);
    const today = S.toKey(new Date());
    const dayKey = S.toKey(d);
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (dayKey === today) return `Tonight at ${timeStr}`;
    if (dayKey === S.addDays(today, 1)) return `Tomorrow at ${timeStr}`;
    return `${shortDate(dayKey)} at ${timeStr}`;
  };

  const timingSummary = (mode, leadMin, anchorTime, anchorLabel, triggerTime) => {
    if (mode === 'custom') return `Custom time: <b>${esc(triggerTime || '—')}</b>`;
    if (leadMin === 0) return `At <b>${esc(triggerTime || '—')}</b> (at ${anchorLabel} bedtime ${esc(anchorTime)})`;
    return `At <b>${esc(triggerTime || '—')}</b> (${leadMin} min before ${anchorLabel} bedtime ${esc(anchorTime)})`;
  };

  const windAnchorLabel = prefs.windDownMode === 'goal' ? 'Goal' : 'Ideal';
  const windAnchorTime = prefs.windDownMode === 'goal' ? sched.goalBedtime : sched.idealBedtime;
  const bedAnchorLabel = prefs.bedtimeAlertMode === 'ideal' ? 'Ideal' : 'Goal';
  const bedAnchorTime = prefs.bedtimeAlertMode === 'ideal' ? sched.idealBedtime : sched.goalBedtime;
  const guardStartLabel = prefs.sleepGuardStartMode === 'ideal' ? 'Ideal' : 'Goal';
  const guardStartAnchor = prefs.sleepGuardStartMode === 'ideal' ? sched.idealBedtime : sched.goalBedtime;
  const guardEndLabel = prefs.sleepGuardEndMode === 'goalWake' ? 'Goal wake-up' : 'Ideal wake-up';
  const guardEndAnchor = prefs.sleepGuardEndMode === 'goalWake' ? sched.goalWake : sched.idealWake;

  host.innerHTML = `
    <div class="card-head">
      <h3>${ico('bell')} Android sleep reminders</h3>
      <span class="small muted">This device only</span>
    </div>
    <p class="muted small">Wind-down and bedtime alerts automatically skip nights where you have already logged your bedtime.</p>

    <div class="rem-list">
      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-winddown-toggle" ${prefs.windDownEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Screen wind-down notification</strong>
          </label>
          <p class="small muted">${timingSummary(prefs.windDownMode, prefs.windDownLeadMin, windAnchorTime, windAnchorLabel, sched.windDownTime)}. ${prefs.windDownEnabled ? `Next: ${esc(fmtNext(status.nextWindDownAt))}.` : 'Off.'}</p>
          <div class="rem-timing-controls">
            <select id="rem-winddown-mode" aria-label="Wind-down reminder schedule">
              <option value="ideal" ${prefs.windDownMode === 'ideal' ? 'selected' : ''}>Before Ideal bedtime</option>
              <option value="goal" ${prefs.windDownMode === 'goal' ? 'selected' : ''}>Before Goal bedtime</option>
              <option value="custom" ${prefs.windDownMode === 'custom' ? 'selected' : ''}>Custom time</option>
            </select>
            ${
              prefs.windDownMode === 'custom'
                ? `<input type="time" id="rem-winddown-time" value="${esc(prefs.windDownCustomTime)}" aria-label="Custom wind-down notification time">`
                : `<label class="rem-min-field"><input type="number" id="rem-winddown-lead" min="0" max="240" step="5" value="${esc(prefs.windDownLeadMin)}"><span>min before</span></label>`
            }
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-winddown">Test</button>
        </div>
      </div>

      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-bedtime-toggle" ${prefs.bedtimeAlertEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Full-screen bedtime alert</strong>
          </label>
          <p class="small muted">${timingSummary(prefs.bedtimeAlertMode, prefs.bedtimeAlertLeadMin, bedAnchorTime, bedAnchorLabel, sched.bedtimeAlertTime)}. Silent with gentle vibration; only shown if your screen is on. ${prefs.bedtimeAlertEnabled ? `Next: ${esc(fmtNext(status.nextBedtimeAlertAt))}.` : 'Off.'}</p>
          <div class="rem-timing-controls">
            <select id="rem-bedtime-mode" aria-label="Bedtime alert schedule">
              <option value="goal" ${prefs.bedtimeAlertMode === 'goal' ? 'selected' : ''}>Before Goal bedtime</option>
              <option value="ideal" ${prefs.bedtimeAlertMode === 'ideal' ? 'selected' : ''}>Before Ideal bedtime</option>
              <option value="custom" ${prefs.bedtimeAlertMode === 'custom' ? 'selected' : ''}>Custom time</option>
            </select>
            ${
              prefs.bedtimeAlertMode === 'custom'
                ? `<input type="time" id="rem-bedtime-time" value="${esc(prefs.bedtimeAlertCustomTime)}" aria-label="Custom bedtime alert time">`
                : `<label class="rem-min-field"><input type="number" id="rem-bedtime-lead" min="0" max="120" step="1" value="${esc(prefs.bedtimeAlertLeadMin)}"><span>min before</span></label>`
            }
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-bedtime-now">Preview</button>
          <button type="button" class="btn small" id="rem-test-bedtime-5s" title="Triggers in 5 seconds so you can switch to another app or turn off the screen">Test in 5s</button>
        </div>
      </div>

      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-guard-toggle" ${prefs.sleepGuardEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Overnight sleep guard</strong>
            ${status.sleepGuardActive ? '<span class="rem-badge rem-badge-ok">Active now</span>' : ''}
          </label>
          <p class="small muted">Active from <b>${esc(sched.sleepGuardStartTime || '—')}</b> to <b>${esc(sched.sleepGuardEndTime || '—')}</b>. Shows <em>"You should be sleeping. You've told yourself you would."</em> on every screen wake &amp; unlock, updates bedtime if unlocked within 1h of bedtime, or logs night interruptions (including peeks) after 1h.</p>
          <div class="rem-guard-grid">
            <div class="rem-timing-controls">
              <span class="rem-timing-label">Start:</span>
              <select id="rem-guard-start-mode" aria-label="Sleep guard start schedule">
                <option value="goal" ${prefs.sleepGuardStartMode === 'goal' ? 'selected' : ''}>At/before Goal bedtime (${esc(sched.goalBedtime)})</option>
                <option value="ideal" ${prefs.sleepGuardStartMode === 'ideal' ? 'selected' : ''}>At/before Ideal bedtime (${esc(sched.idealBedtime)})</option>
                <option value="custom" ${prefs.sleepGuardStartMode === 'custom' ? 'selected' : ''}>Custom time</option>
              </select>
              ${
                prefs.sleepGuardStartMode === 'custom'
                  ? `<input type="time" id="rem-guard-start-time" value="${esc(prefs.sleepGuardStartCustomTime)}" aria-label="Custom sleep guard start time">`
                  : `<label class="rem-min-field"><input type="number" id="rem-guard-start-lead" min="0" max="120" step="5" value="${esc(prefs.sleepGuardStartLeadMin)}"><span>min before ${esc(guardStartLabel)} (${esc(guardStartAnchor)})</span></label>`
              }
            </div>
            <div class="rem-timing-controls">
              <span class="rem-timing-label">End:</span>
              <select id="rem-guard-end-mode" aria-label="Sleep guard end schedule">
                <option value="idealWake" ${prefs.sleepGuardEndMode === 'idealWake' ? 'selected' : ''}>Before Ideal wake-up (${esc(sched.idealWake)})</option>
                <option value="goalWake" ${prefs.sleepGuardEndMode === 'goalWake' ? 'selected' : ''}>Before Goal wake-up (${esc(sched.goalWake)})</option>
                <option value="custom" ${prefs.sleepGuardEndMode === 'custom' ? 'selected' : ''}>Custom time</option>
              </select>
              ${
                prefs.sleepGuardEndMode === 'custom'
                  ? `<input type="time" id="rem-guard-end-time" value="${esc(prefs.sleepGuardEndCustomTime)}" aria-label="Custom sleep guard end time">`
                  : `<label class="rem-min-field"><input type="number" id="rem-guard-end-lead" min="0" max="240" step="5" value="${esc(prefs.sleepGuardEndLeadMin)}"><span>min before ${esc(guardEndLabel)} (${esc(guardEndAnchor)})</span></label>`
              }
            </div>
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-guard">Preview</button>
        </div>
      </div>
    </div>

    <div class="rem-perms" id="sleep-rem-perms">
      <div class="rem-perms-head">
        <h4>Android permissions</h4>
        <a class="perm-central-link small" href="#/settings/android/permissions">All Android permissions ${ico('chevronRight')}</a>
      </div>
      ${renderAndroidPermissionRowsHtml(sleepPerms, { interactive: true })}
    </div>`;

  const saveAndRefresh = async (patch) => {
    Reminders.saveReminderPrefs(patch);
    const syncedStatus = await Reminders.syncAndroidReminders({ settings: state.settings, entries: entries() });
    if (syncedStatus) AndroidPermissions.setCachedPermissionsStatus(syncedStatus);
    renderAndroidRemindersCard();
  };

  /** @type {HTMLElement} */ (document.getElementById('rem-winddown-toggle')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => saveAndRefresh({ windDownEnabled: ev.target.checked });
  /** @type {HTMLElement} */ (document.getElementById('rem-bedtime-toggle')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => saveAndRefresh({ bedtimeAlertEnabled: ev.target.checked });
  /** @type {HTMLElement} */ (document.getElementById('rem-guard-toggle')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => saveAndRefresh({ sleepGuardEnabled: ev.target.checked });

  /** @type {HTMLElement} */ (document.getElementById('rem-winddown-mode')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => {
    const mode = ev.target.value;
    const patch = { windDownMode: mode };
    if (mode === 'custom' && sched.windDownTime) patch.windDownCustomTime = sched.windDownTime;
    saveAndRefresh(patch);
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-bedtime-mode')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => {
    const mode = ev.target.value;
    const patch = { bedtimeAlertMode: mode };
    if (mode === 'custom' && sched.bedtimeAlertTime) patch.bedtimeAlertCustomTime = sched.bedtimeAlertTime;
    saveAndRefresh(patch);
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-guard-start-mode')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => {
    const mode = ev.target.value;
    const patch = { sleepGuardStartMode: mode };
    if (mode === 'custom' && sched.sleepGuardStartTime) patch.sleepGuardStartCustomTime = sched.sleepGuardStartTime;
    saveAndRefresh(patch);
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-guard-end-mode')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => {
    const mode = ev.target.value;
    const patch = { sleepGuardEndMode: mode };
    if (mode === 'custom' && sched.sleepGuardEndTime) patch.sleepGuardEndCustomTime = sched.sleepGuardEndTime;
    saveAndRefresh(patch);
  };

  document
    .getElementById('rem-winddown-lead')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      saveAndRefresh({ windDownLeadMin: Number(ev.target.value) });
    });
  document
    .getElementById('rem-winddown-time')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) saveAndRefresh({ windDownCustomTime: ev.target.value });
    });
  document
    .getElementById('rem-bedtime-lead')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      saveAndRefresh({ bedtimeAlertLeadMin: Number(ev.target.value) });
    });
  document
    .getElementById('rem-bedtime-time')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) saveAndRefresh({ bedtimeAlertCustomTime: ev.target.value });
    });
  document
    .getElementById('rem-guard-start-lead')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      saveAndRefresh({ sleepGuardStartLeadMin: Number(ev.target.value) });
    });
  document
    .getElementById('rem-guard-start-time')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) saveAndRefresh({ sleepGuardStartCustomTime: ev.target.value });
    });
  document
    .getElementById('rem-guard-end-lead')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      saveAndRefresh({ sleepGuardEndLeadMin: Number(ev.target.value) });
    });
  document
    .getElementById('rem-guard-end-time')
    ?.addEventListener('change', (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) saveAndRefresh({ sleepGuardEndCustomTime: ev.target.value });
    });

  /** @type {HTMLElement} */ (document.getElementById('rem-test-winddown')).onclick = async () => {
    const res = await Reminders.testWindDownReminder();
    if (res?.sent) toast('Wind-down notification sent');
    else toast('Enable Notifications permission first', 'warn');
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-test-bedtime-now')).onclick = async () => {
    await Reminders.testBedtimeAlertReminder(0);
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-test-bedtime-5s')).onclick = async () => {
    await Reminders.testBedtimeAlertReminder(5);
    toast('Bedtime alert scheduled in 5s — switch apps or turn off screen to test');
  };
  /** @type {HTMLElement} */ (document.getElementById('rem-test-guard')).onclick = async () => {
    await Reminders.testSleepGuardScreen();
  };

  bindAndroidPermissionActions(document.getElementById('sleep-rem-perms'), () => renderAndroidRemindersCard());
}
