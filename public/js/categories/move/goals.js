// @ts-check
// Move settings (#/settings/move): Goals form first, followed by Counting on this phone (Android) and collapsed Advanced.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import * as Pedometer from '../../pedometer-bridge.js';
import { moveDay, moveSource, saveSettings } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { radio } from '../../ui/forms.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import {
  disableCountingOnThisPhone,
  formatLocalTimeHHMM,
  formatTrackingMode,
  getPedometerState,
  isAnotherPhoneCounting,
  isSoftwareMode,
  pauseCountingOnThisPhone,
  refreshPedometerState,
  resumeCountingOnThisPhone,
  syncStrideToNative,
} from './pedometer-state.js';
import { openCountingSetupModal } from './setup-modal.js';

/**
 * Updates only the "Last reading" text inside Move Settings so live step ticks never collapse the Advanced options.
 */
export function patchMoveCountingLastReading() {
  const el = document.getElementById('move-settings-last-reading');
  if (!el) return false;
  const ped = getPedometerState();
  const todayMove = moveDay(todayKey());
  const lastReadingIso = ped.status.lastSnapshotAt || todayMove?.coverage?.lastCapturedAt || null;
  const lastReadingTime = formatLocalTimeHHMM(lastReadingIso);
  el.textContent = lastReadingTime ? `Today at ${lastReadingTime}` : 'No readings yet today';
  return true;
}

/**
 * Renders only the "Counting on this phone" section inside `#move-counting-settings`,
 * so live native state updates never wipe edits typed in the Goals form above.
 */
export function renderMoveCountingSection() {
  const host = document.getElementById('move-counting-settings');
  if (!host) return;

  const ped = getPedometerState();
  const source = moveSource();
  const today = todayKey();
  const todayMove = moveDay(today);
  const lastReadingIso = ped.status.lastSnapshotAt || todayMove?.coverage?.lastCapturedAt || null;
  const lastReadingTime = formatLocalTimeHHMM(lastReadingIso);

  if (!ped.supported) {
    const activeElsewhere = Boolean(source?.installationId);
    setHtml(
      host,
      html`
        <div class="card-head">
          <h3>${ico('smartphone')} Automatic counting</h3>
          <span class="rem-badge rem-badge-muted">${activeElsewhere ? 'Active on phone' : 'Android app'}</span>
        </div>
        <p class="small muted">${
          activeElsewhere
            ? `Automatic step counting is active on ${source.deviceLabel || 'your Android phone'}${lastReadingTime ? ` (last reading ${lastReadingTime})` : ''}. You can still log or edit daily step totals from this browser.`
            : 'Automatic step counting runs on the Lifestyle Assistant Android app without location permissions. You can log and edit daily totals manually here.'
        }</p>
      `,
    );
    return;
  }

  const caps = ped.capabilities;
  const st = ped.status;
  const hasSensor = caps.supportedModes.length > 0 && caps.recommendedMode !== 'none';
  const anotherPhone = isAnotherPhoneCounting();
  const isRunning = st.enabled && st.running && !st.paused;
  const statusBadge = !hasSensor
    ? html`<span class="rem-badge rem-badge-muted">No sensor</span>`
    : isRunning
      ? html`<span class="rem-badge rem-badge-ok">Counting</span>`
      : st.enabled
        ? html`<span class="rem-badge rem-badge-warn">Paused</span>`
        : html`<span class="rem-badge rem-badge-muted">Off</span>`;

  const hasSoftwareSupport = caps.supportedModes.some((m) => isSoftwareMode(m));
  const sensitivityLevel = Math.max(1, Math.min(9, Math.round((st.sensitivityNormal ?? 50) / 10)));

  setHtml(
    host,
    html`
      <div class="card-head">
        <div class="card-head-title">
          <h3>${ico('smartphone')} Counting on this phone</h3>
          ${statusBadge}
        </div>
        <a class="btn btn-sm" href="#/settings/android/permissions">${ico('shieldCheck')} Permissions</a>
      </div>
      <p class="small muted">Counts daily steps passively on this Android phone without location permissions. You can still edit any day’s total manually.</p>

      ${
        !hasSensor
          ? html`<p class="small muted">This device does not expose a supported step sensor. Manual logging remains available.</p>`
          : html`
            <div class="move-settings-meta">
              <div class="move-settings-row">
                <span class="muted small">Method</span>
                <strong>${formatTrackingMode(st.enabled ? st.mode : caps.recommendedMode)}</strong>
              </div>
              <div class="move-settings-row">
                <span class="muted small">Last reading</span>
                <strong id="move-settings-last-reading">${lastReadingTime ? `Today at ${lastReadingTime}` : 'No readings yet today'}</strong>
              </div>
              <div class="move-settings-row">
                <span class="muted small">Counting phone</span>
                <strong>${
                  st.enabled && !anotherPhone
                    ? 'This phone'
                    : anotherPhone
                      ? source.deviceLabel || 'Another Android phone'
                      : 'Not set'
                }</strong>
              </div>
            </div>

            ${
              anotherPhone
                ? html`<div class="move-setup-callout" data-testid="settings-transfer-preview">
                    <strong>Another phone is currently counting (${source.deviceLabel || 'Android phone'})</strong>
                    <p class="small muted">Transferring freezes today’s steps counted on the previous phone and starts counting new steps on this phone.</p>
                  </div>`
                : ''
            }

            ${st.sensorWarning ? html`<p class="move-setup-error small">${st.sensorWarning}</p>` : ''}

            <div class="row move-settings-actions">
              ${
                !st.enabled
                  ? html`<button type="button" class="btn primary" id="move-settings-enable">${ico('footprints')} ${anotherPhone ? 'Transfer counting to this phone' : 'Enable automatic counting'}</button>`
                  : html`
                    ${
                      isRunning
                        ? html`<button type="button" class="btn" id="move-settings-pause">${ico('pause')} Pause</button>`
                        : html`<button type="button" class="btn primary" id="move-settings-resume">${ico('play')} Resume</button>`
                    }
                    ${anotherPhone ? html`<button type="button" class="btn" id="move-settings-transfer">Transfer to this phone</button>` : ''}
                    <button type="button" class="btn danger" id="move-settings-disable">Turn off counting</button>
                  `
              }
            </div>

            <details class="move-advanced-details" id="move-advanced-details">
              <summary>Advanced sensor options</summary>
              <div class="move-advanced-body">
                <p class="small muted">Only modes supported by this phone are listed. ${isSoftwareMode(st.mode) ? 'Software accelerometer modes use more battery than the hardware step counter.' : 'Automatic selection picks the lowest-power sensor available.'}</p>
                <div class="act-goals-grid">
                  <label>Sensor mode
                    <select id="move-adv-mode">
                      ${caps.supportedModes.map(
                        (m) =>
                          html`<option value="${m}" ${(st.mode || caps.recommendedMode) === m ? 'selected' : ''}>${formatTrackingMode(m)}${m === caps.recommendedMode ? ' (recommended)' : ''}</option>`,
                      )}
                    </select>
                  </label>
                  ${
                    hasSoftwareSupport
                      ? html`<label>Accelerometer sensitivity (1–9)
                          <input type="number" id="move-adv-sensitivity" min="1" max="9" step="1" value="${sensitivityLevel}">
                          <small class="muted">Higher values detect lighter steps (accelerometer modes only).</small>
                        </label>`
                      : ''
                  }
                </div>
                <div class="move-advanced-toggles">
                  ${
                    hasSoftwareSupport
                      ? html`<label class="rem-toggle">
                          <input type="checkbox" role="switch" class="rem-switch-input" id="move-adv-sleep" ${st.sleepEnabled ? 'checked' : ''}>
                          <span class="rem-switch" aria-hidden="true"></span>
                          <span>Pause accelerometer briefly when still (sensor sleep)</span>
                        </label>`
                      : ''
                  }
                  ${
                    caps.hasStepDetector
                      ? html`<label class="rem-toggle">
                          <input type="checkbox" role="switch" class="rem-switch-input" id="move-adv-prefer-detector" ${st.preferStepDetector ? 'checked' : ''}>
                          <span class="rem-switch" aria-hidden="true"></span>
                          <span>Prefer hardware step detector over step counter</span>
                        </label>`
                      : ''
                  }
                </div>
                <div class="row">
                  <button type="button" class="btn btn-sm primary" id="move-adv-save">Apply sensor options</button>
                </div>
              </div>
            </details>
          `
      }
    `,
  );

  const enableBtn = document.getElementById('move-settings-enable');
  if (enableBtn) {
    enableBtn.onclick = () => openCountingSetupModal({ onComplete: () => renderMoveCountingSection() });
  }
  const transferBtn = document.getElementById('move-settings-transfer');
  if (transferBtn) {
    transferBtn.onclick = () => openCountingSetupModal({ onComplete: () => renderMoveCountingSection() });
  }
  const pauseBtn = document.getElementById('move-settings-pause');
  if (pauseBtn) {
    pauseBtn.onclick = async () => {
      pauseBtn.setAttribute('disabled', 'true');
      await pauseCountingOnThisPhone();
      toast('Step counting paused');
      renderMoveCountingSection();
    };
  }
  const resumeBtn = document.getElementById('move-settings-resume');
  if (resumeBtn) {
    resumeBtn.onclick = async () => {
      resumeBtn.setAttribute('disabled', 'true');
      const res = await resumeCountingOnThisPhone();
      toast(
        res?.ok && res?.running ? 'Step counting resumed' : 'Could not resume step counting',
        res?.ok ? 'ok' : 'error',
      );
      renderMoveCountingSection();
    };
  }
  const disableBtn = document.getElementById('move-settings-disable');
  if (disableBtn) {
    disableBtn.onclick = async () => {
      if (!confirm('Turn off automatic step counting on this phone? Previously recorded steps are kept.')) return;
      disableBtn.setAttribute('disabled', 'true');
      await disableCountingOnThisPhone();
      toast('Automatic step counting turned off');
      renderMoveCountingSection();
    };
  }
  const advSaveBtn = document.getElementById('move-adv-save');
  if (advSaveBtn) {
    advSaveBtn.onclick = async () => {
      const modeEl = /** @type {HTMLSelectElement | null} */ (document.getElementById('move-adv-mode'));
      const sensEl = /** @type {HTMLInputElement | null} */ (document.getElementById('move-adv-sensitivity'));
      const sleepEl = /** @type {HTMLInputElement | null} */ (document.getElementById('move-adv-sleep'));
      const detEl = /** @type {HTMLInputElement | null} */ (document.getElementById('move-adv-prefer-detector'));
      /** @type {Record<string, unknown>} */
      const prefs = {};
      if (modeEl?.value) prefs.mode = modeEl.value;
      if (sensEl) {
        const s = Math.max(1, Math.min(9, Math.round(Number(sensEl.value) || 5))) * 10;
        prefs.sensitivityNormal = s;
        prefs.sensitivitySaving = s;
      }
      if (sleepEl) prefs.sleepEnabled = sleepEl.checked;
      if (detEl) prefs.preferStepDetector = detEl.checked;
      advSaveBtn.setAttribute('disabled', 'true');
      try {
        await Pedometer.setTrackingPreferences(prefs);
        await refreshPedometerState();
        toast('Sensor options saved');
        renderMoveCountingSection();
      } catch (err) {
        toast(`Could not save sensor options: ${err.message}`, 'error');
        advSaveBtn.removeAttribute('disabled');
      }
    };
  }
}

/** Move settings (#/settings/move): Goals form first, followed by Counting on this phone. */
export function renderActivityGoals() {
  const obj = Act.activityObjectives(state.settings);
  setHtml(
    main,
    html`
  <div class="page-head">
    <h1>${ico('settings')} Move settings</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Set positive daily and weekly movement targets — rest days are part of a healthy rhythm, never penalized.</p>

  <form id="act-goals" autocomplete="off">
    <section class="card">
      <h3>${ico('footprints')} Daily movement</h3>
      <div class="act-goals-grid">
        <label>Daily step goal
          <input type="number" name="dailyGoal" min="500" step="500" value="${obj.dailyGoal}" required>
          <small class="muted">Your everyday baseline for an active day.</small>
        </label>
        <label>Peak step goal <span class="muted small">(optional)</span>
          <input type="number" name="stretchGoal" min="0" step="500" value="${obj.stretchGoal ? obj.stretchGoal : ''}" placeholder="Leave blank to turn off">
          <small class="muted">Celebrated with a peak badge when exceeded.</small>
        </label>
      </div>
    </section>

    <section class="card">
      <h3>${ico('activity')} Weekly rhythm</h3>
      <div class="act-goals-grid">
        <div>
          <label>Weekly step goal
            <input type="number" name="weeklySteps" id="act-weekly-steps" min="1000" step="1000" value="${obj.weeklySteps}" required>
          </label>
          <div class="act-inline-hint">
            <small class="muted">Lets you balance busy days and rest days.</small>
            <button type="button" class="btn btn-sm" id="act-sync-7x">Set to 7 × daily</button>
          </div>
        </div>
        <div class="field">
          <span>Active days per week</span>
          <div class="seg act-days-picker">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => radio('activeDaysPerWeek', String(n), String(n), obj.activeDaysPerWeek === n))}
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
          <input type="number" name="strideCm" min="30" max="150" step="1" value="${obj.strideCm}">
          <small class="muted">Typical adult stride is ~72–78 cm.</small>
        </label>
      </div>
    </section>

    <div class="actions sticky">
      <button type="button" class="btn" id="reset">Reset to defaults</button>
      <button type="submit" class="btn primary big">${ico('save')} Save goals</button>
    </div>
  </form>

  <section class="card move-counting-settings" id="move-counting-settings" data-testid="move-counting-settings"></section>`,
  );

  renderMoveCountingSection();
  if (Pedometer.isPedometerSupported()) {
    refreshPedometerState()
      .then(() => renderMoveCountingSection())
      .catch(() => {});
  }

  const form = /** @type {HTMLFormElement} */ (document.getElementById('act-goals'));
  const distToggle = /** @type {HTMLInputElement} */ (document.getElementById('act-show-dist'));
  const distOptions = /** @type {HTMLElement} */ (document.getElementById('act-dist-options'));
  distToggle.onchange = () => {
    distOptions.hidden = !distToggle.checked;
  };

  /** @type {HTMLElement} */ (document.getElementById('act-sync-7x')).onclick = () => {
    const daily = Number(/** @type {any} */ (form.elements).dailyGoal.value) || 7000;
    /** @type {HTMLInputElement} */ (document.getElementById('act-weekly-steps')).value = String(Math.round(daily * 7));
  };

  /** @type {HTMLElement} */ (document.getElementById('reset')).onclick = async () => {
    if (!confirm('Reset Move goals to their default values?')) return;
    const resetPatch = Object.fromEntries(Object.keys(S.DEFAULT_ACTIVITY_OBJECTIVES).map((k) => [k, null]));
    await saveSettings({ objectives: resetPatch });
    syncStrideToNative(76).catch(() => {});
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
      syncStrideToNative(strideCm).catch(() => {});
      toast('Move goals saved');
      renderActivityGoals();
    } catch (err) {
      toast(`Could not save: ${err.message}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}
