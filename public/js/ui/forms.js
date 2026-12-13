// @ts-check
// Small form controls shared by several pages: radio options and segmented controls (ranges, tabs).
import { html } from '../core/dom.js';

/**
 * One option of a radio group styled as a segmented control.
 * @param {string} name
 * @param {string} value
 * @param {string} label
 * @param {boolean} checked
 */
export function radio(name, value, label, checked) {
  return html`<label class="seg-opt"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
}

/**
 * A segmented control: a row of buttons with the selected one highlighted, such as a chart's date ranges.
 * @param {object} options
 * @param {ReadonlyArray<readonly [string, string]>} options.options `[value, label]` of each button (plain text).
 * @param {string} [options.active] The selected value; none is highlighted without one.
 * @param {string} [options.dataAttr] The `data-*` attribute, without `data-`, holding a button's value. Default `r`.
 * @param {string} [options.className] Classes added after `seg ranges`.
 * @param {string} [options.tabsLabel] Makes it a tab list with this accessible name (`role="tab"`, `aria-selected`).
 * @returns {import('../core/dom.js').SafeHtml}
 */
export function segmentedControl({ options, active, dataAttr = 'r', className = '', tabsLabel = '' }) {
  const tabs = Boolean(tabsLabel);
  const buttons = options.map(([value, label]) => {
    const on = value === active;
    const role = tabs ? html` role="tab" aria-selected="${on}"` : '';
    return html`<button type="button"${role} class="${on ? 'active' : ''}" data-${dataAttr}="${value}">${label}</button>`;
  });
  const list = tabs ? html` role="tablist" aria-label="${tabsLabel}"` : '';
  return html`<div class="seg ranges${className ? ` ${className}` : ''}"${list}>${buttons}</div>`;
}
