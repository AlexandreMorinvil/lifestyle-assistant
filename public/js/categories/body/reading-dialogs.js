// @ts-check
// Dialogs for one reading: its details, adding or editing it, and deleting it.
import { html } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { closeDialog, openDialog } from './dialog.js';
import { bindTagPicker, deviceField, numberField, readDevice, readTags, tagPicker } from './fields.js';
import { fmt, fmtMoment, fmtWeight, tagsHtml } from './format.js';
import { measurementList } from './measurements.js';
import { SECTIONS, VALUE_METRICS, fromGrams, toGrams } from './model/metrics.js';
import { MAX_NOTE_LENGTH, newReadingId } from './model/readings.js';
import { LIMITS } from './model/settings.js';
import { provenance } from './provenance.js';
import { bodySettings, deleteReading, readings, saveReading } from './store.js';

/** @import { Reading } from './types.js' */

/** Epoch milliseconds as the value of a `datetime-local` input. @param {number} at */
function localInputValue(at) {
  const d = new Date(at);
  return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** @param {string} note */
const noteField = (note) =>
  html`<label>Note<textarea name="note" rows="2" maxlength="${MAX_NOTE_LENGTH}" placeholder="Optional">${note}</textarea></label>`;

/**
 * @param {Reading} reading
 * @param {() => void} onChange Called after the reading was edited or deleted.
 */
export function openReading(reading, onChange) {
  const settings = bodySettings();
  const form = openDialog({
    title: fmtMoment(reading.at),
    body: html`
      <p class="body-dialog-weight">${fmtWeight(reading.grams, settings)}</p>
      ${tagsHtml(reading)}
      <p class="muted small">${provenance(reading)}</p>
      ${reading.note ? html`<p>${reading.note}</p>` : ''}
      <div class="row">
        <a class="btn primary" href="#/body/report/${reading.id}">${ico('body')} Body report</a>
        <button type="button" class="btn" data-edit>${ico('edit')} Edit</button>
        <button type="button" class="btn danger" data-delete>${ico('trash')} Delete</button>
      </div>
      ${measurementList(reading, settings)}`,
  });
  /** @type {HTMLElement} */ (form.querySelector('[data-edit]')).onclick = () => editReading(reading, onChange);
  /** @type {HTMLElement} */ (form.querySelector('[data-delete]')).onclick = () => confirmDelete(reading, onChange);
}

/**
 * @param {Reading} reading
 * @param {() => void} onChange
 */
function confirmDelete(reading, onChange) {
  openDialog({
    title: 'Delete this reading?',
    body: html`<p>${fmtWeight(reading.grams, bodySettings())} from ${fmtMoment(reading.at)} will be deleted on all your devices.</p>`,
    submitLabel: 'Delete reading',
    danger: true,
    foot: html`<button type="button" class="btn" data-close>Cancel</button>`,
    onSubmit: async () => {
      await deleteReading(reading);
      closeDialog();
      toast('Reading deleted');
      onChange();
    },
  });
}

/**
 * Adds a reading, or edits one. Values estimated from a scale measurement belong together, so only the note and tags
 * of such a reading can change.
 * @param {Reading | null} reading
 * @param {() => void} onChange
 */
export function editReading(reading, onChange) {
  const form = reading?.model ? openNoteForm(reading, onChange) : openReadingForm(reading, onChange);
  bindTagPicker(form);
}

/**
 * @param {Reading} reading
 * @param {() => void} onChange
 */
function openNoteForm(reading, onChange) {
  return openDialog({
    title: 'Edit note & tags',
    body: html`
      <p class="muted small">Values measured by your scale can’t be changed.</p>
      ${tagPicker(readings(), reading.tags)}
      ${noteField(reading.note)}`,
    submitLabel: html`${ico('save')} Save changes`,
    onSubmit: async (f) => {
      const note = String(new FormData(f).get('note') ?? '').trim();
      await saveReading({ ...reading, note, tags: readTags(f) }, reading);
      closeDialog();
      toast('Reading saved');
      onChange();
    },
  });
}

/**
 * @param {Reading | null} reading
 * @param {() => void} onChange
 */
function openReadingForm(reading, onChange) {
  const settings = bodySettings();
  const { weightUnit } = settings;
  const shownWeight = reading ? fmt(fromGrams(reading.grams, weightUnit)) : '';
  const shownTime = localInputValue(reading?.at ?? Date.now());
  const maxWeight = Math.floor(fromGrams(LIMITS.grams.max, weightUnit));

  return openDialog({
    title: reading ? 'Edit reading' : 'Add reading',
    body: html`
      <div class="body-fields">
        ${numberField({ name: 'weight', label: 'Weight', unit: weightUnit, value: shownWeight, min: 0.01, max: maxWeight, required: true })}
        ${numberField({ name: 'heightCm', label: 'Height', unit: 'cm', value: reading ? reading.heightCm : settings.heightCm, ...LIMITS.heightCm })}
        <label>Date and time
          <input type="datetime-local" name="at" value="${shownTime}" max="${localInputValue(Date.now())}" required>
        </label>
        ${deviceField(readings(), reading)}
      </div>
      ${tagPicker(readings(), reading?.tags)}
      ${noteField(reading?.note ?? '')}
      <p class="muted small">Optional measurements, for example from your own report:</p>
      ${Object.entries(SECTIONS).map(
        ([section, metrics]) => html`
        <details class="body-section">
          <summary>${section}</summary>
          <div class="body-fields">${Object.entries(metrics).map(([key, m]) =>
            numberField({
              name: key,
              label: m.label,
              unit: m.unit,
              value: reading?.values[key],
              min: m.min,
              max: m.max,
            }),
          )}</div>
        </details>`,
      )}`,
    submitLabel: html`${ico('save')} ${reading ? 'Save changes' : 'Save reading'}`,
    onSubmit: async (f) => {
      const data = new FormData(f);
      const field = (/** @type {string} */ name) => String(data.get(name) ?? '').trim();
      // Keep the exact weight and time when they were not edited: the form shows them rounded.
      const sameWeight = reading && Number(field('weight')) === Number(shownWeight);
      const values = Object.fromEntries(
        Object.keys(VALUE_METRICS).flatMap((key) => (field(key) === '' ? [] : [[key, Number(field(key))]])),
      );
      // Measurements the form does not show stay with the reading.
      const hidden = Object.entries(reading?.values ?? {}).filter(([key]) => !Object.hasOwn(VALUE_METRICS, key));
      /** @type {Reading} */
      const next = {
        id: reading?.id ?? newReadingId(),
        ...(reading && field('at') === shownTime
          ? { at: reading.at, dateKey: reading.dateKey }
          : { at: new Date(field('at')).getTime() }),
        grams: sameWeight ? reading.grams : toGrams(field('weight'), weightUnit),
        heightCm: Number(field('heightCm')) || null,
        source: sameWeight ? reading.source : 'manual',
        ...(sameWeight && reading.display ? { display: reading.display } : {}),
        ...(sameWeight && reading.scale ? { scale: reading.scale } : readDevice(data)),
        values: { ...Object.fromEntries(hidden), ...values },
        note: field('note'),
        tags: readTags(f),
      };
      if (next.at > Date.now() + 60_000) throw new Error('The date and time are in the future.');
      await saveReading(next, reading);
      closeDialog();
      toast('Reading saved');
      onChange();
    },
  });
}
