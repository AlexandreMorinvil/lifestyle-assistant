// @ts-check
// The dashboard's weekly objectives card: one bar per metric with a marker per day, and the day tooltip.
import * as S from '../../../shared/stats.js';
import { entries } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { html } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { progressBar } from '../../ui/progress.js';
import { CHIP_ORDER, METRICS, STATUS_COLOR, objectiveText, scoreColor, scoreStatus } from './metrics.js';

/** @typedef {import('../../../shared/types.js').Tier} Tier */
/** @typedef {import('../../core/dom.js').SafeHtml} SafeHtml */

/**
 * One row of the weekly objectives card: the metric, its weekly value against its target, and a progress bar.
 * @param {{ icon: SafeHtml, label: string, value: string, target: string, progress: number, color: string,
 *   status: string | null, check?: SafeHtml | '', title?: string, markers?: import('../../ui/progress.js').BarMarker[] }} row
 */
function weekRow({ icon, label, value, target, progress, color, status, check, title, markers = [] }) {
  return html`<div class="week-row ${status ? `st-${status}` : 'st-none'}"${title ? html` title="${title}"` : ''}>
    <span class="week-ico">${icon}</span>
    <div class="week-body">
      <div class="week-top">
        <span class="week-name">${label}</span>
        <span class="week-val"><b>${value}</b><span class="week-target"> / ${target}</span>${check || ''}</span>
      </div>
      ${progressBar(progress, color, markers)}
    </div>
  </div>`;
}

function metricBarState(val, t) {
  const st = S.tierStatus(val, t);
  const sc = S.tierScore(val, t);
  const progress = sc == null ? 0 : Math.max(0.04, sc / 100);
  const status = sc != null && sc < 25 ? 'severe' : st;
  const color = status ? STATUS_COLOR[status] : 'var(--accent)';
  return { st, sc, progress, status, color };
}

export function dayMarkerTooltip(key, activeMetric, all = entries(), viewDate = todayKey()) {
  const e = all[key] || {};
  const m = S.dayMetrics(all, key, S.napOptions(state.settings));
  const o = state.settings.objectives;
  const sc = S.dayScore(all, key, state.settings)?.score ?? null;
  const today = todayKey();
  const rel =
    key === today
      ? ' · Today'
      : key === S.addDays(today, -1)
        ? ' · Yesterday'
        : viewDate !== today && key === viewDate
          ? ' · Selected day'
          : '';

  const metricRows = CHIP_ORDER.map((metric) => {
    const def = METRICS[metric];
    const val = m[metric];
    const dotColor = val == null ? 'rgba(255,255,255,.28)' : metricBarState(val, S.tiers(o, metric)).color;
    const active = metric === activeMetric ? ' is-active' : '';
    return html`<div class="tt-row${active}">
      <span class="tt-label"><span class="dot" style="background:${dotColor}"></span>${def.label}</span>
      <b>${val == null ? '—' : def.fmt(val)}</b>
    </div>`;
  });

  const tags = [];
  if (e.disrupted === true) {
    const lost =
      /** @type {number} */ (e.disruptedMin) > 0 ? ` (−${Math.round(/** @type {number} */ (e.disruptedMin))}m)` : '';
    tags.push(html`<span class="tt-tag tt-tag-bad">Disrupted${lost}</span>`);
  }
  const napMin = /** @type {number} */ (S.napMinutes(e)); // null when not logged: not > 0
  if (napMin > 0) tags.push(html`<span class="tt-tag">Nap ${Math.round(napMin)}m</span>`);

  const notes = [e.sleepNote, e.screenNote].filter(Boolean);
  const scoreHtml =
    sc == null
      ? html`<span class="tt-score tt-muted">No score</span>`
      : html`<span class="tt-score${activeMetric === 'score' ? ' is-active' : ''}" style="color:${scoreColor(sc)}">${Math.round(sc)}<small>/100</small></span>`;

  return html`<div class="tt-day">
    <div class="tt-head"><span class="tt-date">${shortDate(key)}<span class="tt-rel">${rel}</span></span>${scoreHtml}</div>
    <div class="tt-list">${metricRows}</div>
    ${tags.length ? html`<div class="tt-tags">${tags}</div>` : ''}
    ${notes.length ? html`<div class="tt-notes">${notes.join(' · ')}</div>` : ''}
    <div class="tt-hint">${key === viewDate ? 'Currently viewing this day' : 'Click to view day'}</div>
  </div>`;
}

export function weeklyObjectives(week, weekKeys, e = entries()) {
  const o = state.settings.objectives;
  const daily = weekKeys.map((k) => ({
    key: k,
    label: shortDate(k),
    metrics: S.dayMetrics(e, k, S.napOptions(state.settings)),
    score: S.dayScore(e, k, state.settings)?.score ?? null,
  }));

  const rows = CHIP_ORDER.map((metric) => {
    const def = METRICS[metric];
    const t = /** @type {Tier} */ (S.tiers(o, metric));
    const val = week[metric];
    const { st, progress, status, color } = metricBarState(val, t);
    const met = st === 'ideal' || st === 'goal';
    const goalText = `${t.lowerIsBetter ? '≤ ' : '≥ '}${def.fmt(t.goal)}`;
    const check = met ? html` <span class="t-${st}">${ico('check')}</span>` : '';
    const markers = daily
      .filter((d) => d.metrics[metric] != null)
      .map((d) => {
        const v = d.metrics[metric];
        const m = metricBarState(v, t);
        return { key: d.key, metric, progress: m.progress, color: m.color, title: `${d.label}: ${def.fmt(v)}` };
      });
    return weekRow({
      icon: def.icon,
      label: `Avg ${def.label.toLowerCase()}`,
      value: val == null ? '—' : def.fmt(val),
      target: goalText,
      progress,
      color,
      status,
      check,
      title: objectiveText(metric),
      markers,
    });
  });

  if (week.score != null) {
    const scoreProgress = (s) => Math.max(0.04, Math.min(1, s / 70));
    const scoreP = scoreProgress(week.score);
    const scoreCheckClass = week.score >= 100 ? 't-perfect' : 't-ideal';
    const scoreMarkers = daily
      .filter((d) => d.score != null)
      .map((d) => ({
        key: d.key,
        metric: 'score',
        progress: scoreProgress(d.score),
        color: scoreColor(d.score),
        title: `${d.label}: ${Math.round(d.score)} / 100`,
      }));
    rows.push(
      weekRow({
        icon: ico('star'),
        label: 'Avg sleep score',
        value: String(Math.round(week.score)),
        target: '70',
        progress: scoreP,
        color: scoreColor(week.score),
        status: scoreStatus(week.score),
        check: week.score >= 70 ? html` <span class="${scoreCheckClass}">${ico('check')}</span>` : '',
        markers: scoreMarkers,
      }),
    );
  }

  const disruptedLogged = weekKeys.some((k) => e[k]?.disrupted != null);
  const napMin = weekKeys.reduce((sum, k) => sum + (S.napMinutes(e[k]) || 0), 0);
  const pills = [];
  if (disruptedLogged) {
    pills.push(
      week.disruptedNights
        ? html`<span class="pill pill-off">${ico('alert')} ${week.disruptedNights} disrupted ${week.disruptedNights === 1 ? 'night' : 'nights'}</span>`
        : html`<span class="pill pill-on">${ico('checkCircle')} No disrupted nights</span>`,
    );
  }
  if (napMin > 0) {
    pills.push(html`<span class="pill">${ico('moon')} Naps ${Math.round(napMin)} min</span>`);
  }

  return html`<div class="week-list">${rows}</div>${pills.length ? html`<div class="glance-extra">${pills}</div>` : ''}`;
}
