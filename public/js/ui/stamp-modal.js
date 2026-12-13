// @ts-check
// The bedtime "stamp" dialog (defer, screen-in-bed questions) and the confirmation shown after a quick log.
import * as A from '../../shared/assisted.js';
import { html, joinHtml, setHtml } from '../core/dom.js';
import { state } from '../core/state.js';
import { ico } from './icons.js';
import { syncModalScrollLock } from './modal.js';
import { toast } from './toast.js';

export function closeStampConfirm() {
  if (!state.activeStampConfirm) return;
  const { el, hideTimer, removeTimer } = state.activeStampConfirm;
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  state.activeStampConfirm = null;
  el.remove();
}

/**
 * Shows the "registered" card for a quick stamp, which hides itself after `durationMs` or on click.
 * @param {{ mode: string, time: string, detailHtml?: import('../core/dom.js').Markup, durationMs?: number }} options
 *   `mode` is `wake`, `outOfBed` or `sleep`; a `detailHtml` string is shown as text.
 */
export function showStampConfirm({ mode, time, detailHtml = '', durationMs = 1800 }) {
  closeStampConfirm();
  const meta =
    mode === 'wake'
      ? { icon: 'sun', title: 'Wake-up registered', sub: "You're all set — good morning!" }
      : mode === 'outOfBed'
        ? { icon: 'outOfBed', title: 'Out of bed registered', sub: "You're all set — have a great day!" }
        : { icon: 'moonStars', title: 'Bedtime registered', sub: "You're all set — sleep well!" };

  const detail = html`${detailHtml}`;
  const el = document.createElement('div');
  el.id = 'stamp-confirm';
  el.className = 'stamp-confirm';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.setProperty('--confirm-duration', `${durationMs}ms`);
  setHtml(
    el,
    html`
    <div class="stamp-confirm-card stamp-confirm-${mode}">
      <div class="stamp-confirm-badge">
        ${ico(meta.icon)}
        <span class="stamp-confirm-check" aria-hidden="true">${ico('check')}</span>
      </div>
      <h2 class="stamp-confirm-title">${meta.title}</h2>
      <div class="stamp-confirm-time">${time}</div>
      ${detail.markup ? html`<div class="stamp-confirm-detail">${detail}</div>` : ''}
      <p class="stamp-confirm-sub">${meta.sub}</p>
      <div class="stamp-confirm-timer" aria-hidden="true"><span></span></div>
    </div>`,
  );
  document.body.appendChild(el);

  const dismiss = () => {
    if (!state.activeStampConfirm || state.activeStampConfirm.el !== el) return;
    clearTimeout(state.activeStampConfirm.hideTimer);
    el.classList.remove('show');
    el.classList.add('hide');
    state.activeStampConfirm.removeTimer = setTimeout(() => {
      if (state.activeStampConfirm?.el === el) state.activeStampConfirm = null;
      el.remove();
    }, 260);
  };

  el.onclick = dismiss;
  const hideTimer = setTimeout(dismiss, durationMs);
  state.activeStampConfirm = { el, hideTimer, removeTimer: null };
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
}

/** @param {{ cancelled?: boolean }} [options] `cancelled` calls the dialog's onCancel. */
export function closeStampModal({ cancelled = true } = {}) {
  if (!state.activeStampModal) return;
  const { el, onCancel, onCleanup } = state.activeStampModal;
  state.activeStampModal = null;
  el.remove();
  syncModalScrollLock();
  if (onCleanup) onCleanup();
  if (cancelled && onCancel) onCancel();
}

/**
 * @typedef {object} SleepScreenAnswer
 * @property {string} time The bedtime to log (HH:MM), `time` plus any deferral.
 * @property {number} delayMin
 * @property {number | null} screenInBedMin
 * @property {boolean} screenInBedPending True when the user will answer tomorrow.
 */

/**
 * The fields a screen-in-bed answer saves with the bedtime, or null when the question was skipped.
 * @param {Pick<SleepScreenAnswer, 'screenInBedMin' | 'screenInBedPending'>} answer
 * @returns {{ screenInBedMin: number } | { screenInBedPending: true } | null}
 */
export function sleepScreenFields({ screenInBedMin, screenInBedPending }) {
  return screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
}

/**
 * The detail line of a bedtime confirmation, such as "In 10 min · Screen: 30 min".
 * @param {number} delayMin Minutes between the stamp and the logged bedtime.
 * @param {Record<string, any> | null} fields The fields saved with the bedtime (see `sleepScreenFields`).
 * @returns {import('../core/dom.js').SafeHtml}
 */
export function bedtimeConfirmDetail(delayMin, fields) {
  const parts = [];
  if (delayMin > 0) parts.push(html`${ico('clock')} In ${delayMin} min`);
  if (fields?.screenInBedMin === 0) parts.push(html`${ico('noScreen')} No screen in bed`);
  else if (fields?.screenInBedMin > 0) parts.push(html`${ico('screen')} Screen: ${fields?.screenInBedMin} min`);
  else if (fields?.screenInBedPending) parts.push(html`${ico('screen')} Screen time: ask tomorrow`);
  return joinHtml(parts, ' · ');
}

/**
 * Asks, after a bedtime stamp, whether a screen was used in bed (and optionally first how long until sleep).
 * @param {object} options
 * @param {string} options.time The stamp time (HH:MM).
 * @param {boolean} [options.startWithDefer] Start with the "in how many minutes" question.
 * @param {(answer: SleepScreenAnswer) => Promise<boolean | void> | boolean | void} options.onComplete
 *   Saves the answer; returning `false` keeps the dialog open.
 * @param {() => void} [options.onCancel]
 */
export function openSleepScreenModal({ time, startWithDefer = false, onComplete, onCancel }) {
  closeStampModal({ cancelled: false });
  const modal = document.createElement('div');
  modal.id = 'stamp-modal';
  modal.className = 'stamp-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'stamp-modal-title');
  document.body.appendChild(modal);

  let step = startWithDefer ? 'defer' : 'choice';
  let delayMin = 0;
  let selectedTime = time;
  let busy = false;
  state.activeStampModal = { el: modal, onCancel };
  syncModalScrollLock();

  /** @param {{ screenInBedMin?: number | null, screenInBedPending?: boolean }} [answer] */
  const submitAnswer = async ({ screenInBedMin = null, screenInBedPending = false } = {}) => {
    if (busy) return;
    busy = true;
    /** @type {NodeListOf<HTMLButtonElement | HTMLInputElement>} */ (modal.querySelectorAll('button, input')).forEach(
      (n) => {
        n.disabled = true;
      },
    );
    try {
      const ok = await onComplete({
        time: selectedTime,
        delayMin,
        screenInBedMin,
        screenInBedPending,
      });
      if (ok !== false) {
        closeStampModal({ cancelled: false });
      } else {
        busy = false;
        /** @type {NodeListOf<HTMLButtonElement | HTMLInputElement>} */ (
          modal.querySelectorAll('button, input')
        ).forEach((n) => {
          n.disabled = false;
        });
      }
    } catch (err) {
      busy = false;
      /** @type {NodeListOf<HTMLButtonElement | HTMLInputElement>} */ (modal.querySelectorAll('button, input')).forEach(
        (n) => {
          n.disabled = false;
        },
      );
      toast(`Could not save: ${err.message}`, 'error');
    }
  };

  const render = () => {
    const isDeferred = delayMin > 0;
    const pillHtml =
      step === 'defer'
        ? html`${ico('clock')} Deferred bedtime · Now ${time}`
        : html`${ico('moonStars')} Bedtime · ${selectedTime}${isDeferred ? ` (+${delayMin}m)` : ''}`;

    let bodyHtml;
    if (step === 'defer') {
      const deferChoices = [5, 10, 15].map((m) => {
        const target = A.addMinutesToTime(time, m) || time;
        return html`<button type="button" class="stamp-defer-btn" data-delay="${m}"><strong>+${m} min</strong><small>at ${target}</small></button>`;
      });
      bodyHtml = html`
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">In how many minutes are you going to sleep?</h2>
          <p>Your bedtime will be registered automatically for that time.</p>
        </div>
        <div class="stamp-defer-grid">${deferChoices}</div>
        <button type="button" class="stamp-now-btn" id="stamp-defer-now">
          <span class="stamp-now-btn-main">${ico('moonStars')} I am going to sleep right now</span>
          <span class="stamp-now-btn-time">at ${time}</span>
        </button>`;
    } else if (step === 'choice') {
      bodyHtml = html`
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${isDeferred ? 'Will you use a screen in bed?' : 'Did you use a screen in bed?'}</h2>
          <p>Phone, tablet, or laptop before going to sleep.</p>
        </div>
        <div class="stamp-yn-grid">
          <button type="button" class="stamp-yn-btn stamp-yn-no" id="stamp-ans-no">
            <span class="stamp-yn-ico">${ico('noScreen')}</span>
            <span><strong>No</strong><br><small>No screen · 0 min</small></span>
          </button>
          <button type="button" class="stamp-yn-btn stamp-yn-yes" id="stamp-ans-yes">
            <span class="stamp-yn-ico">${ico('screen')}</span>
            <span><strong>Yes</strong><br><small>Set duration</small></span>
          </button>
        </div>
        <div class="stamp-modal-foot${startWithDefer ? '' : ' is-single'}">
          ${startWithDefer ? html`<button type="button" class="stamp-foot-link" id="stamp-back">← Back</button>` : ''}
          <button type="button" class="stamp-foot-link" id="stamp-skip">Skip — just log bedtime</button>
        </div>`;
    } else {
      bodyHtml = html`
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${isDeferred ? 'How long will you use a screen?' : 'How long did you use a screen?'}</h2>
          <p>Tap a duration, enter exact minutes, or decide tomorrow morning.</p>
        </div>
        <div class="stamp-duration-grid">
          ${[15, 30, 45, 60, 90, 120].map((m) => html`<button type="button" class="stamp-dur-btn" data-min="${m}">${m} min</button>`)}
        </div>
        <form id="stamp-custom-form" class="stamp-custom-form" autocomplete="off">
          <label for="stamp-custom-min">Or enter exact minutes</label>
          <div class="stamp-custom-row">
            <input type="number" id="stamp-custom-min" min="0" step="1" inputmode="numeric" placeholder="e.g. 25" required>
            <button type="submit" class="btn primary">${ico('check')} Confirm</button>
          </div>
        </form>
        <button type="button" class="stamp-idk-btn" id="stamp-idk">
          ${ico('clock')}
          <span class="stamp-idk-text">
            <span>I don't know yet</span>
            <small>Ask me tomorrow morning</small>
          </span>
        </button>
        <div class="stamp-modal-foot">
          <button type="button" class="stamp-foot-link" id="stamp-back">← Back</button>
          <button type="button" class="stamp-foot-link" id="stamp-skip">Skip — just log bedtime</button>
        </div>`;
    }

    setHtml(
      modal,
      html`
      <div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <span class="stamp-time-pill">${pillHtml}</span>
          <button type="button" class="stamp-modal-close" id="stamp-modal-close" aria-label="Cancel">${ico('x')}</button>
        </div>
        ${bodyHtml}
      </div>`,
    );

    /** @type {HTMLElement} */ (document.getElementById('stamp-modal-close')).onclick = () =>
      closeStampModal({ cancelled: true });
    const skipBtn = document.getElementById('stamp-skip');
    if (skipBtn) skipBtn.onclick = () => submitAnswer({ screenInBedMin: null, screenInBedPending: false });

    if (step === 'defer') {
      /** @type {NodeListOf<HTMLElement>} */ (modal.querySelectorAll('.stamp-defer-btn')).forEach((btn) => {
        btn.onclick = () => {
          delayMin = Number(btn.dataset.delay);
          selectedTime = A.addMinutesToTime(time, delayMin) || time;
          step = 'choice';
          render();
        };
      });
      /** @type {HTMLElement} */ (document.getElementById('stamp-defer-now')).onclick = () => {
        delayMin = 0;
        selectedTime = time;
        step = 'choice';
        render();
      };
    } else if (step === 'choice') {
      const backBtn = document.getElementById('stamp-back');
      if (backBtn) {
        backBtn.onclick = () => {
          step = 'defer';
          render();
        };
      }
      /** @type {HTMLElement} */ (document.getElementById('stamp-ans-no')).onclick = () =>
        submitAnswer({ screenInBedMin: 0, screenInBedPending: false });
      /** @type {HTMLElement} */ (document.getElementById('stamp-ans-yes')).onclick = () => {
        step = 'duration';
        render();
      };
    } else {
      /** @type {HTMLElement} */ (document.getElementById('stamp-back')).onclick = () => {
        step = 'choice';
        render();
      };
      /** @type {HTMLElement} */ (document.getElementById('stamp-idk')).onclick = () =>
        submitAnswer({ screenInBedMin: null, screenInBedPending: true });
      /** @type {NodeListOf<HTMLElement>} */ (modal.querySelectorAll('.stamp-dur-btn')).forEach((btn) => {
        btn.onclick = () => submitAnswer({ screenInBedMin: Number(btn.dataset.min), screenInBedPending: false });
      });
      const customForm = /** @type {HTMLFormElement} */ (document.getElementById('stamp-custom-form'));
      const customInput = /** @type {HTMLInputElement} */ (document.getElementById('stamp-custom-min'));
      customForm.onsubmit = (ev) => {
        ev.preventDefault();
        const typed = customInput.value.trim();
        const val = Number(typed);
        if (typed === '' || Number.isNaN(val) || val < 0) {
          customInput.focus();
          return;
        }
        submitAnswer({ screenInBedMin: Math.round(val), screenInBedPending: false });
      };
    }
  };

  modal.onclick = (ev) => {
    if (ev.target === modal && !busy) closeStampModal({ cancelled: true });
  };
  render();
}
