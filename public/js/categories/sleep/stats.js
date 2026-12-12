// @ts-check
// Sleep statistics (#/stats): period summary, charts, weekly summary and the expanded chart dialog.
import * as S from '../../../shared/stats.js';
import { heatmap, hideTooltip, movingAverage, timeChart } from '../../charts.js';
import { dashboardHash, entries, isLogged, loggedKeys } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, collapsibleCardInnerHtml, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { closeChartModal } from '../../ui/modal.js';

/** @typedef {import('../../../shared/types.js').Tier} Tier */
/** @typedef {import('../../core/dom.js').DataElement} DataElement */

/**
 * A chart that can be drawn in its card or expanded into the chart dialog.
 * @typedef {object} ExpandableChart
 * @property {string} title Trusted HTML.
 * @property {string} label Plain text, for labels.
 * @property {'time' | 'heatmap'} kind
 * @property {{ name: string, color: string, line?: boolean, dashed?: boolean }[]} [legend]
 * @property {string} [legendHtml] Trusted HTML, used instead of `legend`.
 * @property {{ id: string, label: string }[]} [metrics] Metric buttons shown in the dialog.
 * @property {string} [activeMetric]
 * @property {(id: string) => void} [onMetricSelect]
 * @property {(el: HTMLElement, height: number, options: { expanded: boolean }) => void} render
 */
import { METRICS, STATUS_COLOR, STATUS_TEXT, objectiveText, scoreColor } from './metrics.js';

/** @type {[string, string][]} */
const RANGES = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['182', '6 months'],
  ['365', '1 year'],
  ['all', 'All time'],
  ['logged', 'Logged period'],
];

const WEEKLY_SUMMARY_METRICS = [
  { id: 'score', label: 'Score' },
  { id: 'sleepHours', label: 'Sleep' },
  { id: 'bedtime', label: 'Bedtime' },
  { id: 'wake', label: 'Wake' },
  { id: 'outOfBed', label: 'Out of bed' },
  { id: 'screenNights', label: 'Screen nights' },
  { id: 'disruptedNights', label: 'Disrupted' },
  { id: 'logged', label: 'Logged' },
];

function rangeKeys(range) {
  const today = todayKey();
  const all = loggedKeys();
  if (!all.length) return S.dateRange(S.addDays(today, -29), today);
  if (range === 'all') return S.dateRange(all[0] < today ? all[0] : today, today);
  if (range === 'logged') return S.dateRange(all[0], /** @type {string} */ (all.at(-1)));
  return S.dateRange(S.addDays(today, -Number(range) + 1), today);
}

/**
 * Opens a chart in the full-page dialog, with range buttons and, for some charts, metric buttons.
 * @param {ExpandableChart} chart
 * @param {object} options
 * @param {string[]} options.keys Date keys of the period shown.
 * @param {[string, string][]} [options.ranges] `[value, label]` of each range button.
 * @param {string} [options.activeRange]
 * @param {(range: string) => void} [options.onRangeSelect] Called with the range picked in the dialog.
 * @param {() => void} [options.onRangeChange] Without `onRangeSelect`: called after the range is stored in
 *   `state.statsRange`.
 */
export function openChartModal(
  chart,
  { keys, ranges = RANGES, activeRange = state.statsRange, onRangeSelect, onRangeChange = renderStats },
) {
  hideTooltip();
  let modal = document.getElementById('chart-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'chart-modal';
    modal.className = 'chart-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
  }
  modal.setAttribute('aria-label', chart.label);
  document.body.classList.add('modal-open');

  const legendHtml =
    chart.legendHtml ||
    (chart.legend
      ? chart.legend
          .map(
            (item) =>
              `<span class="chart-legend-item">${
                item.line
                  ? `<span class="chart-legend-line${item.dashed ? ' is-dashed' : ''}" style="color:${item.color}"></span>`
                  : `<span class="chart-legend-swatch" style="background:${item.color}"></span>`
              }${esc(item.name)}</span>`,
          )
          .join('')
      : '');

  const metricsHtml = chart.metrics?.length
    ? `<div class="seg ranges weekly-metric-pills chart-modal-metrics" role="tablist" aria-label="Weekly metric">${chart.metrics.map((m) => `<button type="button" role="tab" aria-selected="${chart.activeMetric === m.id}" class="${chart.activeMetric === m.id ? 'active' : ''}" data-modal-metric="${m.id}">${esc(m.label)}</button>`).join('')}</div>`
    : '';

  modal.innerHTML = `
    <div class="chart-modal-panel">
      <div class="chart-modal-head">
        <div class="chart-modal-title">
          <h2>${chart.title}</h2>
          <span class="muted small">${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))}</span>
        </div>
        <button type="button" class="btn btn-sm" id="chart-modal-close" aria-label="Close expanded graph">${ico('x')} <span>Close</span></button>
      </div>
      <div class="chart-modal-bar">
        <div class="seg ranges">${ranges.map(([v, l]) => `<button type="button" class="${activeRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
        ${legendHtml ? `<div class="chart-modal-legend">${legendHtml}</div>` : ''}
      </div>
      ${metricsHtml}
      <div class="chart-modal-body${chart.kind === 'heatmap' ? ' is-heatmap' : ''}">
        <div class="chart-modal-canvas" id="chart-modal-canvas"></div>
      </div>
    </div>`;

  modal.onclick = (ev) => {
    if (ev.target === modal) closeChartModal();
  };
  /** @type {HTMLElement} */ (document.getElementById('chart-modal-close')).onclick = closeChartModal;
  modal.querySelectorAll('.ranges button[data-r]').forEach((/** @type {DataElement} */ b) => {
    b.onclick = () => {
      if (onRangeSelect) {
        onRangeSelect(b.dataset.r);
      } else {
        state.statsRange = b.dataset.r;
        onRangeChange();
      }
    };
  });
  if (chart.onMetricSelect) {
    modal.querySelectorAll('[data-modal-metric]').forEach((/** @type {DataElement} */ b) => {
      b.onclick = () => /** @type {(id: string) => void} */ (chart.onMetricSelect)(b.dataset.modalMetric);
    });
  }

  const body = /** @type {HTMLElement} */ (modal.querySelector('.chart-modal-body'));
  const canvas = /** @type {HTMLElement} */ (document.getElementById('chart-modal-canvas'));
  const h = Math.max(300, Math.floor(body.clientHeight));
  chart.render(canvas, h, { expanded: true });
}

export function renderStats() {
  const keys = rangeKeys(state.statsRange);
  const e = entries();
  const o = state.settings.objectives;
  const sum = S.periodSummary(e, keys, state.settings);
  const metrics = keys.map((k) => S.dayMetrics(e, k));
  const col = (f) => metrics.map((m) => m[f]);

  const tile = (metric, value, extra = '') => {
    const def = METRICS[metric];
    const st = S.tierStatus(value, S.tiers(o, metric));
    return `<div class="tile ${st ? `st-${st}` : 'st-none'}" title="${esc(objectiveText(metric))}"><span>${def.icon} ${def.label}</span><b>${value == null ? '—' : def.fmt(value)}</b><small>${st ? STATUS_TEXT[st] : 'no data'}${extra}</small></div>`;
  };

  const tierRefs = (metric, fmt) => {
    const t = /** @type {Tier} */ (S.tiers(o, metric));
    return [
      { y: t.ideal, label: `ideal ${fmt(t.ideal)}`, color: STATUS_COLOR.ideal },
      { y: t.goal, label: `goal ${fmt(t.goal)}`, color: STATUS_COLOR.goal },
      { y: t.critical, label: `critical ${fmt(t.critical)}`, color: STATUS_COLOR.critical },
    ];
  };
  const tierColor = (metric) => (v) => STATUS_COLOR[S.tierStatus(v, S.tiers(o, metric))] || 'var(--muted)';
  const scores = keys.map((k) => S.dayScore(e, k, state.settings)?.score ?? null);
  const nights = keys.map((k) => S.nightSleepHours(e, k));
  const debtSeries = S.sleepDebtSeries(e, keys, o.sleepNeed ?? 7);

  const charts = {
    score: {
      title: `${ico('star')} Daily sleep score`,
      label: 'Daily sleep score',
      kind: 'time',
      legend: [
        { name: 'Score', color: 'var(--accent)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yMax: 100,
          series: [
            { name: 'Score', type: 'bar', values: scores, colorAt: scoreColor, color: 'var(--accent)' },
            {
              name: '7-day avg',
              values: movingAverage(scores),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    sleep: {
      title: `${ico('bed')} Sleep duration <small class="muted">(night starting that day)</small>`,
      label: 'Sleep duration',
      kind: 'time',
      legend: [
        { name: 'Sleep', color: 'var(--ideal)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yFormat: (v) => S.formatHours(v),
          refs: tierRefs('sleepHours', S.formatHours),
          series: [
            { name: 'Sleep', type: 'bar', values: nights, colorAt: tierColor('sleepHours'), color: 'var(--accent)' },
            {
              name: '7-day avg',
              values: movingAverage(nights),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    debt: {
      title: `${ico('battery')} Sleep debt`,
      label: 'Sleep debt',
      kind: 'time',
      legend: [{ name: 'Sleep debt', color: 'var(--critical)', line: true }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMax: 0,
          yFormat: (v) => S.formatHours(v),
          series: [
            {
              name: 'Sleep debt',
              values: debtSeries.map((d) => (d.hours == null && !isLogged(d.key) ? null : d.debt)),
              color: 'var(--critical)',
              connectGaps: true,
            },
          ],
        }),
    },
    bed: {
      title: `${ico('moon')} Bedtime`,
      label: 'Bedtime',
      kind: 'time',
      legend: [
        { name: 'Bedtime', color: 'var(--accent)', line: true },
        { name: '7-day avg', color: 'var(--accent-muted)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          invert: true,
          yFormat: S.formatBedtime,
          refs: tierRefs('bedtime', S.formatBedtime),
          series: [
            { name: 'Bedtime', values: col('bedtime'), color: 'var(--accent)', colorAt: tierColor('bedtime') },
            {
              name: '7-day avg',
              values: movingAverage(col('bedtime')),
              color: 'var(--accent-muted)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    wake: {
      title: `${ico('sunrise')} Wake-up &amp; out of bed`,
      label: 'Wake-up & out of bed',
      kind: 'time',
      legend: [
        { name: 'Woke up', color: 'var(--warning)', line: true },
        { name: 'Out of bed', color: 'var(--muted)', line: true, dashed: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          invert: true,
          yFormat: S.formatMinutes,
          refs: tierRefs('wake', S.formatMinutes),
          series: [
            { name: 'Woke up', values: col('wake'), color: 'var(--warning)', colorAt: tierColor('wake') },
            {
              name: 'Out of bed',
              values: keys.map((k) => S.toMinutes(e[k]?.outOfBed)),
              color: 'var(--muted)',
              dashed: true,
            },
          ],
        }),
    },
    screen: {
      title: `${ico('noScreen')} Screen in bed (min)`,
      label: 'Screen in bed',
      kind: 'time',
      legend: [{ name: 'Screen in bed', color: 'var(--warning)' }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yFormat: (v) => `${Math.round(v)}m`,
          series: [
            {
              name: 'Screen in bed',
              type: 'bar',
              values: col('screenInBed'),
              colorAt: tierColor('screenInBed'),
              color: 'var(--warning)',
            },
          ],
        }),
    },
    hm: {
      title: `${ico('calendar')} Calendar`,
      label: 'Calendar',
      kind: 'heatmap',
      legendHtml:
        '<span class="legend"><i class="hm-0"></i>&lt;25 <i class="hm-1"></i>25+ <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+ <i class="hm-5"></i>100</span>',
      render: (el, _height, { expanded = false } = {}) =>
        heatmap(el, {
          keys,
          fit: expanded,
          values: Object.fromEntries(keys.map((k, i) => [k, isLogged(k) ? (scores[i] ?? -1) : null])),
          label: (v) => (v === -1 ? 'Logged (no score)' : `Score: <b>${v}</b>`),
          onClick: (k) => {
            closeChartModal();
            location.hash = dashboardHash(k);
          },
        }),
    },
  };

  const allWeeks = S.weeklySummaries(e, state.settings, keys[0], /** @type {string} */ (keys.at(-1)));
  const weekKeys = allWeeks.map((w) => w.week);
  const weekTooltip = (k, i) => {
    const w = allWeeks[i];
    return w ? `Week of ${shortDate(k)} (${w.logged}/${w.days} logged)` : `Week of ${shortDate(k)}`;
  };
  const buildWeeklyChart = (metricId) => {
    const meta = WEEKLY_SUMMARY_METRICS.find((m) => m.id === metricId) || WEEKLY_SUMMARY_METRICS[0];
    const id = meta.id;
    const base = {
      title: `${ico('calendar')} Weekly summary · ${meta.label}`,
      label: `Weekly ${meta.label}`,
      kind: 'time',
      metrics: WEEKLY_SUMMARY_METRICS,
      activeMetric: id,
      onMetricSelect: (nextId) => {
        if (nextId === state.weeklySummaryMetric) return;
        state.weeklySummaryMetric = nextId;
        renderWeeklyCard();
        if (state.expandedChart === 'weekly') {
          openChartModal(charts.weekly, { keys });
        }
      },
    };
    if (id === 'sleepHours') {
      return {
        ...base,
        legend: [{ name: 'Avg sleep / night', color: 'var(--ideal)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yFormat: (v) => S.formatHours(v),
            xTooltipFormat: weekTooltip,
            refs: tierRefs('sleepHours', S.formatHours),
            series: [
              {
                name: 'Sleep',
                type: 'bar',
                values: allWeeks.map((w) => w.sleepHours),
                colorAt: tierColor('sleepHours'),
                color: 'var(--ideal)',
              },
            ],
          }),
      };
    }
    if (id === 'bedtime') {
      return {
        ...base,
        legend: [{ name: 'Avg bedtime', color: 'var(--accent)', line: true }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            invert: true,
            yFormat: S.formatBedtime,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('bedtime', S.formatBedtime),
            series: [
              {
                name: 'Bedtime',
                values: allWeeks.map((w) => w.bedtime),
                color: 'var(--accent)',
                colorAt: tierColor('bedtime'),
              },
            ],
          }),
      };
    }
    if (id === 'wake') {
      return {
        ...base,
        legend: [{ name: 'Avg wake-up', color: 'var(--warning)', line: true }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            invert: true,
            yFormat: S.formatMinutes,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('wake', S.formatMinutes),
            series: [
              {
                name: 'Wake-up',
                values: allWeeks.map((w) => w.wake),
                color: 'var(--warning)',
                colorAt: tierColor('wake'),
              },
            ],
          }),
      };
    }
    if (id === 'outOfBed') {
      const fmtMin = (v) => `${Math.round(v)}m`;
      return {
        ...base,
        legend: [{ name: 'Avg out of bed', color: 'var(--accent)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yFormat: fmtMin,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('outOfBed', fmtMin),
            series: [
              {
                name: 'Out of bed',
                type: 'bar',
                values: allWeeks.map((w) => w.outOfBed),
                colorAt: tierColor('outOfBed'),
                color: 'var(--accent)',
              },
            ],
          }),
      };
    }
    if (id === 'screenNights') {
      return {
        ...base,
        legend: [{ name: 'Screen nights / week', color: 'var(--warning)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Screen nights',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.screenNights : null)),
                color: 'var(--warning)',
                colorAt: (v) => (v === 0 ? 'var(--ideal)' : v <= 2 ? 'var(--warning)' : 'var(--critical)'),
              },
            ],
          }),
      };
    }
    if (id === 'disruptedNights') {
      return {
        ...base,
        legend: [{ name: 'Disrupted nights / week', color: 'var(--critical)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Disrupted nights',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.disruptedNights : null)),
                color: 'var(--critical)',
                colorAt: (v) => (v === 0 ? 'var(--ideal)' : v <= 1 ? 'var(--warning)' : 'var(--critical)'),
              },
            ],
          }),
      };
    }
    if (id === 'logged') {
      return {
        ...base,
        legend: [{ name: 'Days logged / week', color: 'var(--accent)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}d`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Logged days',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.logged : null)),
                color: 'var(--accent)',
                colorAt: (v, i) => (allWeeks[i] && v >= allWeeks[i].days ? 'var(--ideal)' : 'var(--accent)'),
              },
            ],
          }),
      };
    }
    return {
      ...base,
      legend: [{ name: 'Avg sleep score', color: 'var(--accent)' }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: weekKeys,
          yMin: 0,
          yMax: 100,
          yFormat: (v) => `${Math.round(v)}`,
          xTooltipFormat: weekTooltip,
          series: [
            {
              name: 'Score',
              type: 'bar',
              values: allWeeks.map((w) => w.score),
              colorAt: scoreColor,
              color: 'var(--accent)',
            },
          ],
        }),
    };
  };

  const lastDebt = debtSeries.filter((d) => d.hours != null).at(-1)?.debt ?? null;
  const loggedWeeksCount = allWeeks.filter((w) => w.logged).length;
  const statsSummaryLine =
    [
      sum.score != null ? `Score <b>${Math.round(sum.score)}</b>` : null,
      sum.sleepHours != null ? `Sleep <b>${S.formatHours(sum.sleepHours)}</b>` : null,
      sum.wake != null ? `Wake <b>${S.formatMinutes(sum.wake)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'No data';

  const chartSummaries = {
    score: sum.score != null ? `avg <b>${Math.round(sum.score)}</b> / 100` : 'No data',
    sleep: sum.sleepHours != null ? `avg <b>${S.formatHours(sum.sleepHours)}</b>` : 'No data',
    debt: lastDebt != null ? `current <b>${lastDebt < 0 ? S.formatHours(lastDebt) : '0h'}</b>` : 'No data',
    bed: sum.bedtime != null ? `avg <b>${S.formatBedtime(sum.bedtime)}</b>` : 'No data',
    wake: sum.wake != null ? `avg <b>${S.formatMinutes(sum.wake)}</b>` : 'No data',
    screen: `${sum.screenNights} ${sum.screenNights === 1 ? 'night' : 'nights'}${sum.screenInBed != null ? ` · avg <b>${Math.round(sum.screenInBed)} min</b>` : ''}`,
    hm: `${sum.logged}/${sum.days} days logged`,
  };

  const chartCard = (id, { tag = 'section', bodyClass = '' } = {}) =>
    collapsibleCard({
      id: `sleep.stats.${id}`,
      tag,
      titleHtml: charts[id].title,
      label: charts[id].label,
      summaryHtml: chartSummaries[id] || '',
      headClass: 'chart-card-head',
      headExtraHtml: `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${esc(charts[id].label)}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: `<div id="c-${id}"${bodyClass ? ` class="${bodyClass}"` : ''}></div>`,
    });

  main.innerHTML = `
  <div class="page-head"><h1>${ico('chart')} Statistics</h1>
    <div class="seg ranges">${RANGES.map(([v, l]) => `<button class="${state.statsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div></div>
  <p class="muted">${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))} · ${sum.logged} of ${sum.days} days logged (${Math.round((sum.logged / sum.days) * 100)}%)</p>

  ${collapsibleCard({
    id: 'sleep.stats.summary',
    cardClass: 'stats-summary-card',
    titleHtml: `${ico('dashboard')} Period summary`,
    label: 'Period summary',
    summaryHtml: statsSummaryLine,
    bodyHtml: `
      <div class="tiles stats-summary-tiles">
        <div class="tile"><span>${ico('star')} Avg sleep score</span><b style="color:${scoreColor(sum.score)}">${sum.score == null ? '—' : Math.round(sum.score)}</b><small>out of 100</small></div>
        ${tile('sleepHours', sum.sleepHours, ' · avg/night')}
        ${tile('bedtime', sum.bedtime, ' · avg')}
        ${tile('wake', sum.wake, ' · avg')}
        ${tile('outOfBed', sum.outOfBed, ' · avg')}
        <div class="tile"><span>${ico('noScreen')} Screen in bed</span><b>${sum.screenNights}</b><small>nights · avg ${sum.screenInBed == null ? '—' : Math.round(sum.screenInBed)} min</small></div>
        <div class="tile"><span>${ico('alert')} Disrupted nights</span><b>${sum.disruptedNights}</b><small>in this period</small></div>
      </div>`,
  })}

  ${chartCard('score')}
  <section class="grid cards2">
    ${chartCard('sleep', { tag: 'div' })}
    ${chartCard('debt', { tag: 'div' })}
    ${chartCard('bed', { tag: 'div' })}
    ${chartCard('wake', { tag: 'div' })}
  </section>
  ${chartCard('screen')}

  <section class="card collapsible-card" id="weekly-summary-card" data-collapsible="sleep.stats.weekly" data-collapsible-label="Weekly summary"></section>
  ${chartCard('hm', { bodyClass: 'scroll-x' })}`;

  main.querySelectorAll('.ranges button[data-r]').forEach(
    (/** @type {DataElement} */ b) =>
      (b.onclick = () => {
        state.statsRange = b.dataset.r;
        renderStats();
      }),
  );

  const statsExpandHandlers = {};
  for (const [id, chart] of Object.entries(charts)) {
    const cardKey = `sleep.stats.${id}`;
    const draw = () => chart.render(document.getElementById(`c-${id}`), 220, { expanded: false });
    statsExpandHandlers[cardKey] = draw;
    if (isCardOpen(cardKey)) {
      draw();
    }
  }
  wireCollapsibles(main, statsExpandHandlers);

  function renderWeeklyCard() {
    const card = document.getElementById('weekly-summary-card');
    if (!card) return;
    const isGraph = state.weeklySummaryMode === 'graph';
    const open = isCardOpen('sleep.stats.weekly');
    charts.weekly = buildWeeklyChart(state.weeklySummaryMetric);
    card.classList.toggle('is-collapsed', !open);
    card.innerHTML = collapsibleCardInnerHtml({
      id: 'sleep.stats.weekly',
      titleHtml: `${ico('calendar')} Weekly summary`,
      label: 'Weekly summary',
      summaryHtml: `${loggedWeeksCount} ${loggedWeeksCount === 1 ? 'week' : 'weeks'} logged`,
      headClass: 'chart-card-head weekly-card-head',
      headExtraHtml: `
        <div class="weekly-card-controls">
          <div class="seg ranges weekly-mode-toggle" role="tablist" aria-label="Weekly summary view">
            <button type="button" role="tab" aria-selected="${!isGraph}" class="${!isGraph ? 'active' : ''}" data-weekly-mode="table">Table</button>
            <button type="button" role="tab" aria-selected="${isGraph}" class="${isGraph ? 'active' : ''}" data-weekly-mode="graph">Graph</button>
          </div>
          ${isGraph ? `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="weekly" title="Expand graph to fill page" aria-label="Expand ${esc(charts.weekly.label)}">${ico('maximize')} <span>Expand</span></button>` : ''}
        </div>`,
      bodyHtml: isGraph
        ? `<div class="seg ranges weekly-metric-pills" role="tablist" aria-label="Weekly metric">${WEEKLY_SUMMARY_METRICS.map((m) => `<button type="button" role="tab" aria-selected="${state.weeklySummaryMetric === m.id}" class="${state.weeklySummaryMetric === m.id ? 'active' : ''}" data-weekly-metric="${m.id}">${esc(m.label)}</button>`).join('')}</div><div id="c-weekly"></div>`
        : `<div class="scroll-x">${weeklyTable(allWeeks)}</div>`,
    });

    const drawWeekly = () => {
      if (isGraph) {
        charts.weekly.render(document.getElementById('c-weekly'), 220, { expanded: false });
      }
    };
    wireCollapsibles(card, { 'sleep.stats.weekly': drawWeekly });

    card.querySelectorAll('[data-weekly-mode]').forEach((/** @type {DataElement} */ btn) => {
      btn.onclick = () => {
        const next = btn.dataset.weeklyMode;
        if (next === state.weeklySummaryMode) return;
        state.weeklySummaryMode = next;
        renderWeeklyCard();
      };
    });
    if (isGraph) {
      if (open) drawWeekly();
      card.querySelectorAll('[data-weekly-metric]').forEach((/** @type {DataElement} */ btn) => {
        btn.onclick = () => {
          const next = btn.dataset.weeklyMetric;
          if (next === state.weeklySummaryMetric) return;
          state.weeklySummaryMetric = next;
          renderWeeklyCard();
        };
      });
      const expandBtn = /** @type {HTMLElement | null} */ (card.querySelector('[data-expand="weekly"]'));
      if (expandBtn) {
        expandBtn.onclick = () => {
          state.expandedChart = 'weekly';
          openChartModal(charts.weekly, { keys });
        };
      }
    }
  }
  renderWeeklyCard();

  main.querySelectorAll('[data-expand]').forEach((/** @type {DataElement} */ btn) => {
    if (btn.dataset.expand === 'weekly') return;
    btn.onclick = () => {
      const id = btn.dataset.expand;
      if (!charts[id]) return;
      state.expandedChart = id;
      openChartModal(charts[id], { keys });
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], { keys });
  }
}

function weeklyTable(allWeeks) {
  const weeks = allWeeks.filter((w) => w.logged).reverse();
  if (!weeks.length) return '<p class="muted">No logged weeks in this period.</p>';
  const o = state.settings.objectives;
  const cell = (metric, v) => {
    const st = S.tierStatus(v, S.tiers(o, metric));
    return `<td class="${st ? `t-${st}` : ''}">${v == null ? '—' : METRICS[metric].fmt(v)}</td>`;
  };
  return `<table class="table"><thead><tr><th>Week of</th><th>Logged</th><th>Score</th><th>Sleep</th><th>Bedtime</th><th>Wake</th><th>Out of bed</th><th>Screen nights</th><th>Disrupted</th></tr></thead><tbody>
  ${weeks
    .map(
      (w) => `<tr><td>${shortDate(w.week)}</td><td>${w.logged}/${w.days}</td>
    <td><b style="color:${scoreColor(w.score)}">${w.score == null ? '—' : Math.round(w.score)}</b></td>
    ${cell('sleepHours', w.sleepHours)}${cell('bedtime', w.bedtime)}${cell('wake', w.wake)}${cell('outOfBed', w.outOfBed)}
    <td>${w.screenNights}</td><td>${w.disruptedNights}</td></tr>`,
    )
    .join('')}
  </tbody></table>`;
}
