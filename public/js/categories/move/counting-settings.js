// @ts-check
// Automatic counting (#/settings/move/counting): Android step counting controls, sensor options, or browser summary.
import * as Pedometer from '../../pedometer-bridge.js';
import { moveDay, moveSource } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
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
} from './pedometer-state.js';
import { openCountingSetupModal } from './setup-modal.js';

export function moveCountingStatusBadge() {
  const ped = getPedometerState();
  if (!ped.supported) {
    const source = moveSource();
    return source?.installationId
      ? html`<span class="rem-badge rem-badge-muted">Active on phone</span>`
      : html`<span class="rem-badge rem-badge-muted">Android app</span>`;
  }
  const caps = ped.capabilities;
  const st = ped.status;
  if (ped.loaded && !(caps.supportedModes.length > 0 && caps.recommendedMode !== 'none')) {
    return html`<span class="rem-badge rem-badge-muted">No sensor</span>`;
  }
  if (st.enabled && st.running && !st.paused) {
    return html`<span class="rem-badge rem-badge-ok">Counting</span>`;
  }
  if (st.enabled) {
    return html`<span class="rem-badge rem-badge-warn">Paused</span>`;
  }
  return html`<span class="rem-badge rem-badge-muted">Off</span>`;
}

/**
 * Updates only the "Last reading" text inside Automatic counting so live step ticks never collapse Advanced options.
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
 * Renders the "Counting on this phone" (or browser summary) card inside `#move-counting-settings`.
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
          <h3>${ico('smartphone')} Android step counting</h3>
          <span class="rem-badge rem-badge-muted">${activeElsewhere ? 'Active on phone' : 'Android app only'}</span>
        </div>
        <p class="small muted">${
          activeElsewhere
            ? `Automatic step counting is active on ${source.deviceLabel || 'your Android phone'}${lastReadingTime ? ` (last reading ${lastReadingTime})` : ''}. You can still log or edit daily step totals from this browser.`
            : 'Automatic step counting runs on the Lifestyle Assistant Android app without location permissions. You can log and edit daily totals manually here.'
        }</p>
        <div class="row" style="margin-top:4px">
          <a class="btn" href="#/settings/move/objectives">${ico('target')} Edit move objectives</a>
          <a class="btn" href="#/settings/android/permissions">${ico('shieldCheck')} Android permissions</a>
        </div>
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

export function renderMoveCounting() {
  setHtml(
    main,
    html`
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/move">${ico('arrowLeft')} Walk settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('smartphone')} Automatic counting</h1>
  </div>
  <section class="card move-counting-settings" id="move-counting-settings" data-testid="move-counting-settings"></section>`,
  );

  renderMoveCountingSection();
  if (Pedometer.isPedometerSupported()) {
    refreshPedometerState()
      .then(() => renderMoveCountingSection())
      .catch(() => {});
  }
}
