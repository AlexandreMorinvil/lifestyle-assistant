// @ts-check
// The 12-month sleep score heatmap and its legend (dashboard and home summary).
import * as S from '../../../shared/stats.js';
import { heatmap } from '../../charts.js';
import { dashboardHash, entries } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { state } from '../../core/state.js';
import { html } from '../../core/dom.js';

export const SLEEP_HEATMAP_LEGEND = html`<span class="legend"><i class="hm-0"></i>&lt;25 <i class="hm-1"></i>25+ <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+ <i class="hm-5"></i>100</span>`;

/**
 * Draws the sleep score of the 365 days up to `endDate`; a click opens that day on the dashboard.
 * @param {HTMLElement | null} container Nothing is drawn when it is missing.
 * @param {{ endDate?: string, selectedKey?: string | null }} [options]
 */
export function renderSleepHeatmap(container, { endDate = todayKey(), selectedKey = null } = {}) {
  if (!container) return;
  const e = entries();
  const hmKeys = S.dateRange(S.addDays(endDate, -364), endDate);
  heatmap(container, {
    keys: hmKeys,
    values: Object.fromEntries(
      hmKeys.map((k) => [k, S.hasSleepData(e[k]) ? (S.dayScore(e, k, state.settings)?.score ?? -1) : null]),
    ),
    label: (v) => (v === -1 ? 'Logged (no score)' : html`Score: <b>${v}</b>`),
    selectedKey,
    onClick: (k) => {
      location.hash = dashboardHash(k);
    },
  });
}
