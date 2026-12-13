// @ts-check
// Move goals (#/settings/move): daily, peak and weekly step goals, active days and the distance estimate.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { saveSettings } from '../../core/data.js';
import { esc, main } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { radio } from '../../ui/forms.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';

/** Move goals (#/settings/move), saved to the synced settings. */
export function renderActivityGoals() {
  const obj = Act.activityObjectives(state.settings);
  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('target')} Move goals</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Set positive daily and weekly movement targets — rest days are part of a healthy rhythm, never penalized.</p>

  <form id="act-goals" autocomplete="off">
    <section class="card">
      <h3>${ico('footprints')} Daily movement</h3>
      <div class="act-goals-grid">
        <label>Daily step goal
          <input type="number" name="dailyGoal" min="500" step="500" value="${esc(obj.dailyGoal)}" required>
          <small class="muted">Your everyday baseline for an active day.</small>
        </label>
        <label>Peak step goal <span class="muted small">(optional)</span>
          <input type="number" name="stretchGoal" min="0" step="500" value="${obj.stretchGoal ? esc(obj.stretchGoal) : ''}" placeholder="Leave blank to turn off">
          <small class="muted">Celebrated with a peak badge when exceeded.</small>
        </label>
      </div>
    </section>

    <section class="card">
      <h3>${ico('activity')} Weekly rhythm</h3>
      <div class="act-goals-grid">
        <div>
          <label>Weekly step goal
            <input type="number" name="weeklySteps" id="act-weekly-steps" min="1000" step="1000" value="${esc(obj.weeklySteps)}" required>
          </label>
          <div class="act-inline-hint">
            <small class="muted">Lets you balance busy days and rest days.</small>
            <button type="button" class="btn btn-sm" id="act-sync-7x">Set to 7 × daily</button>
          </div>
        </div>
        <div class="field">
          <span>Active days per week</span>
          <div class="seg act-days-picker">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => radio('activeDaysPerWeek', String(n), String(n), obj.activeDaysPerWeek === n)).join('')}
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
          <input type="number" name="strideCm" min="30" max="150" step="1" value="${esc(obj.strideCm)}">
          <small class="muted">Typical adult stride is ~72–78 cm.</small>
        </label>
      </div>
    </section>

    <section class="card act-roadmap-card">
      <h3>${ico('sparkles')} Built to grow with Move</h3>
      <p class="small muted" style="margin:0">Future additions planned for this category:</p>
      <ul class="act-roadmap-list">
        <li><b>Workouts &amp; active sessions:</b> quick "+ Log workout" flow and weekly workout targets alongside steps.</li>
        <li><b>Android Health Connect sync:</b> automatic daily step import managed via <a href="#/settings/android/permissions">Android permissions</a>.</li>
      </ul>
    </section>

    <div class="actions sticky">
      <button type="button" class="btn" id="reset">Reset to defaults</button>
      <button type="submit" class="btn primary big">${ico('save')} Save goals</button>
    </div>
  </form>`;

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
      toast('Move goals saved');
      renderActivityGoals();
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}
