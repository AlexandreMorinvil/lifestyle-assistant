// @ts-check
// Sleep objectives (#/settings/sleep/objectives): the ideal, goal and critical thresholds of each metric.
import * as S from '../../../shared/stats.js';
import { saveSettings } from '../../core/data.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { METRICS } from './metrics.js';

const TIERED = [
  ['sleepHours', 'Sleep per night (hours)', 'number', 0.25],
  ['bedtime', 'Bedtime', 'time'],
  ['wake', 'Wake-up time', 'time'],
  ['outOfBed', 'Time to get out of bed (min)', 'number', 1],
  ['screenInBed', 'Screen in bed (min)', 'number', 5],
];

export function renderGoals() {
  const { objectives: o } = state.settings;
  const naps = S.napOptions(state.settings);
  setHtml(
    main,
    html`
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
  </div>
  <div class="page-head"><h1>${ico('target')} Objectives</h1></div>
  <form id="goals">
    <section class="card">
      <h3>Nightly objectives</h3>
      <p class="muted small">Each day is scored from these thresholds: reaching <b class="t-ideal">ideal</b> = 100 pts, <b class="t-goal">goal</b> = 75 pts, <b class="t-critical">critical</b> or worse = 0 pts.</p>
      <div class="scroll-x"><table class="table goals-table"><thead><tr><th>Objective</th><th class="t-ideal">Ideal</th><th class="t-goal">Goal</th><th class="t-critical">Critical</th><th>Weight in score</th></tr></thead><tbody>
      ${TIERED.map(
        ([k, label, type, step]) => html`<tr><td>${METRICS[k].icon} ${label}</td>
        ${['ideal', 'goal', 'critical'].map((t) => html`<td><input type="${type}" ${step ? html`step="${step}"` : ''} name="${k}.${t}" value="${o[k]?.[t] ?? ''}" required></td>`)}
        <td class="muted">${S.SCORE_WEIGHTS[k]}%</td></tr>`,
      )}
      </tbody></table></div>
    </section>

    <section class="card">
      <h3>Sleep debt</h3>
      <label>Sleep needed per night (hours)<input type="number" step="0.25" min="0" name="sleepNeed" value="${o.sleepNeed ?? 7}"></label>
    </section>

    <section class="card">
      <h3>Naps</h3>
      <p class="muted small">A nap is added to that day's sleep duration when the night is logged.</p>
      <label class="rem-toggle">
        <input type="checkbox" role="switch" class="rem-switch-input" name="naps.inScore" ${naps.inScore ? 'checked' : ''}>
        <span class="rem-switch" aria-hidden="true"></span>
        <strong>Count naps in the sleep score</strong>
      </label>
      <p class="muted small">Off: the score rates the night's duration alone.</p>
      <label class="rem-toggle">
        <input type="checkbox" role="switch" class="rem-switch-input" name="naps.withoutNight" ${naps.withoutNight ? 'checked' : ''}>
        <span class="rem-switch" aria-hidden="true"></span>
        <strong>Count a nap on a day without a logged night</strong>
      </label>
      <p class="muted small">Off: a day with a nap but no bedtime or wake time counts as a day without sleep data.</p>
    </section>

    <div class="actions sticky"><button type="button" class="btn" id="reset">Reset objectives to defaults</button><button class="btn primary big">${ico('save')} Save objectives</button></div>
  </form>`,
  );

  const form = /** @type {HTMLFormElement} */ (document.getElementById('goals'));
  /** @type {HTMLElement} */ (document.getElementById('reset')).onclick = async () => {
    if (!confirm('Reset all sleep objectives to their default values?')) return;
    // Only drop the sleep objectives; Activity and archived settings are preserved.
    const resetPatch = Object.fromEntries(Object.keys(S.DEFAULT_SLEEP_OBJECTIVES).map((k) => [k, null]));
    await saveSettings({ objectives: resetPatch });
    toast('Objectives reset');
    renderGoals();
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const num = (k) => (f.get(k) === '' || f.get(k) == null ? null : Number(f.get(k)));
    // Only patch sleep objectives so settings of removed features are preserved.
    const objectivesPatch = {};
    for (const [k, , type] of TIERED) {
      objectivesPatch[k] = Object.fromEntries(
        ['ideal', 'goal', 'critical'].map((t) => [t, type === 'time' ? f.get(`${k}.${t}`) : num(`${k}.${t}`)]),
      );
    }
    objectivesPatch.sleepNeed = num('sleepNeed');
    objectivesPatch.naps = { inScore: f.get('naps.inScore') != null, withoutNight: f.get('naps.withoutNight') != null };
    try {
      await saveSettings({ objectives: objectivesPatch });
      toast('Objectives saved');
    } catch (err) {
      toast(`Could not save: ${err.message}`, 'error');
    }
  };
}
