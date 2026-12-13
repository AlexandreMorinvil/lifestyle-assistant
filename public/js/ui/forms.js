// @ts-check
// Small form controls shared by several pages.
import { esc } from '../core/dom.js';

export function radio(name, value, label, checked) {
  return `<label class="seg-opt"><input type="radio" name="${esc(name)}" value="${esc(value)}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
}
