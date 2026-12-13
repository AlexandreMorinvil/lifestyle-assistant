// @ts-check
// DOM basics: HTML escaping and the page's main view container.

/** @type {Record<string, string>} */
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * An element whose `data-*` attributes are set by the page's own HTML, so the code reads them as strings.
 * @typedef {HTMLElement & { dataset: Record<string, string> }} DataElement
 */

/** @param {unknown} s */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/**
 * The `#view` element every page renders into. Set by bindView() at startup (modules do nothing at import time).
 * @type {HTMLElement}
 */
export let main;

export function bindView() {
  main = /** @type {HTMLElement} */ (document.getElementById('view'));
}
