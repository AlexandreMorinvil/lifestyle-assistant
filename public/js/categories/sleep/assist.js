// @ts-check
// The guided ("assisted") fill (#/assist): one question at a time, then a review and save.
import * as A from '../../../shared/assisted.js';
import * as S from '../../../shared/stats.js';
import { dashboardHash, entries, saveEntries } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { glance } from './glance.js';

function formatBlockSummaryRows(part, values) {
  if (part === 'night') {
    return [
      { label: 'Went to sleep', value: values.bedtime ? S.formatBedtime(S.bedtimeMinutes(values.bedtime)) : '—' },
      {
        label: 'Screen in bed',
        value:
          values.screenInBedMin == null
            ? '—'
            : values.screenInBedMin === 0
              ? 'None (0 min)'
              : `${values.screenInBedMin} min`,
      },
      { label: 'Note', value: values.screenNote || '—' },
    ];
  }
  const disruptedVal =
    values.disrupted === true
      ? `Yes${values.disruptedMin > 0 ? ` (−${values.disruptedMin} min)` : ''}`
      : values.disrupted === false
        ? 'No'
        : '—';
  return [
    { label: 'Woke up', value: values.wake || '—' },
    { label: 'Got out of bed', value: values.outOfBed || '—' },
    { label: 'Night disrupted', value: disruptedVal },
    { label: 'Nap', value: values.napMin == null ? '—' : values.napMin === 0 ? 'None' : `${values.napMin} min` },
    { label: 'Note', value: values.sleepNote || '—' },
  ];
}

export function renderAssist(targetKey) {
  const today = todayKey();
  const validTarget = targetKey && /^\d{4}-\d{2}-\d{2}$/.test(targetKey) && targetKey <= today ? targetKey : null;
  const effectiveKey = validTarget || today;
  const isPastTarget = Boolean(validTarget && validTarget !== today);
  const hour = new Date().getHours();
  const blocks = A.planBlocks(entries(), { today, hour, targetKey: validTarget });

  const excludeKeys = [effectiveKey];
  if (!isPastTarget && hour < 4) excludeKeys.push(S.addDays(today, -1));
  const incompleteRecent = A.findRecentIncompleteDays(entries(), today, { lookbackDays: 5, excludeKeys });

  const recent14 = S.periodSummary(entries(), S.dateRange(S.addDays(today, -13), today), state.settings);
  const avgBed = recent14.bedtime != null ? S.formatMinutes(recent14.bedtime) : null;
  const avgWake = recent14.wake != null ? S.formatMinutes(recent14.wake) : null;
  const goalBed = state.settings.objectives.bedtime?.goal || null;
  const goalWake = state.settings.objectives.wake?.goal || null;

  const badgeText = isPastTarget
    ? `Catch-up · ${shortDate(effectiveKey)}`
    : hour < 4
      ? 'Late-night check-in'
      : hour < 12
        ? 'Morning check-in'
        : hour < 18
          ? 'Afternoon check-in'
          : hour < 21
            ? 'Evening check-in'
            : 'Bedtime check-in';

  const draft = {};
  const expandedBlocks = new Set();
  let stepIndex = 0;

  const getSteps = () => A.buildSteps(entries(), blocks, { draft, expandedBlocks });
  const getValues = (blockId, key, part) => ({
    ...A.blockStatus(entries(), key, part).values,
    ...(draft[blockId] || {}),
  });
  const setField = (blockId, field, value) => {
    draft[blockId] ||= {};
    draft[blockId][field] = value;
    if (field === 'disrupted' && value === false) delete draft[blockId].disruptedMin;
  };
  const hasDraftChanges = () => Object.values(draft).some((p) => p && Object.keys(p).length > 0);

  const uniqueTimeChips = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      if (!item.value || seen.has(item.value)) return false;
      seen.add(item.value);
      return true;
    });
  };

  function renderStep() {
    const steps = getSteps();
    if (stepIndex >= steps.length) stepIndex = steps.length - 1;
    if (stepIndex < 0) stepIndex = 0;
    const step = steps[stepIndex];
    const pct = steps.length > 1 ? Math.round(((stepIndex + 1) / steps.length) * 100) : 100;

    const recentStrip = incompleteRecent.length
      ? `<div class="assist-recent">
          <span class="small muted">Also incomplete:</span>
          ${incompleteRecent
            .map((d) => {
              const lbl = d.key === S.addDays(today, -1) ? 'Yesterday' : shortDate(d.key);
              return `<a class="pill assist-recent-pill" href="#/assist/${d.key}">${esc(lbl)}</a>`;
            })
            .join('')}
        </div>`
      : '';

    let bodyHtml;

    if (step.type === 'confirm') {
      const label = A.blockLabel(step.key, step.part, today, shortDate);
      const vals = getValues(step.blockId, step.key, step.part);
      const rows = formatBlockSummaryRows(step.part, vals);
      bodyHtml = `
        <div class="assist-section-pill">${step.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(label)} <span class="pill pill-on">${ico('check')} Already filled</span></div>
        <h2 class="assist-q">${esc(label)} is already logged. Still accurate?</h2>
        <div class="assist-summary">
          ${rows.map((r) => `<div class="assist-summary-row"><span class="muted">${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}
        </div>
        <div class="assist-nav">
          ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
          <div class="row">
            <button type="button" class="btn" id="a-edit-block">${ico('edit')} Edit</button>
            <button type="button" class="btn primary" id="a-next">${ico('check')} Looks good</button>
          </div>
        </div>`;
    } else if (step.type === 'question') {
      const label = A.blockLabel(step.key, step.part, today, shortDate);
      const info = A.blockStatus(entries(), step.key, step.part);
      const vals = getValues(step.blockId, step.key, step.part);
      const partialNote =
        info.status === 'partial' && !expandedBlocks.has(step.blockId)
          ? `<div class="assist-partial-note">
            <span>Already set: ${esc(info.filled.map((f) => `${f === 'bedtime' ? 'Bedtime' : f === 'screenInBedMin' ? 'Screen' : f === 'wake' ? 'Wake' : f === 'outOfBed' ? 'Out of bed' : f === 'disrupted' ? 'Disrupted' : 'Nap'}`).join(', '))}</span>
            <button type="button" class="assist-link-btn" id="a-expand-partial">Edit all</button>
          </div>`
          : '';

      let qTitle = '';
      let qSub = '';
      let inputHtml = '';

      if (step.field === 'bedtime') {
        qTitle =
          step.key === today
            ? 'Tonight, what time are you going to sleep?'
            : `${label}, what time did you go to sleep?`;
        qSub = 'After midnight is fine (e.g. 00:30 or 01:15).';
        const chips = uniqueTimeChips([
          ...(avgBed ? [{ value: avgBed, label: `Avg ${avgBed}` }] : []),
          ...(goalBed ? [{ value: goalBed, label: `Goal ${goalBed}` }] : []),
          ...['22:30', '23:00', '23:30', '00:00', '00:30', '01:00'].map((t) => ({ value: t, label: t })),
        ]);
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.bedtime)}">
          <div class="assist-chips">${chips.map((c) => `<button type="button" class="assist-chip${vals.bedtime === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'screenInBedMin') {
        const isPendingScreen = Boolean(vals.screenInBedPending && vals.screenInBedMin == null);
        if (isPendingScreen) {
          qTitle = `${label}, how long did you use your phone or screen in bed?`;
          qSub = 'You selected "I don\'t know yet" last night — enter how long you ended up using a screen.';
          inputHtml = `
            <div class="assist-pending-banner">${ico('clock')} Saved to fill in this morning</div>
            <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.screenInBedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
            <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="1" class="assist-input" id="a-input" value="${vals.screenInBedMin ?? ''}" placeholder="0"></label>
            <div class="assist-choices assist-secondary-choice">
              <button type="button" class="assist-choice${vals.screenInBedMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('noScreen')} <span>Actually, no screen (0 min)</span></button>
            </div>`;
        } else {
          qTitle = `${label}, did you use a screen in bed?`;
          qSub = 'Phone, tablet, or laptop in bed before sleeping.';
          inputHtml = `
            <div class="assist-choices">
              <button type="button" class="assist-choice${vals.screenInBedMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('noScreen')} <span>No screen (0 min)</span></button>
            </div>
            <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.screenInBedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
            <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.screenInBedMin ?? ''}" placeholder="0"></label>`;
        }
      } else if (step.field === 'screenNote') {
        qTitle = 'Do you want to add a note?';
        qSub = `Optional note about ${label.toLowerCase()} (bedtime or screen use).`;
        inputHtml = `<input type="text" class="assist-input" id="a-input" value="${esc(vals.screenNote)}" placeholder="e.g. read tablet, fell asleep quickly">`;
      } else if (step.field === 'wake') {
        qTitle = `${label}, at what time did you wake up?`;
        const chips = uniqueTimeChips([
          ...(avgWake ? [{ value: avgWake, label: `Avg ${avgWake}` }] : []),
          ...(goalWake ? [{ value: goalWake, label: `Goal ${goalWake}` }] : []),
          ...['06:30', '07:00', '07:30', '08:00', '08:30', '09:00'].map((t) => ({ value: t, label: t })),
        ]);
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.wake)}">
          <div class="assist-chips">${chips.map((c) => `<button type="button" class="assist-chip${vals.wake === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'outOfBed') {
        qTitle = 'At what time did you actually get out of bed?';
        const wakeTime = vals.wake;
        qSub = wakeTime ? `You woke up at ${wakeTime}.` : '';
        const relChips = wakeTime
          ? [0, 5, 10, 15, 30, 45].map((d) => {
              const t = A.addMinutesToTime(wakeTime, d);
              return { value: t, label: d === 0 ? `Right away (${t})` : `+${d}m (${t})` };
            })
          : ['06:45', '07:15', '07:45', '08:15', '08:45'].map((t) => ({ value: t, label: t }));
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.outOfBed)}">
          <div class="assist-chips">${relChips.map((c) => `<button type="button" class="assist-chip${vals.outOfBed === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'disrupted') {
        qTitle = 'Was your night disrupted?';
        qSub = 'Woken up during the night by noise, light, stress, etc.';
        inputHtml = `
          <div class="assist-choices assist-choices-2">
            <button type="button" class="assist-choice${vals.disrupted === false ? ' active' : ''}" data-bool="false">${ico('checkCircle')} <span>No, slept through</span></button>
            <button type="button" class="assist-choice${vals.disrupted === true ? ' active' : ''}" data-bool="true">${ico('alert')} <span>Yes, disrupted</span></button>
          </div>`;
      } else if (step.field === 'disruptedMin') {
        qTitle = 'About how many minutes of sleep did you lose?';
        qSub = 'Subtracted from your total overnight sleep duration.';
        inputHtml = `
          <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.disruptedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
          <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.disruptedMin ?? ''}" placeholder="0"></label>`;
      } else if (step.field === 'napMin') {
        qTitle = 'Did you take any nap?';
        inputHtml = `
          <div class="assist-choices">
            <button type="button" class="assist-choice${vals.napMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('check')} <span>No nap (0 min)</span></button>
          </div>
          <div class="assist-chips">${[15, 20, 30, 45, 60, 90].map((m) => `<button type="button" class="assist-chip${vals.napMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
          <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.napMin ?? ''}" placeholder="0"></label>`;
      } else if (step.field === 'sleepNote') {
        qTitle = 'Do you have any notes you want to add?';
        qSub = 'Optional note about your sleep or how you felt this morning.';
        inputHtml = `<input type="text" class="assist-input" id="a-input" value="${esc(vals.sleepNote)}" placeholder="e.g. woke up refreshed, noisy outside">`;
      }

      const nextLabel = step.optional ? ((vals[step.field] || '').trim() ? 'Next →' : 'No note →') : 'Next →';

      bodyHtml = `
        <div class="assist-section-pill">${step.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(label)}</div>
        ${partialNote}
        <h2 class="assist-q">${esc(qTitle)}</h2>
        ${qSub ? `<p class="muted assist-sub">${esc(qSub)}</p>` : ''}
        <form id="a-form" autocomplete="off">
          <div class="assist-field-wrap">${inputHtml}</div>
          <div class="assist-nav">
            ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
            <div class="row">
              ${!step.optional ? '<button type="button" class="btn assist-skip" id="a-skip">Skip</button>' : ''}
              <button type="submit" class="btn primary" id="a-next">${nextLabel}</button>
            </div>
          </div>
        </form>`;
    } else {
      // Review & Save
      const touched = A.mergeAssistedDraft(entries(), draft);
      const previewEntries = { ...entries() };
      for (const [k, v] of Object.entries(touched)) {
        if (v) previewEntries[k] = v;
        else delete previewEntries[k];
      }
      const changed = hasDraftChanges();
      const showPreview = blocks.some((b) => b.key === effectiveKey && b.part === 'morning');

      bodyHtml = `
        <div class="assist-section-pill">${ico('checkCircle')} Review &amp; Save</div>
        <h2 class="assist-q">${changed ? 'Ready to save your check-in' : 'Everything is confirmed'}</h2>
        <div class="assist-review-blocks">
          ${blocks
            .map((b) => {
              const blockId = `${b.key}:${b.part}`;
              const lbl = A.blockLabel(b.key, b.part, today, shortDate);
              const vals = getValues(blockId, b.key, b.part);
              const rows = formatBlockSummaryRows(b.part, vals);
              return `<div class="assist-review-block">
              <div class="assist-review-head">
                <h4>${b.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(lbl)}</h4>
                <button type="button" class="btn btn-sm" data-edit-block="${blockId}">${ico('edit')} Edit</button>
              </div>
              <div class="assist-summary">
                ${rows.map((r) => `<div class="assist-summary-row"><span class="muted">${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}
              </div>
            </div>`;
            })
            .join('')}
        </div>
        ${showPreview ? `<div class="assist-preview-wrap"><h4>Live sleep score preview</h4>${glance(effectiveKey, previewEntries)}</div>` : ''}
        <div class="assist-nav">
          ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
          <button type="button" class="btn primary big" id="a-save">${changed ? `${ico('save')} Save check-in` : `${ico('check')} Done`}</button>
        </div>`;
    }

    main.innerHTML = `
      <div class="assist-wrap">
        <div class="assist-top">
          <a class="btn btn-sm" href="${dashboardHash(effectiveKey)}">← ${isPastTarget ? shortDate(effectiveKey) : 'Dashboard'}</a>
          <span class="pill">${ico('sparkles')} ${esc(badgeText)}</span>
          <a class="btn btn-sm" href="#/log/${effectiveKey}">Full form</a>
        </div>
        ${recentStrip}
        <div class="card assist-card">
          <div class="assist-progress-head">
            <span class="small muted">Step ${stepIndex + 1} of ${steps.length}</span>
            <span class="small muted">${pct}%</span>
          </div>
          <div class="bar assist-bar"><div style="width:${pct}%;background:var(--accent)"></div></div>
          <div class="assist-body">${bodyHtml}</div>
        </div>
      </div>`;

    // Wire common Back button
    const backBtn = document.getElementById('a-back');
    if (backBtn)
      backBtn.onclick = () => {
        stepIndex--;
        renderStep();
      };

    if (step.type === 'confirm') {
      /** @type {HTMLElement} */ (document.getElementById('a-next')).onclick = () => {
        stepIndex++;
        renderStep();
      };
      /** @type {HTMLElement} */ (document.getElementById('a-edit-block')).onclick = () => {
        expandedBlocks.add(step.blockId);
        renderStep();
      };
      return;
    }

    if (step.type === 'question') {
      const form = /** @type {HTMLFormElement} */ (document.getElementById('a-form'));
      const input = /** @type {HTMLInputElement | null} */ (document.getElementById('a-input'));
      const nextBtn = /** @type {HTMLElement} */ (document.getElementById('a-next'));

      const expandPartial = document.getElementById('a-expand-partial');
      if (expandPartial) {
        expandPartial.onclick = () => {
          expandedBlocks.add(step.blockId);
          const updated = getSteps();
          const firstIdx = updated.findIndex(
            (/** @type {{ blockId?: string, id: string }} */ s) => s.blockId === step.blockId,
          );
          if (firstIdx >= 0) stepIndex = firstIdx;
          renderStep();
        };
      }

      const commitInputAndAdvance = () => {
        if (input) {
          if (step.field === 'screenInBedMin' || step.field === 'disruptedMin' || step.field === 'napMin') {
            const raw = input.value.trim();
            if (raw !== '' && !Number.isNaN(Number(raw))) setField(step.blockId, step.field, Number(raw));
          } else {
            setField(step.blockId, step.field, input.value.trim());
          }
        }
        stepIndex++;
        renderStep();
      };

      form.onsubmit = (ev) => {
        ev.preventDefault();
        commitInputAndAdvance();
      };

      const skipBtn = document.getElementById('a-skip');
      if (skipBtn)
        skipBtn.onclick = () => {
          stepIndex++;
          renderStep();
        };

      if (input && step.optional) {
        input.addEventListener('input', () => {
          nextBtn.textContent = input.value.trim() ? 'Next →' : 'No note →';
        });
      }

      // Quick chips set value and highlight
      form.querySelectorAll('.assist-chip').forEach((/** @type {HTMLElement} */ btn) => {
        btn.onclick = () => {
          const v = btn.dataset.val;
          if (input) input.value = /** @type {string} */ (v);
          if (step.field === 'screenInBedMin' || step.field === 'disruptedMin' || step.field === 'napMin') {
            setField(step.blockId, step.field, Number(v));
          } else {
            setField(step.blockId, step.field, v);
          }
          form.querySelectorAll('.assist-chip, .assist-choice').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
        };
      });

      // 1-tap quick-advance choices (e.g. No screen, No nap)
      form.querySelectorAll('[data-quick-advance]').forEach((/** @type {HTMLElement} */ btn) => {
        btn.onclick = () => {
          setField(step.blockId, step.field, Number(btn.dataset.quickAdvance));
          stepIndex++;
          renderStep();
        };
      });

      // Boolean choices (Disrupted: No / Yes)
      form.querySelectorAll('[data-bool]').forEach((/** @type {HTMLElement} */ btn) => {
        btn.onclick = () => {
          setField(step.blockId, step.field, btn.dataset.bool === 'true');
          stepIndex++;
          renderStep();
        };
      });

      if (input && input.type === 'text') input.focus();
      return;
    }

    // Review step handlers
    main.querySelectorAll('[data-edit-block]').forEach((/** @type {HTMLElement} */ btn) => {
      btn.onclick = () => {
        const blockId = btn.dataset.editBlock;
        expandedBlocks.add(blockId);
        const updated = getSteps();
        const idx = updated.findIndex((/** @type {{ blockId?: string, id: string }} */ s) => s.blockId === blockId);
        if (idx >= 0) stepIndex = idx;
        renderStep();
      };
    });

    /** @type {HTMLElement} */ (document.getElementById('a-save')).onclick = async () => {
      if (!hasDraftChanges()) {
        toast('All up to date!');
        location.hash = dashboardHash(effectiveKey);
        return;
      }
      const touched = A.mergeAssistedDraft(entries(), draft);
      try {
        await saveEntries(touched);
      } catch (err) {
        return toast(`Could not save: ${esc(err.message)}`, 'error');
      }
      toast('Saved!');
      location.hash = dashboardHash(effectiveKey);
    };
  }

  renderStep();
}
