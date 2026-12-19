// @ts-check
// Sleep history (#/history): every logged night in a searchable table.
import * as S from '../../../shared/stats.js';
import { dashboardHash, entries } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { scoreColor } from './metrics.js';

export function renderHistory() {
  const e = entries();
  const o = state.settings.objectives;
  const today = todayKey();
  const keys = S.nightLogKeys(e).reverse();
  const naps = S.napOptions(state.settings);
  const tierClass = (metric, val) => {
    const st = S.tierStatus(val, S.tiers(o, metric));
    return st ? `t-${st}` : '';
  };

  setHtml(
    main,
    html`<div class="page-head"><h1>${ico('history')} History</h1><input id="q" type="search" placeholder="Search notes or dates…"></div>
    <p class="muted">${keys.length} logged ${keys.length === 1 ? 'night' : 'nights'} (previous night's bedtime &amp; screen through that morning's wake-up). Click a row to view that day on the dashboard.</p>
    <div class="card scroll-x"><table class="table history" id="hist"></table></div>`,
  );

  const draw = (q = '') => {
    const ql = q.trim().toLowerCase();
    const rows = keys.filter((k) => {
      if (!ql) return true;
      const prev = e[S.addDays(k, -1)] || {};
      const x = e[k] || {};
      return (
        k.includes(ql) ||
        shortDate(k).toLowerCase().includes(ql) ||
        [prev.screenNote, x.sleepNote].join(' ').toLowerCase().includes(ql)
      );
    });
    setHtml(
      /** @type {HTMLElement} */ (document.getElementById('hist')),
      html`<thead><tr><th>Date</th><th>Score</th><th>Bedtime</th><th>Screen</th><th>Sleep</th><th>Wake</th><th>Out of bed</th><th>Disrupted</th><th>Nap</th><th>Notes</th></tr></thead><tbody>
    ${
      rows.length
        ? rows.map((k) => {
            const prevKey = S.addDays(k, -1);
            const prev = e[prevKey] || {};
            const x = e[k] || {};
            const m = S.nightMetrics(e, k, naps);
            const s = S.dayScore(e, k, state.settings)?.score;
            const napMin = S.napMinutes(x);
            const note = [prev.screenNote, x.sleepNote].filter(Boolean).join(' · ');
            const isTonight = k > today;
            const editKey = isTonight ? today : k;
            const oobCls = tierClass('outOfBed', m.outOfBed);
            const oobCell = x.outOfBed
              ? html`${x.outOfBed}${m.outOfBed != null ? html` <small class="${oobCls || 'muted'}">(${Math.round(m.outOfBed)}m)</small>` : ''}`
              : '—';
            const screenCell =
              m.screenInBed === 0
                ? html`<span title="0 min">✓</span>`
                : m.screenInBed != null
                  ? `${Math.round(m.screenInBed)}m`
                  : '—';
            const disruptedCell =
              x.disrupted === true
                ? html`<span class="t-critical">Yes${/** @type {number} */ (x.disruptedMin) > 0 ? ` (−${Math.round(/** @type {number} */ (x.disruptedMin))}m)` : ''}</span>`
                : x.disrupted === false
                  ? html`<span class="t-ideal">No</span>`
                  : '—';
            const napCell =
              napMin == null ? '—' : napMin === 0 ? html`<span class="muted">0m</span>` : `${Math.round(napMin)}m`;
            return html`<tr data-k="${editKey}"><td>${shortDate(k)} <small class="muted">${k.slice(0, 4)}</small>${isTonight ? html` <span class="pill">Tonight</span>` : ''}</td><td><b style="color:${scoreColor(s)}">${s ?? '—'}</b></td>
        <td class="${tierClass('bedtime', m.bedtime)}">${S.formatBedtime(m.bedtime)}</td>
        <td class="${tierClass('screenInBed', m.screenInBed)}">${screenCell}</td>
        <td class="${tierClass('sleepHours', m.sleepHours)}" title="${m.sleepHours != null && /** @type {number} */ (napMin) > 0 ? `Includes ${Math.round(/** @type {number} */ (napMin))}m nap` : ''}">${S.formatHours(m.sleepHours)}</td>
        <td class="${tierClass('wake', m.wake)}">${x.wake || '—'}</td>
        <td>${oobCell}</td>
        <td>${disruptedCell}</td>
        <td>${napCell}</td>
        <td class="note">${note}</td></tr>`;
          })
        : html`<tr><td colspan="10" class="muted">Nothing found.</td></tr>`
    }</tbody>`,
    );
  };
  draw();
  /** @type {HTMLInputElement} */ (document.getElementById('q')).oninput = (ev) =>
    draw(/** @type {HTMLInputElement} */ (ev.target).value);
  /** @type {HTMLElement} */ (document.getElementById('hist')).onclick = (ev) => {
    const tr = /** @type {HTMLElement | null} */ (/** @type {Element} */ (ev.target).closest('tr[data-k]'));
    if (tr) location.hash = dashboardHash(tr.dataset.k);
  };
}
