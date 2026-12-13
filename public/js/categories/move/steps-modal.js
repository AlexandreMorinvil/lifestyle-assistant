// @ts-check
// The steps dialog: log, change or clear one day's steps, opened from the overview and #/move/log/<date>.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { entries, saveEntries } from '../../core/data.js';
import { isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { html, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { syncModalScrollLock } from '../../ui/modal.js';
import { progressBar } from '../../ui/progress.js';
import { closeStampModal } from '../../ui/stamp-modal.js';
import { toast } from '../../ui/toast.js';
import { activityLevelColor } from './metrics.js';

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
  state.activeStampModal = { el: modal, onCancel: null };
  syncModalScrollLock();

  const renderModal = () => {
    const obj = Act.activityObjectives(state.settings);
    const currentSteps = Act.daySteps(entries(), activeKey);
    const isToday = activeKey === today;
    const isYesterday = activeKey === S.addDays(today, -1);
    const dateLabel = isToday ? 'Today' : isYesterday ? 'Yesterday' : shortDate(activeKey);
    const prevKey = S.addDays(activeKey, -1);
    const nextKey = S.addDays(activeKey, 1);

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
        <form id="steps-quick-form" class="stamp-custom-form" autocomplete="off">
          <div class="stamp-custom-row">
            <input type="number" id="steps-quick-input" min="0" step="1" inputmode="numeric" value="${currentSteps != null ? Math.round(currentSteps) : ''}" placeholder="e.g. ${obj.dailyGoal}" required>
            <button type="submit" class="btn primary">${ico('check')} Save</button>
          </div>
        </form>
        <div id="steps-modal-preview" class="steps-modal-preview"></div>
        <div class="steps-modal-group">
          <span class="small muted">Quick add</span>
          <div class="stamp-duration-grid steps-add-grid">
            ${[500, 1000, 2500, 5000].map((d) => html`<button type="button" class="stamp-dur-btn" data-add="${d}">+${d.toLocaleString()}</button>`)}
          </div>
        </div>
        <div class="steps-modal-group">
          <span class="small muted">Quick set</span>
          <div class="stamp-duration-grid">
            ${presets.map((p) => html`<button type="button" class="stamp-dur-btn" data-set="${p}">${p.toLocaleString()}</button>`)}
          </div>
        </div>
        <div class="steps-modal-foot">
          ${currentSteps != null ? html`<button type="button" class="btn danger btn-sm" id="steps-modal-clear">Clear day</button>` : html`<span class="small muted">Rest days stay quiet — never marked as failures.</span>`}
          <button type="button" class="btn btn-sm" id="steps-modal-cancel">Close</button>
        </div>
      </div>`,
    );

    const input = /** @type {HTMLInputElement} */ (document.getElementById('steps-quick-input'));
    const previewEl = /** @type {HTMLElement} */ (document.getElementById('steps-modal-preview'));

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
    };

    const commitSteps = async (valOrNull) => {
      if (busy) return;
      busy = true;
      modal.querySelectorAll('button, input').forEach((/** @type {HTMLButtonElement | HTMLInputElement} */ n) => {
        n.disabled = true;
      });
      try {
        const nextEntry = Act.mergeActivityLog(entries(), activeKey, { steps: valOrNull });
        await saveEntries({ [activeKey]: nextEntry });
        toast(valOrNull == null ? `Cleared steps for ${dateLabel}` : `Saved ${Act.formatSteps(valOrNull)} steps`);
        closeStampModal({ cancelled: false });
        if (onSaved) onSaved(activeKey);
      } catch (err) {
        busy = false;
        modal.querySelectorAll('button, input').forEach((/** @type {HTMLButtonElement | HTMLInputElement} */ n) => {
          n.disabled = false;
        });
        toast(`Could not save: ${err.message}`, 'error');
      }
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
    const clearBtn = document.getElementById('steps-modal-clear');
    if (clearBtn) clearBtn.onclick = () => commitSteps(null);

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
