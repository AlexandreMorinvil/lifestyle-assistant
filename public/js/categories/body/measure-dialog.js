// @ts-check
// New measurement: asks for missing details, guides the person on the scale, then shows the result to save.
import { html } from '../../core/dom.js';
import { toast } from '../../ui/toast.js';
import { closeDialog, openDialog } from './dialog.js';
import { bindTagPicker, detailsFields, readDetails, readTags, tagPicker } from './fields.js';
import { changeText, fmtTime, fmtWeight, valueHtml } from './format.js';
import { measuringPanel, missingNote, problemPanel, showStep, technicalDetails } from './guide.js';
import { measurementList } from './measurements.js';
import { METRICS } from './model/metrics.js';
import { valueAt } from './model/readings.js';
import { readiness, takeMeasurement, toReading } from './scales/measure.js';
import { activeScale } from './scales/registry.js';
import { connect } from './scales/transport.js';
import { bodySettings, readings, saveBodySettings, saveReading } from './store.js';

/** @import { Reading } from './types.js' */
/** @import { MeasureOutcome } from './scales/measure.js' */

const RESULT_TILES = ['bodyFat', 'bmi', 'recomp', 'fmi', 'ffmi', 'visceral'];
/** A weight this far from the last one may be someone else's. */
const UNUSUAL_CHANGE = 0.1;

/** The measurement in progress, so leaving the app can end it. @type {ReturnType<typeof takeMeasurement> | null} */
let session = null;

// Bluetooth only runs in the foreground. A result already on screen stays there until it is saved or closed.
const endInBackground = () => session?.finish('background');
let wired = false;

/** Ends a running measurement when the app goes to the background. Called once at startup. */
export function setupMeasureLifecycle() {
  if (wired) return;
  wired = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) endInBackground();
  });
  window.addEventListener('pagehide', endInBackground);
}

/**
 * Asks for anything missing before the person steps on the scale, then measures.
 * @param {(saved: Reading) => void} onSaved
 */
export function startMeasurement(onSaved) {
  const settings = bodySettings();
  if (readiness(settings, activeScale(settings)) !== 'details') {
    measure(onSaved);
    return;
  }
  const form = openDialog({
    title: 'About you',
    body: html`
      <p class="muted">Your scale needs this to work out your body composition. You only enter it once, and can change it in Body settings.</p>
      ${detailsFields(settings, { required: true })}`,
    submitLabel: 'Continue',
    foot: html`<button type="button" class="btn" data-skip>Skip and only measure weight</button>`,
    onSubmit: async (f) => {
      await saveBodySettings(readDetails(new FormData(f)));
      measure(onSaved);
    },
  });
  /** @type {HTMLElement} */ (form.querySelector('[data-skip]')).onclick = () => measure(onSaved);
}

/** @param {(saved: Reading) => void} onSaved */
function measure(onSaved) {
  const settings = bodySettings();
  const scale = activeScale(settings);
  const composition = readiness(settings, scale) === 'ready';
  const form = openDialog({
    title: 'New measurement',
    body: measuringPanel(composition),
    foot: html`<button type="button" class="btn" data-weight-only hidden>Use weight only</button>`,
    onClose: () => {
      session?.stop();
      session = null;
    },
  });
  const weightOnly = /** @type {HTMLElement} */ (form.querySelector('[data-weight-only]'));
  session = takeMeasurement({
    scale,
    connect,
    composition,
    onUpdate(update) {
      showStep(form, update, { settings, scale, composition });
      weightOnly.hidden = update.step !== 'composition';
    },
    onDone(outcome) {
      session = null;
      if (outcome.reading) showResult(outcome, onSaved);
      else showProblem(outcome, onSaved);
    },
  });
  const current = session;
  weightOnly.onclick = () => current.finish();
}

/**
 * @param {MeasureOutcome} outcome
 * @param {(saved: Reading) => void} onSaved
 */
function showProblem(outcome, onSaved) {
  openDialog({
    title: 'New measurement',
    body: problemPanel(outcome.code, outcome.technical),
    submitLabel: 'Try again',
    onSubmit: () => measure(onSaved),
  });
}

/**
 * @param {MeasureOutcome} outcome
 * @param {(saved: Reading) => void} onSaved
 */
function showResult(outcome, onSaved) {
  const settings = bodySettings();
  const scale = activeScale(settings);
  const history = readings();
  const previous = history[0];
  const { reading, missing } = toReading(outcome, settings, scale);
  const unusual = previous && Math.abs(reading.grams - previous.grams) > previous.grams * UNUSUAL_CHANGE;
  const tiles = RESULT_TILES.filter((key) => valueAt(reading, key, settings) !== null);
  const change = changeText(reading, previous, 'weight', settings);

  const form = openDialog({
    title: 'Your results',
    body: html`
      <div class="body-result">
        <p class="muted">${fmtTime(reading.at)}</p>
        <strong>${fmtWeight(reading.grams, settings)}</strong>
        ${change ? html`<p class="muted">${change} since your last reading</p>` : ''}
      </div>
      ${unusual ? html`<p class="body-notice">This is quite different from your last reading. Check that it was you on the scale before saving.</p>` : ''}
      ${
        tiles.length
          ? html`<div class="body-tiles">${tiles.map(
              (key) =>
                html`<div data-metric="${key}"><span>${METRICS[key].label}</span><strong>${valueHtml(reading, key, settings)}</strong></div>`,
            )}</div>`
          : ''
      }
      ${
        missing
          ? html`<p class="body-notice">${missingNote(missing, scale)}</p>`
          : html`<details class="body-section"><summary>All measurements</summary>${measurementList(reading, settings, { links: false })}</details>`
      }
      ${missing === 'contact' || missing === 'failed' ? technicalDetails(outcome.technical) : ''}
      ${tagPicker(history)}`,
    submitLabel: 'Save',
    foot: html`<button type="button" class="btn" data-again>Measure again</button>`,
    onSubmit: async (f) => {
      const saved = { ...reading, tags: readTags(f) };
      await saveReading(saved);
      closeDialog();
      toast('Measurement saved');
      onSaved(saved);
    },
  });
  bindTagPicker(form);
  /** @type {HTMLElement} */ (form.querySelector('[data-again]')).onclick = () => measure(onSaved);
}
