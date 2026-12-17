// @ts-check
// Extra lines of the trend chart, such as goals. Each one that applies to the metric shown gets an on/off chip.
import { fromGrams } from './metrics.js';

/** @import { BodySettings, Reading } from '../types.js' */

/**
 * A level (`value`), a line over time (`points`, oldest first), or null when the line does not apply.
 * @typedef {{ value?: number, points?: { at: number, value: number }[] } | null} TrendLineShape
 */

/**
 * @typedef {object} TrendLine
 * @property {string} id
 * @property {string} chip Label of its on/off button.
 * @property {string} label Label on the chart.
 * @property {string} color
 * @property {(context: { key: string, settings: BodySettings, readings: readonly Reading[] }) => TrendLineShape} resolve
 */

/** Add a line here to offer it on the chart. @type {readonly TrendLine[]} */
export const TREND_LINES = Object.freeze([
  {
    id: 'goalWeight',
    chip: 'Goal weight',
    label: 'goal',
    color: 'var(--body-goal)',
    resolve: ({ key, settings }) =>
      key === 'weight' && settings.goalGrams != null
        ? { value: fromGrams(settings.goalGrams, settings.weightUnit) }
        : null,
  },
  {
    id: 'goalBodyFat',
    chip: 'Goal body fat',
    label: 'goal',
    color: 'var(--body-goal)',
    resolve: ({ key, settings }) =>
      key === 'bodyFat' && settings.goalBodyFat != null ? { value: settings.goalBodyFat } : null,
  },
]);

/**
 * The lines that apply to a metric, each with its shape.
 * @param {{ key: string, settings: BodySettings, readings: readonly Reading[] }} context
 * @param {readonly TrendLine[]} [lines]
 */
export function trendLinesFor(context, lines = TREND_LINES) {
  return lines.flatMap((line) => {
    const shape = line.resolve(context);
    return shape && (shape.value != null || shape.points?.length) ? [{ ...line, shape }] : [];
  });
}
