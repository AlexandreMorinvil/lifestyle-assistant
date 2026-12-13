// @ts-check
// DOM basics: building HTML that escapes by construction (html``, raw, setHtml) and the page's main view container.

/** @type {Record<string, string>} */
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * An element whose `data-*` attributes are set by the page's own HTML, so the code reads them as strings.
 * @typedef {HTMLElement & { dataset: Record<string, string> }} DataElement
 */

/** @param {unknown} s */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/**
 * A piece of HTML that is safe to put in the page. Only html`` (which escapes every value it is given) and raw()
 * (which says "this is trusted markup") make one, and setHtml() takes nothing else.
 *
 * It refuses to turn into a string implicitly (a plain template literal, `+`, `Array.join`): that markup would be
 * escaped by the next html`` or written unchecked. Build it with html`` and joinHtml() instead.
 */
export class SafeHtml {
  #html;
  /** @param {string} markup */
  constructor(markup) {
    this.#html = markup;
  }
  /** The markup, for tests and setHtml(). */
  get markup() {
    return this.#html;
  }
  toString() {
    throw new TypeError('SafeHtml used as a string: build markup with html`` or joinHtml(), not a plain template');
  }
}

/** @param {unknown} value */
function htmlValue(value) {
  if (value instanceof SafeHtml) return value.markup;
  if (Array.isArray(value)) return value.map(htmlValue).join('');
  return esc(value);
}

/**
 * Content a helper puts in its markup: SafeHtml is inserted as it is, a string is text.
 * @typedef {SafeHtml | string} Markup
 */

/**
 * Tagged template that builds HTML: `` html`<b>${name}</b>` ``. Every interpolated value is escaped, except a
 * SafeHtml (the result of another html`` or of raw()), which is inserted as it is. Arrays are joined, each item
 * handled the same way, so `${items.map((i) => html`<li>${i}</li>`)}` needs no `.join('')`. `null` and
 * `undefined` insert nothing.
 * @param {TemplateStringsArray} strings
 * @param {...unknown} values
 * @returns {SafeHtml}
 */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += htmlValue(values[i]) + strings[i + 1];
  return new SafeHtml(out);
}

/**
 * Joins values into one piece of HTML, like `Array.join`, handling each value and the separator as html`` does.
 * @param {readonly unknown[]} items
 * @param {unknown} separator
 * @returns {SafeHtml}
 */
export function joinHtml(items, separator) {
  return new SafeHtml(items.map(htmlValue).join(htmlValue(separator)));
}

/**
 * Marks markup as trusted, so html`` inserts it without escaping. Only for markup the app writes itself, such as
 * the icon paths: never for data a person typed or a server sent.
 * @param {string | SafeHtml} markup
 * @returns {SafeHtml}
 */
export function raw(markup) {
  return markup instanceof SafeHtml ? markup : new SafeHtml(String(markup ?? ''));
}

/**
 * Replaces an element's content. The only place the app writes `innerHTML`, so all markup goes through html``.
 * @param {Element} el
 * @param {SafeHtml} content
 */
export function setHtml(el, content) {
  if (!(content instanceof SafeHtml)) throw new TypeError('setHtml() takes html`` or raw() markup');
  el.innerHTML = content.markup;
}

/**
 * The `#view` element every page renders into. Set by bindView() at startup (modules do nothing at import time).
 * @type {HTMLElement}
 */
export let main;

export function bindView() {
  main = /** @type {HTMLElement} */ (document.getElementById('view'));
}
