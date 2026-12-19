// @ts-check
// The "at a glance" breakdown of one night, shown on the dashboard, the log and the guided fill.
import * as S from '../../../shared/stats.js';
import { ring } from '../../charts.js';
import { entries } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { html } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { GLANCE_ORDER, METRICS, STATUS_TEXT, objectiveText, scoreColor } from './metrics.js';

/** @typedef {import('../../../shared/types.js').Tier} Tier */

function scoreLabel(s, hasData = true) {
  if (s == null) return hasData ? 'Partial log' : 'Not logged yet';
  if (s >= 100) return 'Perfect night';
  if (s >= 85) return 'Ideal sleep';
  if (s >= 70) return 'On goal';
  if (s >= 50) return 'Below goal';
  if (s >= 25) return 'Needs attention';
  return 'Rough night';
}

export function glance(key, all = entries()) {
  const prevKey = S.addDays(key, -1);
  const prev = all[prevKey] || {};
  const e = all[key] || {};
  const m = S.nightMetrics(all, key, S.napOptions(state.settings));
  const o = state.settings.objectives;
  const s = S.dayScore(all, key, state.settings);
  const loggedCount = GLANCE_ORDER.filter((k) => m[k] != null).length;
  const isToday = key === todayKey();
  const nightHint = isToday ? 'last night' : 'night before';
  const hasNap = /** @type {number} */ (S.napMinutes(e)) > 0; // null when not logged: not > 0
  const glanceHints = {
    bedtime: nightHint,
    screenInBed: nightHint,
    sleepHours: `${isToday ? 'last night' : 'overnight'}${hasNap ? ' + nap' : ''}`,
  };

  const tags = [];
  if (e.disrupted != null) {
    const lost =
      e.disrupted && /** @type {number} */ (e.disruptedMin) > 0
        ? ` (−${Math.round(/** @type {number} */ (e.disruptedMin))}m)`
        : '';
    tags.push(
      html`<span class="pill ${e.disrupted ? 'pill-off' : 'pill-on'}">${e.disrupted ? html`${ico('alert')} Disrupted night${lost}` : html`${ico('checkCircle')} Undisturbed night`}</span>`,
    );
  }
  const napMin = /** @type {number} */ (S.napMinutes(e)); // null when not logged: not > 0
  if (napMin > 0) {
    tags.push(html`<span class="pill">${ico('moon')} Nap ${Math.round(napMin)} min</span>`);
  }

  const rows = GLANCE_ORDER.map((metric) => {
    const def = METRICS[metric];
    const t = /** @type {Tier} */ (S.tiers(o, metric));
    const val = m[metric];
    const st = S.tierStatus(val, t);
    const goalOp = t.lowerIsBetter ? '≤' : '≥';
    const subParts = [];
    if (glanceHints[metric]) subParts.push(glanceHints[metric]);
    subParts.push(`goal ${goalOp} ${def.fmt(t.goal)}`);
    const isPendingScreen = metric === 'screenInBed' && val == null && Boolean(prev.screenInBedPending);
    return html`<div class="glance-row ${st ? `st-${st}` : 'st-none'}" title="${objectiveText(metric)}">
      <span class="glance-ico">${def.icon}</span>
      <div class="glance-info">
        <span class="glance-name">${def.label}</span>
        <span class="glance-sub">${subParts.join(' · ')}</span>
      </div>
      <div class="glance-right">
        <b class="glance-val">${val == null ? '—' : def.fmt(val)}</b>
        <span class="glance-badge${isPendingScreen ? ' is-pending' : ''}">${st ? STATUS_TEXT[st] : isPendingScreen ? 'To fill' : 'No data'}</span>
      </div>
    </div>`;
  });

  const notes = [prev.screenNote, e.sleepNote].filter(Boolean);
  const hasAnyGlanceData = loggedCount > 0 || tags.length > 0 || notes.length > 0 || Boolean(prev.screenInBedPending);

  return html`
    <div class="glance-hero">
      <div class="glance-ring">${ring((s?.score ?? 0) / 100, { size: 76, stroke: 7, label: s?.score ?? '—', sub: 'score', color: scoreColor(s?.score) })}</div>
      <div class="glance-summary">
        <div class="glance-headline" style="color:${scoreColor(s?.score)}">${scoreLabel(s?.score, hasAnyGlanceData)}</div>
        <div class="glance-meta muted small">${loggedCount === GLANCE_ORDER.length ? `All ${GLANCE_ORDER.length} metrics logged` : `${loggedCount} of ${GLANCE_ORDER.length} metrics logged`}</div>
        ${tags.length ? html`<div class="glance-tags">${tags}</div>` : ''}
      </div>
    </div>
    <div class="glance-list">${rows}</div>
    ${notes.length ? html`<div class="glance-notes">${ico('edit')} <span>${notes.join(' · ')}</span></div>` : ''}`;
}
