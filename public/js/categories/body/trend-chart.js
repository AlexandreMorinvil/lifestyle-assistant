// @ts-check
// Draws a metric over time with the app's chart: one point per day, the day's last reading.
import { addDays, dateRange } from '../../../shared/stats.js';
import { timeChart } from '../../charts.js';
import { todayKey } from '../../core/dates.js';
import { fmt } from './format.js';
import { METRICS, metricUnit } from './model/metrics.js';
import { lastPerDay, readingDateKey, series } from './model/readings.js';

/** @import { BodySettings, Reading } from './types.js' */

const MAX_DOTS = 120;

/** @type {[string, string][]} `[value, label]` of each range. The value is a number of days, or `all`. */
export const RANGES = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['365', '1 year'],
  ['all', 'All time'],
];

/**
 * The points and days of a range, ending today.
 * @param {readonly Reading[]} readings
 * @param {string} key
 * @param {BodySettings} settings
 * @param {string} range
 */
export function trendData(readings, key, settings, range) {
  const today = todayKey();
  const from = range === 'all' ? null : addDays(today, 1 - Number(range));
  const points = series(readings, key, settings, from);
  const first = from ?? (points.length ? readingDateKey(points[0]) : today);
  // A reading dated later than today (another time zone) must not give an empty range.
  return { points, keys: dateRange(first < today ? first : today, today) };
}

/**
 * @param {HTMLElement} container
 * @param {object} options
 * @param {ReturnType<typeof trendData>} options.data
 * @param {string} options.metric
 * @param {BodySettings} options.settings
 * @param {number} options.height
 * @param {ReturnType<typeof import('./model/trend-lines.js').trendLinesFor>} [options.lines]
 */
export function drawTrend(container, { data: { points, keys }, metric, settings, height, lines = [] }) {
  const { label, digits } = METRICS[metric];
  const unit = metricUnit(metric, settings);
  const withUnit = (/** @type {number} */ v) => `${fmt(v, digits)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
  const daily = (/** @type {{ at: number, value: number }[]} */ list) => {
    const byDay = lastPerDay(list);
    return keys.map((k) => byDay.get(k) ?? null);
  };
  timeChart(container, {
    height,
    keys,
    emptyFrame: true,
    yFormat: withUnit,
    refs: points.length
      ? lines.flatMap(({ shape, label: name, color }) =>
          shape.value != null ? [{ y: shape.value, label: `${name} ${withUnit(shape.value)}`, color }] : [],
        )
      : [],
    series: [
      {
        name: label,
        color: 'var(--accent)',
        values: daily(points),
        connectGaps: true,
        // Also over a long period, where the chart would leave out the dots: a lone reading has no line to show it.
        ...(points.length <= MAX_DOTS ? { dots: true } : {}),
      },
      ...lines.flatMap(({ shape, chip, color }) =>
        shape.points
          ? [{ name: chip, color, values: daily(shape.points), dashed: true, dots: false, connectGaps: true }]
          : [],
      ),
    ],
  });
}
