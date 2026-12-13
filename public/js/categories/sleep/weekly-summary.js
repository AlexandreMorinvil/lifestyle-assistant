// @ts-check
// The weekly summary of Sleep statistics: a chart of one metric per week of the period, or a table of every metric.
import * as S from '../../../shared/stats.js';
import { timeChart } from '../../charts.js';
import { shortDate } from '../../core/dates.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { METRICS, scoreColor } from './metrics.js';
import { html } from '../../core/dom.js';

/** @typedef {import('../../ui/modal.js').ExpandableChart} ExpandableChart */
/** @typedef {import('../../../shared/stats.js').PeriodSummary & { week: string }} WeekSummary */

export const WEEKLY_SUMMARY_METRICS = [
  { id: 'score', label: 'Score' },
  { id: 'sleepHours', label: 'Sleep' },
  { id: 'bedtime', label: 'Bedtime' },
  { id: 'wake', label: 'Wake' },
  { id: 'outOfBed', label: 'Out of bed' },
  { id: 'screenNights', label: 'Screen nights' },
  { id: 'disruptedNights', label: 'Disrupted' },
  { id: 'logged', label: 'Logged' },
];

/**
 * The weekly chart of one metric, with buttons to switch metric when it is expanded.
 * @param {string} metricId An id of WEEKLY_SUMMARY_METRICS; the score for any other value.
 * @param {object} options
 * @param {WeekSummary[]} options.allWeeks The weeks of the period, from `S.weeklySummaries()`.
 * @param {(metric: string, fmt: (v: number) => string) => { y: number, label: string, color: string }[]} options.tierRefs
 *   Reference lines at the ideal, goal and critical values of a metric.
 * @param {(metric: string) => (v: number) => string} options.tierColor Colour of a value by its status.
 * @param {(id: string) => void} options.onMetricSelect Called with the metric picked in the expanded chart.
 * @returns {ExpandableChart}
 */
export function weeklyChart(metricId, { allWeeks, tierRefs, tierColor, onMetricSelect }) {
  const weekKeys = allWeeks.map((w) => w.week);
  const weekTooltip = (k, i) => {
    const w = allWeeks[i];
    return w ? `Week of ${shortDate(k)} (${w.logged}/${w.days} logged)` : `Week of ${shortDate(k)}`;
  };
  const meta = WEEKLY_SUMMARY_METRICS.find((m) => m.id === metricId) || WEEKLY_SUMMARY_METRICS[0];
  const id = meta.id;
  const base = {
    title: html`${ico('calendar')} Weekly summary · ${meta.label}`,
    label: `Weekly ${meta.label}`,
    kind: /** @type {'time'} */ ('time'),
    metrics: WEEKLY_SUMMARY_METRICS,
    activeMetric: id,
    onMetricSelect,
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
}

/**
 * The logged weeks of the period, newest first, with each average coloured by its status.
 * @param {WeekSummary[]} allWeeks
 */
export function weeklyTable(allWeeks) {
  const weeks = allWeeks.filter((w) => w.logged).reverse();
  if (!weeks.length) return html`<p class="muted">No logged weeks in this period.</p>`;
  const o = state.settings.objectives;
  const cell = (metric, v) => {
    const st = S.tierStatus(v, S.tiers(o, metric));
    return html`<td class="${st ? `t-${st}` : ''}">${v == null ? '—' : METRICS[metric].fmt(v)}</td>`;
  };
  return html`<table class="table"><thead><tr><th>Week of</th><th>Logged</th><th>Score</th><th>Sleep</th><th>Bedtime</th><th>Wake</th><th>Out of bed</th><th>Screen nights</th><th>Disrupted</th></tr></thead><tbody>
  ${weeks.map(
    (w) => html`<tr><td>${shortDate(w.week)}</td><td>${w.logged}/${w.days}</td>
    <td><b style="color:${scoreColor(w.score)}">${w.score == null ? '—' : Math.round(w.score)}</b></td>
    ${cell('sleepHours', w.sleepHours)}${cell('bedtime', w.bedtime)}${cell('wake', w.wake)}${cell('outOfBed', w.outOfBed)}
    <td>${w.screenNights}</td><td>${w.disruptedNights}</td></tr>`,
  )}
  </tbody></table>`;
}
