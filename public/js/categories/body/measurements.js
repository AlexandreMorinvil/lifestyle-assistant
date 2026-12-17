// @ts-check
// The list of every measurement in a reading, grouped by section, each linking to its trend.
import { html } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { COMPUTED_METRICS, METRICS, SECTIONS } from './model/metrics.js';
import { valueAt } from './model/readings.js';
import { changePill, valueHtml } from './format.js';

/** @import { BodySettings, Reading } from './types.js' */

/** @param {string} key */
export const trendHref = (key) => `#/body/overview/${key}`;

/**
 * The measurements a reading has, or all of them, without values, when there is no reading.
 * @param {Reading | null} reading
 * @param {BodySettings} settings
 * @param {{ compareWith?: Reading | null, links?: boolean }} [options] `links: false` before the reading is saved.
 */
export function measurementList(reading, settings, { compareWith = null, links = true } = {}) {
  return html`${Object.entries({ 'Weight & indices': COMPUTED_METRICS, ...SECTIONS }).map(([section, metrics]) => {
    const keys = Object.keys(metrics).filter((key) => !reading || valueAt(reading, key, settings) !== null);
    if (!keys.length) return '';
    const row = (/** @type {string} */ key) => html`
      <span>${METRICS[key].label}</span>
      <strong>${valueHtml(reading, key, settings)}</strong>
      ${changePill(reading, compareWith, key, settings)}`;
    return html`
      <h4>${section}</h4>
      <div class="body-values">${keys.map((key) =>
        links
          ? html`<a href="${trendHref(key)}" data-metric="${key}">${row(key)}${ico('chart')}</a>`
          : html`<div data-metric="${key}">${row(key)}</div>`,
      )}</div>`;
  })}`;
}
