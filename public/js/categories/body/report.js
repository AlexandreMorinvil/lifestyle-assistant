// @ts-check
// Body report (#/body/report/<reading id>): one reading in depth, optionally compared with an older one.
// Without readings it shows the same sections, empty.
import { html, main, setHtml } from '../../core/dom.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { actionButtons, bindActions } from './actions.js';
import { fmtMoment } from './format.js';
import { measurementList } from './measurements.js';
import { provenance } from './provenance.js';
import { editReading } from './reading-dialogs.js';
import { goalsHtml, highlightsHtml, rangesHtml, segmentMapsHtml, targetsHtml } from './report-sections.js';
import { bodySettings, readings } from './store.js';

/** @import { Reading } from './types.js' */

/** The older reading compared with, for the report it was chosen in. */
const view = { readingId: '', compareId: '' };

/**
 * @param {readonly Reading[]} list
 * @param {string | undefined} selectedId
 */
const readingOptions = (list, selectedId) =>
  list.map((r) => html`<option value="${r.id}" ${r.id === selectedId ? 'selected' : ''}>${fmtMoment(r.at)}</option>`);

const aboutHtml = html`
  <details class="body-section">
    <summary>About this report</summary>
    <p>Your scale passes a tiny electrical current through your body, a method called bioelectrical impedance analysis (BIA). Lifestyle Assistant combines that with your weight, height, age and sex to estimate your body composition. Use the results to follow trends. They have no clinical validation and are not medical advice.</p>
    <p>The recomp score (0–100) combines leanness (up to 72 points, from body fat and the fat mass index) with muscle for your height (up to 28 points, from the fat-free mass index).</p>
    <p>On the body maps, a percentage compares a body part with a typical value for your build. Values marked Approximate use fixed proportions, so they cannot show left–right balance.</p>
    <p>Changes in percentages are in percentage points (pp).</p>
  </details>`;

/** @param {string} [arg] Reading id. The latest reading without one. */
export function renderReport(arg) {
  const settings = bodySettings();
  const all = readings();
  const reading = all.find((r) => r.id === arg) ?? all[0] ?? null;
  const rerender = () => renderReport(arg);
  const history = reading ? all.slice(all.indexOf(reading)) : [];
  const older = history.slice(1);
  const readingId = reading?.id ?? '';
  if (view.readingId !== readingId) Object.assign(view, { readingId, compareId: '' });
  const compareWith = older.find((r) => r.id === view.compareId) ?? null;
  const context = { reading, compareWith, history, all, settings };

  setHtml(
    main,
    html`
    <div class="page-head body-page-head"><h1>${ico('body')} Body report</h1>${actionButtons()}</div>
    <div class="body-report-tools">
      <label>Reading<select id="body-report-reading" ${reading ? '' : 'disabled'}>${reading ? readingOptions(all, reading.id) : html`<option>No readings yet</option>`}</select></label>
      ${older.length ? html`<label>Compare with<select id="body-report-compare"><option value="">None</option>${readingOptions(older, compareWith?.id)}</select></label>` : ''}
      <button type="button" class="btn" id="body-report-edit" ${reading ? '' : 'disabled'}>${ico('edit')} Edit</button>
    </div>
    ${highlightsHtml(context)}
    <p class="muted small">${reading ? provenance(reading) : 'Your report fills in after your first reading.'}</p>
    ${!reading || reading.model ? aboutHtml : ''}
    ${goalsHtml(context)}
    ${rangesHtml(context)}
    ${segmentMapsHtml(context)}
    ${targetsHtml(context)}
    ${
      reading?.note
        ? collapsibleCard({
            id: 'body.report.note',
            titleHtml: 'Note',
            label: 'Note',
            bodyHtml: html`<p>${reading.note}</p>`,
          })
        : ''
    }
    ${collapsibleCard({
      id: 'body.report.measurements',
      label: 'All measurements',
      titleHtml: 'All measurements',
      bodyHtml: html`<div data-testid="body-all-measurements">
        <p class="muted small">Choose one to see its trend.</p>
        ${measurementList(reading, settings, { compareWith })}
      </div>`,
    })}`,
  );
  wireCollapsibles();
  bindActions(main, rerender);

  const readingSelect = /** @type {HTMLSelectElement} */ (document.getElementById('body-report-reading'));
  readingSelect.onchange = () => {
    location.hash = `#/body/report/${readingSelect.value}`;
  };
  const compareSelect = /** @type {HTMLSelectElement | null} */ (document.getElementById('body-report-compare'));
  if (compareSelect) {
    compareSelect.onchange = () => {
      view.compareId = compareSelect.value;
      rerender();
      document.getElementById('body-report-compare')?.focus();
    };
  }
  /** @type {HTMLElement} */ (document.getElementById('body-report-edit')).onclick = () => {
    if (reading) editReading(reading, rerender);
  };
}
