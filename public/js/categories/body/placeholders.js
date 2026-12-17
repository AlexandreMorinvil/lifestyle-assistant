// @ts-check
// Grey rows that keep the place of a list of readings until there are some.
import { html } from '../../core/dom.js';

/**
 * Hidden from screen readers: the page says in words that there are no readings.
 * @param {number} rows
 * @param {number} cells Cells of each row, as many as a real row has.
 * @param {string} [className] Class of the real rows, for their layout.
 */
export const placeholderRows = (rows, cells, className = '') =>
  Array.from(
    { length: rows },
    () =>
      html`<div class="${className} is-placeholder" aria-hidden="true">${Array.from({ length: cells }, () => html`<span><i></i></span>`)}</div>`,
  );
