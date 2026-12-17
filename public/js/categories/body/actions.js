// @ts-check
// The "New measurement" and "Add manually" buttons shown on every Body page.
import { html } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { startMeasurement } from './measure-dialog.js';
import { editReading } from './reading-dialogs.js';

/** @param {{ ghost?: boolean }} [options] `ghost` for the coloured hero. */
export const actionButtons = ({ ghost = false } = {}) => html`
  <div class="row">
    <button type="button" class="btn primary" data-body-measure>${ico('scale')} New measurement</button>
    <button type="button" class="btn ${ghost ? 'hero-ghost' : ''}" data-body-add>${ico('plus')} Add manually</button>
  </div>`;

/**
 * @param {HTMLElement} root
 * @param {() => void} rerender Draws the page again after a change.
 */
export function bindActions(root, rerender) {
  root.querySelectorAll('[data-body-measure]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () =>
      startMeasurement((saved) => {
        // A full result opens its report. A weight alone has nothing to report.
        if (saved.model) location.hash = `#/body/report/${saved.id}`;
        else rerender();
      });
  });
  root.querySelectorAll('[data-body-add]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => editReading(null, rerender);
  });
}
