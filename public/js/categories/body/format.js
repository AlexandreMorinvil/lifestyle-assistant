// @ts-check
// How Body shows numbers, dates and changes.
import { html } from '../../core/dom.js';
import { dayHeading } from '../../core/dates.js';
import { CODE_METRICS, METRICS, fromGrams, metricUnit } from './model/metrics.js';
import { readingDateKey, valueAt } from './model/readings.js';
import { deviceName } from './scales/registry.js';

/** @import { BodySettings, Reading } from './types.js' */

/**
 * @param {number | null | undefined} x
 * @param {number} [digits]
 */
export const fmt = (x, digits = 2) => (x == null ? '—' : x.toFixed(digits).replace('-', '−'));

/**
 * A change with its sign. A change that rounds to zero has none.
 * @param {number} x
 * @param {number} digits
 */
export function fmtSigned(x, digits) {
  const rounded = Number(x.toFixed(digits));
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${fmt(Math.abs(rounded), digits)}`;
}

/** @param {number} at */
export const fmtTime = (at) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** @param {number} at */
export const fmtDate = (at) =>
  new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
/** @param {number} at */
export const fmtMoment = (at) => `${fmtDate(at)} · ${fmtTime(at)}`;
/** "Today", "Yesterday" or a short date. @param {number} at */
export const fmtDay = (at) => dayHeading(readingDateKey({ at }));

/**
 * A weight in the person's unit, as text.
 * @param {number} grams
 * @param {BodySettings} settings
 * @param {number} [digits]
 */
export const fmtWeight = (grams, { weightUnit }, digits = 2) =>
  `${fmt(fromGrams(grams, weightUnit), digits)} ${weightUnit}`;

/**
 * A number, or a faint dash in its place when it is missing.
 * @param {number | null | undefined} x
 * @param {number} [digits]
 */
export const numberHtml = (x, digits) => (x == null ? html`<span class="body-none">—</span>` : html`${fmt(x, digits)}`);

/**
 * The value of a metric with its unit in small text. Without a value or a reading, a dash with the unit.
 * @param {Reading | null | undefined} reading
 * @param {string} key
 * @param {BodySettings} settings
 */
export function valueHtml(reading, key, settings) {
  const unit = metricUnit(key, settings);
  return html`${numberHtml(valueAt(reading, key, settings), METRICS[key].digits)}${unit ? html` <small>${unit}</small>` : ''}`;
}

/**
 * The change of a metric since an older reading, as text. Percentages change by percentage points (pp). Empty when
 * either reading lacks the value, and for codes.
 * @param {Reading | null | undefined} reading
 * @param {Reading | null | undefined} previous
 * @param {string} key
 * @param {BodySettings} settings
 */
export function changeText(reading, previous, key, settings) {
  if (!previous || CODE_METRICS.has(key)) return '';
  const now = valueAt(reading, key, settings);
  const before = valueAt(previous, key, settings);
  if (now === null || before === null) return '';
  const unit = metricUnit(key, settings);
  return `${fmtSigned(now - before, METRICS[key].digits)} ${unit === '%' ? 'pp' : unit}`.trim();
}

/**
 * The change as a pill, or nothing.
 * @param {Parameters<typeof changeText>} args
 */
export function changePill(...args) {
  const text = changeText(...args);
  return text ? html`<span class="body-change">${text}</span>` : '';
}

const SOURCE_LABELS = { scale: 'Scale', report: 'Imported', manual: 'Manual' };

/** The device of a reading, or how it was added when the device is not known. @param {Reading} reading */
export const sourceLabel = (reading) => deviceName(reading) ?? SOURCE_LABELS[reading.source];

/** @param {{ tags: string[] }} reading */
export const tagsHtml = ({ tags }) =>
  tags.length ? html`<span class="body-tags">${tags.map((t) => html`<span>${t}</span>`)}</span>` : '';
