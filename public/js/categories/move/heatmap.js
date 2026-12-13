// @ts-check
// The 12-month daily steps heatmap and the activity level legend (home summary, overview and calendar).
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { heatmap } from '../../charts.js';
import { activityOverviewHash, entries } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { state } from '../../core/state.js';
import { html } from '../../core/dom.js';

export const ACTIVITY_HEATMAP_LEGEND = html`<span class="legend"><i class="act-hm-0"></i>Sedentary <i class="act-hm-1"></i>Light <i class="act-hm-2"></i>Moderate <i class="act-hm-3"></i>Goal <i class="act-hm-4"></i>Peak</span>`;

/** @param {number | null} level */
const activityHeatClass = (level) => (level == null ? 'hm-empty' : `act-hm-${Math.max(0, Math.min(4, level))}`);

/**
 * Draws the steps of the 365 days up to `endDate`, coloured by activity level; a click opens that day on the overview.
 * @param {HTMLElement | null} container Nothing is drawn when it is missing.
 * @param {{ endDate?: string, selectedKey?: string | null }} [options]
 */
export function renderActivityHeatmap(container, { endDate = todayKey(), selectedKey = null } = {}) {
  if (!container) return;
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const hmKeys = S.dateRange(S.addDays(endDate, -364), endDate);
  heatmap(container, {
    keys: hmKeys,
    values: Object.fromEntries(hmKeys.map((k) => [k, Act.stepIntensityLevel(Act.daySteps(e, k), obj)])),
    classFor: activityHeatClass,
    label: (level, k) => {
      const st = Act.daySteps(e, k);
      const status = Act.stepStatus(st, obj);
      const dist = obj.showDistance && st != null ? ` · ~${Act.formatDistance(st, obj)}` : '';
      return html`<b>${Act.formatSteps(st)}</b> steps${dist}${status ? html`<br><span class="tt-muted">${Act.STEP_STATUS_LABELS[status]}</span>` : ''}`;
    },
    selectedKey,
    onClick: (k) => {
      location.hash = activityOverviewHash(k);
    },
  });
}
