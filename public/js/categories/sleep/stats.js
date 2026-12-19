// @ts-check
// Sleep statistics (#/stats): period summary, charts, weekly summary and the expanded chart dialog.
import * as S from '../../../shared/stats.js';
import { heatmap, movingAverage, timeChart } from '../../charts.js';
import { dashboardHash, entries, isLogged, loggedKeys } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { html, joinHtml, main, setHtml } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, collapsibleCardInnerHtml, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { segmentedControl } from '../../ui/forms.js';
import { closeChartModal, openChartModal } from '../../ui/modal.js';

/** @typedef {import('../../../shared/types.js').Tier} Tier */
/** @typedef {import('../../core/dom.js').DataElement} DataElement */
/** @typedef {import('../../ui/modal.js').ExpandableChart} ExpandableChart */

import { METRICS, STATUS_COLOR, STATUS_TEXT, objectiveText, scoreColor } from './metrics.js';
import { WEEKLY_SUMMARY_METRICS, weeklyChart, weeklyTable } from './weekly-summary.js';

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

function rangeKeys(range) {
  const today = todayKey();
  const all = loggedKeys();
  if (!all.length) return S.dateRange(S.addDays(today, -29), today);
  if (range === 'all') return S.dateRange(all[0] < today ? all[0] : today, today);
  if (range === 'logged') return S.dateRange(all[0], /** @type {string} */ (all.at(-1)));
  return S.dateRange(S.addDays(today, -Number(range) + 1), today);
}

/**
 * Options of the chart dialog on this page: the Statistics ranges, and a range change re-renders the page.
 * @param {string[]} keys
 */
const chartModalOptions = (keys) => ({
  keys,
  ranges: RANGES,
  activeRange: state.statsRange,
  onRangeSelect: (/** @type {string} */ range) => {
    state.statsRange = range;
    renderStats();
  },
});

export function renderStats() {
  const keys = rangeKeys(state.statsRange);
  const e = entries();
  const o = state.settings.objectives;
  const sum = S.periodSummary(e, keys, state.settings);
  const naps = S.napOptions(state.settings);
  const metrics = keys.map((k) => S.dayMetrics(e, k, naps));
  const col = (f) => metrics.map((m) => m[f]);

  const tile = (metric, value, extra = '') => {
    const def = METRICS[metric];
    const st = S.tierStatus(value, S.tiers(o, metric));
    return html`<div class="tile ${st ? `st-${st}` : 'st-none'}" title="${objectiveText(metric)}"><span>${def.icon} ${def.label}</span><b>${value == null ? '—' : def.fmt(value)}</b><small>${st ? STATUS_TEXT[st] : 'no data'}${extra}</small></div>`;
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
  const nights = keys.map((k) => S.nightSleepHours(e, k, naps));
  const debtSeries = S.sleepDebtSeries(e, keys, o.sleepNeed ?? 7, naps);

  const charts = {
    score: {
      title: html`${ico('star')} Daily sleep score`,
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
      title: html`${ico('bed')} Sleep duration <small class="muted">(night starting that day)</small>`,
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
      title: html`${ico('battery')} Sleep debt`,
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
      title: html`${ico('moon')} Bedtime`,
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
      title: html`${ico('sunrise')} Wake-up &amp; out of bed`,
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
      title: html`${ico('noScreen')} Screen in bed (min)`,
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
      title: html`${ico('calendar')} Calendar`,
      label: 'Calendar',
      kind: 'heatmap',
      legendHtml: html`<span class="legend"><i class="hm-0"></i>&lt;25 <i class="hm-1"></i>25+ <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+ <i class="hm-5"></i>100</span>`,
      render: (el, _height, { expanded = false } = {}) =>
        heatmap(el, {
          keys,
          fit: expanded,
          values: Object.fromEntries(keys.map((k, i) => [k, isLogged(k) ? (scores[i] ?? -1) : null])),
          label: (v) => (v === -1 ? 'Logged (no score)' : html`Score: <b>${v}</b>`),
          onClick: (k) => {
            closeChartModal();
            location.hash = dashboardHash(k);
          },
        }),
    },
  };

  const allWeeks = S.weeklySummaries(e, state.settings, keys[0], /** @type {string} */ (keys.at(-1)));
  const buildWeeklyChart = (metricId) =>
    weeklyChart(metricId, {
      allWeeks,
      tierRefs,
      tierColor,
      onMetricSelect: (nextId) => {
        if (nextId === state.weeklySummaryMetric) return;
        state.weeklySummaryMetric = nextId;
        renderWeeklyCard();
        if (state.expandedChart === 'weekly') {
          openChartModal(charts.weekly, chartModalOptions(keys));
        }
      },
    });

  const lastDebt = debtSeries.filter((d) => d.hours != null).at(-1)?.debt ?? null;
  const loggedWeeksCount = allWeeks.filter((w) => w.logged).length;
  const statsSummaryParts = [
    sum.score != null ? html`Score <b>${Math.round(sum.score)}</b>` : null,
    sum.sleepHours != null ? html`Sleep <b>${S.formatHours(sum.sleepHours)}</b>` : null,
    sum.wake != null ? html`Wake <b>${S.formatMinutes(sum.wake)}</b>` : null,
  ].filter(Boolean);
  const statsSummaryLine = statsSummaryParts.length ? joinHtml(statsSummaryParts, ' · ') : 'No data';

  const chartSummaries = {
    score: sum.score != null ? html`avg <b>${Math.round(sum.score)}</b> / 100` : 'No data',
    sleep: sum.sleepHours != null ? html`avg <b>${S.formatHours(sum.sleepHours)}</b>` : 'No data',
    debt: lastDebt != null ? html`current <b>${lastDebt < 0 ? S.formatHours(lastDebt) : '0h'}</b>` : 'No data',
    bed: sum.bedtime != null ? html`avg <b>${S.formatBedtime(sum.bedtime)}</b>` : 'No data',
    wake: sum.wake != null ? html`avg <b>${S.formatMinutes(sum.wake)}</b>` : 'No data',
    screen: html`${sum.screenNights} ${sum.screenNights === 1 ? 'night' : 'nights'}${sum.screenInBed != null ? html` · avg <b>${Math.round(sum.screenInBed)} min</b>` : ''}`,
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
      headExtraHtml: html`<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${charts[id].label}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: html`<div id="c-${id}"${bodyClass ? html` class="${bodyClass}"` : ''}></div>`,
    });

  setHtml(
    main,
    html`
  <div class="page-head"><h1>${ico('chart')} Statistics</h1>
    ${segmentedControl({ options: RANGES, active: state.statsRange })}</div>
  <p class="muted">${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))} · ${sum.logged} of ${sum.days} days logged (${Math.round((sum.logged / sum.days) * 100)}%)</p>

  ${collapsibleCard({
    id: 'sleep.stats.summary',
    cardClass: 'stats-summary-card',
    titleHtml: html`${ico('dashboard')} Period summary`,
    label: 'Period summary',
    summaryHtml: statsSummaryLine,
    bodyHtml: html`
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
  ${chartCard('hm', { bodyClass: 'scroll-x' })}`,
  );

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
    setHtml(
      card,
      collapsibleCardInnerHtml({
        id: 'sleep.stats.weekly',
        titleHtml: html`${ico('calendar')} Weekly summary`,
        label: 'Weekly summary',
        summaryHtml: `${loggedWeeksCount} ${loggedWeeksCount === 1 ? 'week' : 'weeks'} logged`,
        headClass: 'chart-card-head weekly-card-head',
        headExtraHtml: html`
        <div class="weekly-card-controls">
          ${segmentedControl({
            options: [
              ['table', 'Table'],
              ['graph', 'Graph'],
            ],
            active: isGraph ? 'graph' : 'table',
            dataAttr: 'weekly-mode',
            className: 'weekly-mode-toggle',
            tabsLabel: 'Weekly summary view',
          })}
          ${isGraph ? html`<button type="button" class="btn btn-sm chart-expand-btn" data-expand="weekly" title="Expand graph to fill page" aria-label="Expand ${charts.weekly.label}">${ico('maximize')} <span>Expand</span></button>` : ''}
        </div>`,
        bodyHtml: isGraph
          ? html`${segmentedControl({
              options: WEEKLY_SUMMARY_METRICS.map((m) => [m.id, m.label]),
              active: state.weeklySummaryMetric,
              dataAttr: 'weekly-metric',
              className: 'weekly-metric-pills',
              tabsLabel: 'Weekly metric',
            })}<div id="c-weekly"></div>`
          : html`<div class="scroll-x">${weeklyTable(allWeeks)}</div>`,
      }),
    );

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
          openChartModal(charts.weekly, chartModalOptions(keys));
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
      openChartModal(charts[id], chartModalOptions(keys));
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], chartModalOptions(keys));
  }
}
