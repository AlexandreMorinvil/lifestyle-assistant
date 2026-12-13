// @ts-check
// The steps dialog: log, change or clear one day's steps, opened from the overview and #/move/log/<date>.
// Supports measured/tracked days ("Phone counted X...", Use phone count, live incoming-step stability,
// and tracked-day clear confirmation) while keeping manual-only days fast and unchanged.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { computeMeasuredSteps, computePublicSteps } from '../../../shared/move-reconcile.js';
import * as Pedometer from '../../pedometer-bridge.js';
import { clearMoveDay, entries, moveDay, onMoveLiveUpdate, saveEntries, saveMoveCorrection } from '../../core/data.js';
import { isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { html, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { syncModalScrollLock } from '../../ui/modal.js';
import { progressBar } from '../../ui/progress.js';
import { closeStampModal } from '../../ui/stamp-modal.js';
import { toast } from '../../ui/toast.js';
import { activityLevelColor } from './metrics.js';
import { getPedometerState, refreshPedometerState } from './pedometer-state.js';

/** @typedef {import('../../core/dom.js').DataElement} DataElement */

/**
 * Lightweight inline Steps Editor Modal used from Today's Progress, the Mon–Sun week strip,
 * and the Monthly Calendar — eliminates the need for a separate Log page.
 * @param {{ key?: string | null, onSaved?: (key: string) => void }} options Without a valid past `key`, today.
 */
export function openStepsModal({ key, onSaved }) {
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
  /** @type {(() => void) | null} */
  let unsubLive = null;

  const cleanupLive = () => {
    if (unsubLive) {
      unsubLive();
      unsubLive = null;
    }
  };

  state.activeStampModal = { el: modal, onCancel: null, onCleanup: cleanupLive };
  syncModalScrollLock();

  const renderModal = () => {
    cleanupLive();
    const obj = Act.activityObjectives(state.settings);
    const currentSteps = Act.daySteps(entries(), activeKey);
    const initialDay = moveDay(activeKey);
    const initialMeasured = computeMeasuredSteps(initialDay);
    const ped = getPedometerState();
    const isToday = activeKey === today;
    const isYesterday = activeKey === S.addDays(today, -1);
    const dateLabel = isToday ? 'Today' : isYesterday ? 'Yesterday' : shortDate(activeKey);
    const prevKey = S.addDays(activeKey, -1);
    const nextKey = S.addDays(activeKey, 1);

    const isMeasuredDay = Boolean(initialDay && initialMeasured > 0);
    const isTrackedDay =
      isMeasuredDay ||
      Boolean(initialDay && initialDay.sourceEpoch > 0 && !initialDay.clearedAt) ||
      (isToday && ped.supported && ped.status.enabled);

    let latestDay = initialDay;
    let latestMeasured = initialMeasured;
    let confirmingClear = false;

    const presets = [
      ...new Set([3000, 5000, obj.dailyGoal, ...(obj.stretchGoal ? [obj.stretchGoal] : []), 12000, 15000]),
    ]
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

    setHtml(
      modal,
      html`
      <div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <div class="steps-modal-date-nav">
            <button type="button" class="btn btn-sm" id="steps-modal-prev" title="Previous day" aria-label="Previous day">←</button>
            <span class="stamp-time-pill">${ico('footprints')} ${dateLabel}</span>
            <button type="button" class="btn btn-sm" id="steps-modal-next" title="Next day" aria-label="Next day" ${nextKey > today ? 'disabled' : ''}>→</button>
          </div>
          <button type="button" class="stamp-modal-close" id="stamp-modal-close" aria-label="Close">${ico('x')}</button>
        </div>
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${currentSteps != null ? `Steps for ${dateLabel}` : `Log steps for ${dateLabel}`}</h2>
          <p>${longDate(activeKey)}</p>
        </div>
        ${
          isMeasuredDay
            ? html`<div id="steps-modal-measured-note" class="steps-modal-measured" data-testid="steps-modal-measured-note"></div>`
            : ''
        }
        <div id="steps-modal-live-notice" class="steps-modal-live-notice" hidden></div>
        <form id="steps-quick-form" class="stamp-custom-form" autocomplete="off">
          <div class="stamp-custom-row">
            <input type="number" id="steps-quick-input" min="0" step="1" inputmode="numeric" value="${currentSteps != null ? Math.round(currentSteps) : ''}" placeholder="e.g. ${obj.dailyGoal}" required>
            <button type="submit" class="btn primary">${ico('check')} Save</button>
          </div>
        </form>
        ${
          isMeasuredDay && initialDay && initialDay.adjustment !== 0
            ? html`<div class="steps-modal-phone-row">
                <button type="button" class="btn btn-sm" id="steps-modal-use-phone" data-testid="steps-modal-use-phone">
                  Use phone count (${Act.formatSteps(initialMeasured)})
                </button>
                <span class="small muted">Removes manual adjustment (${initialDay.adjustment > 0 ? `+${Act.formatSteps(initialDay.adjustment)}` : `−${Act.formatSteps(Math.abs(initialDay.adjustment))}`}).</span>
              </div>`
            : ''
        }
        <div id="steps-modal-preview" class="steps-modal-preview"></div>
        <div class="steps-modal-group">
          <span class="small muted">Quick add</span>
          <div class="stamp-duration-grid">
            ${[500, 1000, 2500, 5000].map((d) => html`<button type="button" class="stamp-dur-btn" data-add="${d}">+${d.toLocaleString()}</button>`)}
          </div>
        </div>
        <div class="steps-modal-group">
          <span class="small muted">Quick set</span>
          <div class="stamp-duration-grid">
            ${presets.map((p) => html`<button type="button" class="stamp-dur-btn" data-set="${p}">${p.toLocaleString()}</button>`)}
          </div>
        </div>
        <div id="steps-modal-clear-confirm" class="steps-modal-clear-confirm" hidden></div>
        <div class="steps-modal-foot">
          ${currentSteps != null || isMeasuredDay ? html`<button type="button" class="btn danger btn-sm" id="steps-modal-clear">Clear day</button>` : html`<span class="small muted">Rest days stay quiet — never marked as failures.</span>`}
          <button type="button" class="btn btn-sm" id="steps-modal-cancel">Close</button>
        </div>
      </div>`,
    );

    const input = /** @type {HTMLInputElement} */ (document.getElementById('steps-quick-input'));
    const previewEl = /** @type {HTMLElement} */ (document.getElementById('steps-modal-preview'));
    const measuredNoteEl = document.getElementById('steps-modal-measured-note');
    const liveNoticeEl = document.getElementById('steps-modal-live-notice');
    const clearConfirmEl = document.getElementById('steps-modal-clear-confirm');

    const updateMeasuredNote = () => {
      if (!measuredNoteEl) return;
      const raw = input.value.trim();
      const val = raw === '' ? null : Number(raw);
      const valid = val != null && Number.isFinite(val) && val >= 0;
      const targetStr = valid ? Act.formatSteps(Math.round(val)) : Act.formatSteps(currentSteps ?? latestMeasured);
      const dayPhrase = isToday ? "today's" : "this day's";
      const futureSentence = isToday ? ' Future steps still count.' : '';
      setHtml(
        measuredNoteEl,
        html`<span>Phone counted <b>${Act.formatSteps(latestMeasured)}</b>. Set ${dayPhrase} total to <b>${targetStr}</b>.${futureSentence}</span>`,
      );
    };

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
      setHtml(
        previewEl,
        html`
        <div class="steps-modal-preview-top">
          <span>${valid ? html`<b>${pct}%</b> of ${Act.formatSteps(obj.dailyGoal)} goal${dist}` : html`Daily goal: <b>${Act.formatSteps(obj.dailyGoal)}</b>${obj.stretchGoal ? ` · Peak: ${Act.formatSteps(obj.stretchGoal)}` : ''}`}</span>
          <span class="small muted">${status ? Act.STEP_STATUS_LABELS[status] : 'Not logged'}</span>
        </div>
        ${progressBar(barPct, activityLevelColor(lvl))}`,
      );
      updateMeasuredNote();
    };

    // Keep typed input stable if live steps arrive while editing; show a clear notice with the new count.
    unsubLive = onMoveLiveUpdate((event) => {
      if (!event.changedDates?.includes(activeKey)) return;
      const freshDay = moveDay(activeKey);
      const freshMeasured = computeMeasuredSteps(freshDay);
      if (freshMeasured === latestMeasured && freshDay?.editRev === latestDay?.editRev) return;
      latestDay = freshDay;
      latestMeasured = freshMeasured;
      const freshPublic = computePublicSteps(freshDay);
      const usePhoneBtn = document.getElementById('steps-modal-use-phone');
      if (usePhoneBtn) {
        usePhoneBtn.textContent = `Use phone count (${Act.formatSteps(latestMeasured)})`;
      }
      updateMeasuredNote();
      if (liveNoticeEl) {
        liveNoticeEl.hidden = false;
        setHtml(
          liveNoticeEl,
          html`
            <div class="steps-modal-live-row">
              <span>New steps arrived — phone now counted <b>${Act.formatSteps(latestMeasured)}</b>${freshPublic != null ? ` (total ${Act.formatSteps(freshPublic)})` : ''}. Your typed number was kept.</span>
              ${freshPublic != null ? html`<button type="button" class="btn btn-sm" id="steps-modal-pull-latest">Use ${Act.formatSteps(freshPublic)}</button>` : ''}
            </div>
          `,
        );
        const pullBtn = document.getElementById('steps-modal-pull-latest');
        if (pullBtn && freshPublic != null) {
          pullBtn.onclick = () => {
            input.value = String(freshPublic);
            updateLivePreview();
            input.focus();
          };
        }
      }
    });

    const setDisabledAll = (disabled) => {
      modal.querySelectorAll('button, input').forEach((/** @type {HTMLButtonElement | HTMLInputElement} */ n) => {
        n.disabled = disabled;
      });
    };

    const commitSteps = async (valOrNull, { resetAdjustment = false } = {}) => {
      if (busy) return;
      busy = true;
      setDisabledAll(true);
      try {
        if (valOrNull == null) {
          if (isTrackedDay && latestDay) {
            const nextGen = (latestDay.generation || 0) + 1;
            await clearMoveDay({
              dateKey: activeKey,
              generation: latestDay.generation,
              baseEditRev: latestDay.editRev,
            });
            if (Pedometer.isPedometerSupported()) {
              await Pedometer.mirrorDayClear({ dateKey: activeKey, generation: nextGen }).catch(() => {});
              await refreshPedometerState().catch(() => {});
            }
          } else {
            const nextEntry = Act.mergeActivityLog(entries(), activeKey, { steps: null });
            await saveEntries({ [activeKey]: nextEntry });
            if (isToday && ped.supported && ped.status.enabled) {
              await Pedometer.mirrorDayClear({ dateKey: activeKey, generation: 1 }).catch(() => {});
              await refreshPedometerState().catch(() => {});
            }
          }
          toast(`Cleared steps for ${dateLabel}`);
        } else if (resetAdjustment && latestDay) {
          await saveMoveCorrection({
            dateKey: activeKey,
            resetAdjustment: true,
            generation: latestDay.generation,
            sourceEpoch: latestDay.sourceEpoch,
            baseEditRev: latestDay.editRev,
          });
          toast(`Using phone count (${Act.formatSteps(latestMeasured)} steps)`);
        } else if (latestDay && (latestMeasured > 0 || (latestDay.sourceEpoch > 0 && !latestDay.clearedAt))) {
          await saveMoveCorrection({
            dateKey: activeKey,
            desiredSteps: valOrNull,
            observedMeasured: latestMeasured,
            generation: latestDay.generation,
            sourceEpoch: latestDay.sourceEpoch,
            baseEditRev: latestDay.editRev,
          });
          toast(`Saved ${Act.formatSteps(valOrNull)} steps`);
        } else {
          const nextEntry = Act.mergeActivityLog(entries(), activeKey, { steps: valOrNull });
          await saveEntries({ [activeKey]: nextEntry });
          toast(`Saved ${Act.formatSteps(valOrNull)} steps`);
        }

        closeStampModal({ cancelled: false });
        if (onSaved) onSaved(activeKey);
      } catch (err) {
        busy = false;
        setDisabledAll(false);
        toast(`Could not save: ${err.message}`, 'error');
      }
    };

    const renderClearConfirm = () => {
      if (!clearConfirmEl) return;
      clearConfirmEl.hidden = !confirmingClear;
      if (!confirmingClear) return;
      const pauseNote =
        isToday && ped.supported && ped.status.enabled
          ? ' Automatic counting will pause for today until you tap Resume from now.'
          : '';
      setHtml(
        clearConfirmEl,
        html`
          <div class="steps-modal-clear-box" data-testid="steps-clear-confirm-box">
            <strong>Clear ${dateLabel.toLowerCase()}’s steps?</strong>
            <p class="small muted">This removes the day’s tracked step detail and makes the day blank (unlike logging 0).${pauseNote}</p>
            <div class="row">
              <button type="button" class="btn danger btn-sm" id="steps-modal-clear-confirm-btn">Clear day</button>
              <button type="button" class="btn btn-sm" id="steps-modal-set-zero">Set to 0 instead</button>
              <button type="button" class="btn btn-sm" id="steps-modal-clear-cancel">Cancel</button>
            </div>
          </div>
        `,
      );
      /** @type {HTMLElement} */ (document.getElementById('steps-modal-clear-confirm-btn')).onclick = () =>
        commitSteps(null);
      /** @type {HTMLElement} */ (document.getElementById('steps-modal-set-zero')).onclick = () => commitSteps(0);
      /** @type {HTMLElement} */ (document.getElementById('steps-modal-clear-cancel')).onclick = () => {
        confirmingClear = false;
        renderClearConfirm();
      };
    };

    /** @type {HTMLElement} */ (document.getElementById('stamp-modal-close')).onclick = () =>
      closeStampModal({ cancelled: true });
    /** @type {HTMLElement} */ (document.getElementById('steps-modal-cancel')).onclick = () =>
      closeStampModal({ cancelled: true });
    /** @type {HTMLElement} */ (document.getElementById('steps-modal-prev')).onclick = () => {
      activeKey = prevKey;
      renderModal();
    };
    /** @type {HTMLElement} */ (document.getElementById('steps-modal-next')).onclick = () => {
      if (nextKey <= today) {
        activeKey = nextKey;
        renderModal();
      }
    };

    const usePhoneBtn = document.getElementById('steps-modal-use-phone');
    if (usePhoneBtn) {
      usePhoneBtn.onclick = () => commitSteps(latestMeasured, { resetAdjustment: true });
    }

    const clearBtn = document.getElementById('steps-modal-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        if (isTrackedDay) {
          confirmingClear = true;
          renderClearConfirm();
        } else {
          commitSteps(null);
        }
      };
    }

    /** @type {HTMLElement} */ (document.getElementById('steps-quick-form')).onsubmit = (ev) => {
      ev.preventDefault();
      const raw = input.value.trim();
      const val = Number(raw);
      if (raw === '' || !Number.isFinite(val) || val < 0) {
        input.focus();
        return;
      }
      commitSteps(Math.round(val));
    };
    modal.querySelectorAll('[data-add]').forEach((/** @type {DataElement} */ btn) => {
      btn.onclick = () => {
        const cur = Number(input.value) || 0;
        input.value = String(Math.max(0, Math.round(cur + Number(btn.dataset.add))));
        updateLivePreview();
        input.focus();
      };
    });
    modal.querySelectorAll('[data-set]').forEach((/** @type {DataElement} */ btn) => {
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
