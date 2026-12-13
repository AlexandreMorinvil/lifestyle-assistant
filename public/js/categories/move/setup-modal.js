// @ts-check
// Opt-in setup dialog for automatic daily step counting on Android (zero location permissions).
import * as Act from '../../../shared/activity.js';
import { computeMeasuredSteps } from '../../../shared/move-reconcile.js';
import * as Pedometer from '../../pedometer-bridge.js';
import { entries, moveDay, moveSource } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { html, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { syncModalScrollLock } from '../../ui/modal.js';
import { closeStampModal } from '../../ui/stamp-modal.js';
import { toast } from '../../ui/toast.js';
import {
  activateCountingOnThisPhone,
  formatTrackingMode,
  isAnotherPhoneCounting,
  isSoftwareMode,
  refreshPedometerState,
} from './pedometer-state.js';

/**
 * Opens the capability-aware opt-in setup dialog for automatic daily step counting on this Android phone.
 * Detects capabilities first, explains selected mode and battery note, requests only required permissions
 * (with notifications explained separately), preserves existing today steps, and waits for confirmed running state.
 * @param {{ onComplete?: () => void }} [options]
 */
export async function openCountingSetupModal({ onComplete } = {}) {
  closeStampModal({ cancelled: false });
  const modal = document.createElement('div');
  modal.id = 'stamp-modal';
  modal.className = 'stamp-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'stamp-modal-title');
  document.body.appendChild(modal);

  state.activeStampModal = { el: modal, onCancel: null };
  syncModalScrollLock();

  setHtml(
    modal,
    html`<div class="stamp-modal-panel">
      <div class="stamp-modal-top">
        <span class="stamp-time-pill">${ico('footprints')} Automatic counting</span>
        <button type="button" class="stamp-modal-close" id="setup-modal-close" aria-label="Close">${ico('x')}</button>
      </div>
      <div class="stamp-modal-head">
        <h2 id="stamp-modal-title">Checking phone sensors…</h2>
        <p class="muted">Detecting the lowest-power step counting method on this phone.</p>
      </div>
    </div>`,
  );

  const wireClose = () => {
    const closeBtn = document.getElementById('setup-modal-close');
    if (closeBtn) closeBtn.onclick = () => closeStampModal({ cancelled: true });
  };
  wireClose();

  const ped = await refreshPedometerState();
  if (!state.activeStampModal || state.activeStampModal.el !== modal) return;

  const caps = ped.capabilities;
  let perms = { ...ped.permissions };
  let step = 'intro'; // 'intro' | 'denied' | 'error'
  let errorMsg = '';
  let busy = false;

  const today = todayKey();
  const todaySteps = Act.daySteps(entries(), today);
  const todayMove = moveDay(today);
  const todayMeasured = computeMeasuredSteps(todayMove);
  const hasManualToday = todaySteps != null && todayMeasured === 0;
  const transferring = isAnotherPhoneCounting();
  const prevSource = moveSource();

  const render = () => {
    const hasSensor = caps.supported && caps.supportedModes.length > 0 && caps.recommendedMode !== 'none';
    const modeName = formatTrackingMode(caps.recommendedMode);
    const softwareMode = isSoftwareMode(caps.recommendedMode);
    const arGranted = perms.activityRecognition === 'granted';
    const notifGranted = perms.notifications === 'granted';

    if (!hasSensor) {
      setHtml(
        modal,
        html`<div class="stamp-modal-panel">
          <div class="stamp-modal-top">
            <span class="stamp-time-pill">${ico('footprints')} Automatic counting</span>
            <button type="button" class="stamp-modal-close" id="setup-modal-close" aria-label="Close">${ico('x')}</button>
          </div>
          <div class="stamp-modal-head">
            <h2 id="stamp-modal-title">No step sensor available</h2>
            <p>This device does not expose a supported step counter or accelerometer for automatic counting.</p>
          </div>
          <p class="small muted">You can keep logging and editing your daily totals manually anytime.</p>
          <div class="steps-modal-foot">
            <span></span>
            <button type="button" class="btn primary" id="setup-keep-manual">Keep logging manually</button>
          </div>
        </div>`,
      );
      wireClose();
      /** @type {HTMLElement} */ (document.getElementById('setup-keep-manual')).onclick = () =>
        closeStampModal({ cancelled: true });
      return;
    }

    if (step === 'denied') {
      setHtml(
        modal,
        html`<div class="stamp-modal-panel">
          <div class="stamp-modal-top">
            <span class="stamp-time-pill">${ico('shieldCheck')} Access needed</span>
            <button type="button" class="stamp-modal-close" id="setup-modal-close" aria-label="Close">${ico('x')}</button>
          </div>
          <div class="stamp-modal-head">
            <h2 id="stamp-modal-title">Physical activity access wasn’t allowed</h2>
            <p>Automatic counting needs physical activity access to read your phone’s step sensor. No location access is used.</p>
          </div>
          <p class="small muted">You can keep logging steps manually, or review permissions whenever you’re ready.</p>
          <div class="steps-modal-foot">
            <button type="button" class="btn" id="setup-keep-manual">Keep logging manually</button>
            <button type="button" class="btn primary" id="setup-review-access">Review access</button>
          </div>
        </div>`,
      );
      wireClose();
      /** @type {HTMLElement} */ (document.getElementById('setup-keep-manual')).onclick = () =>
        closeStampModal({ cancelled: true });
      /** @type {HTMLElement} */ (document.getElementById('setup-review-access')).onclick = () => {
        closeStampModal({ cancelled: false });
        location.hash = '#/settings/android/permissions';
      };
      return;
    }

    setHtml(
      modal,
      html`<div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <span class="stamp-time-pill">${ico('footprints')} Automatic counting</span>
          <button type="button" class="stamp-modal-close" id="setup-modal-close" aria-label="Close">${ico('x')}</button>
        </div>
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${transferring ? 'Transfer automatic counting to this phone' : 'Count steps automatically on this phone'}</h2>
          <p>Counts steps without location. You can still edit the total anytime.</p>
        </div>

        <div class="move-setup-details">
          <div class="move-setup-item">
            <strong>Method: ${modeName}</strong>
            <p class="small muted">${
              softwareMode
                ? 'Uses your phone’s accelerometer in the background. Expect slightly higher battery use than a hardware step counter.'
                : 'Uses your phone’s low-power hardware step counter with minimal battery impact and no wake lock.'
            }</p>
          </div>

          ${
            hasManualToday
              ? html`<div class="move-setup-callout" data-testid="setup-keep-existing">
                  <strong>Keep ${Act.formatSteps(todaySteps)} and count from now</strong>
                  <p class="small muted">Today’s existing total stays intact. Counting starts from a fresh baseline now and never adds earlier steps since reboot.</p>
                </div>`
              : ''
          }

          ${
            transferring
              ? html`<div class="move-setup-callout" data-testid="setup-transfer-preview">
                  <strong>Transferring from ${prevSource?.deviceLabel || 'another Android phone'}</strong>
                  <p class="small muted">Steps already counted today on the previous phone are frozen and kept. Only this phone will count new steps from now on.</p>
                </div>`
              : ''
          }

          <div class="move-setup-perms">
            <div class="move-setup-perm-row">
              <div>
                <strong>Physical activity</strong>
                <div class="small muted">${arGranted ? 'Allowed — ready to read the step sensor.' : 'Required to count steps on this phone (no location permission).'}</div>
              </div>
              <span class="rem-badge ${arGranted ? 'rem-badge-ok' : 'rem-badge-muted'}">${arGranted ? 'Allowed' : 'Required'}</span>
            </div>
            <div class="move-setup-perm-row">
              <div>
                <strong>Notifications <span class="muted small">(separate)</span></strong>
                <div class="small muted">${notifGranted ? 'Allowed — ongoing status and Pause/Resume controls will appear.' : 'Optional — lets Android show the step count notification with quick Pause/Resume controls.'}</div>
              </div>
              ${
                notifGranted
                  ? html`<span class="rem-badge rem-badge-ok">Allowed</span>`
                  : html`<button type="button" class="btn btn-sm" id="setup-allow-notif" ${busy ? 'disabled' : ''}>Allow</button>`
              }
            </div>
          </div>

          ${step === 'error' && errorMsg ? html`<div class="move-setup-error" role="alert">${errorMsg}</div>` : ''}
        </div>

        <div class="steps-modal-foot">
          <button type="button" class="btn btn-sm" id="setup-cancel" ${busy ? 'disabled' : ''}>Cancel</button>
          <button type="button" class="btn primary" id="setup-enable-btn" ${busy ? 'disabled' : ''}>
            ${ico('check')} ${
              busy
                ? 'Starting…'
                : hasManualToday
                  ? `Keep ${Act.formatSteps(todaySteps)} and count from now`
                  : transferring
                    ? 'Transfer & start counting'
                    : 'Start counting'
            }
          </button>
        </div>
      </div>`,
    );

    wireClose();
    /** @type {HTMLElement} */ (document.getElementById('setup-cancel')).onclick = () =>
      closeStampModal({ cancelled: true });

    const notifBtn = document.getElementById('setup-allow-notif');
    if (notifBtn) {
      notifBtn.onclick = async () => {
        if (busy) return;
        busy = true;
        render();
        try {
          await Pedometer.requestNotificationPermission();
          perms = await Pedometer.getPermissionsStatus();
        } finally {
          busy = false;
          render();
        }
      };
    }

    /** @type {HTMLElement} */ (document.getElementById('setup-enable-btn')).onclick = async () => {
      if (busy) return;
      busy = true;
      step = 'intro';
      errorMsg = '';
      render();
      try {
        if (perms.activityRecognition !== 'granted') {
          const arRes = await Pedometer.requestActivityPermission();
          perms = await Pedometer.getPermissionsStatus();
          if (!arRes?.granted && perms.activityRecognition !== 'granted') {
            busy = false;
            step = 'denied';
            render();
            return;
          }
        }

        const res = await activateCountingOnThisPhone({ mode: caps.recommendedMode });
        if (!res.ok || !res.running) {
          busy = false;
          if (res.reason === 'permission_denied') {
            step = 'denied';
          } else {
            step = 'error';
            errorMsg = 'Could not confirm that step counting started. You can retry or keep logging manually.';
          }
          render();
          return;
        }

        toast('Automatic step counting started');
        closeStampModal({ cancelled: false });
        if (onComplete) onComplete();
      } catch (err) {
        busy = false;
        step = 'error';
        errorMsg = `Could not start counting: ${err?.message || 'unexpected error'}`;
        render();
      }
    };
  };

  modal.onclick = (ev) => {
    if (ev.target === modal && !busy) closeStampModal({ cancelled: true });
  };

  render();
}
