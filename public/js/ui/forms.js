// @ts-check
// Small form controls shared by several pages: radio options and segmented controls (ranges, tabs).
import { esc } from '../core/dom.js';

export function radio(name, value, label, checked) {
  return `<label class="seg-opt"><input type="radio" name="${esc(name)}" value="${esc(value)}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
}

/**
 * A segmented control: a row of buttons with the selected one highlighted, such as a chart's date ranges.
 * @param {object} options
 * @param {ReadonlyArray<readonly [string, string]>} options.options `[value, label]` of each button (plain text).
 * @param {string} [options.active] The selected value; none is highlighted without one.
 * @param {string} [options.dataAttr] The `data-*` attribute, without `data-`, holding a button's value. Default `r`.
 * @param {string} [options.className] Classes added after `seg ranges`.
 * @param {string} [options.tabsLabel] Makes it a tab list with this accessible name (`role="tab"`, `aria-selected`).
 * @returns {string} HTML.
 */
export function segmentedControl({ options, active, dataAttr = 'r', className = '', tabsLabel = '' }) {
  const tabs = Boolean(tabsLabel);
  const buttons = options
    .map(([value, label]) => {
      const on = value === active;
      const role = tabs ? ` role="tab" aria-selected="${on}"` : '';
      return `<button type="button"${role} class="${on ? 'active' : ''}" data-${dataAttr}="${esc(value)}">${esc(label)}</button>`;
    })
    .join('');
  const list = tabs ? ` role="tablist" aria-label="${esc(tabsLabel)}"` : '';
  return `<div class="seg ranges${className ? ` ${className}` : ''}"${list}>${buttons}</div>`;
}
