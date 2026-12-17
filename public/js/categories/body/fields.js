// @ts-check
// Form fields shared by the Body dialogs and settings: numbers with a unit, personal details and the tag picker.
import { html, setHtml } from '../../core/dom.js';
import { todayKey } from '../../core/dates.js';
import { ico } from '../../ui/icons.js';
import { MAX_DEVICE_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, usedDevices, usedTags } from './model/readings.js';
import { LIMITS } from './model/settings.js';
import { deviceName, scales } from './scales/registry.js';

/** @import { BodySettings, Reading } from './types.js' */

const COMMON_TAGS = ['After waking', 'Before bed'];

/**
 * @param {object} options
 * @param {string} options.name
 * @param {string} options.label
 * @param {string} [options.unit]
 * @param {number | string | null} [options.value]
 * @param {number} [options.min]
 * @param {number} [options.max]
 * @param {boolean} [options.required]
 */
export function numberField({ name, label, unit = '', value, min = 0, max, required = false }) {
  return html`<label>${label}
    <span class="body-input">
      <input type="number" inputmode="decimal" step="any" name="${name}" aria-label="${label}" min="${min}" max="${max}" value="${value}" ${required ? 'required' : ''}>
      <span data-unit="${name}">${unit}</span>
    </span>
  </label>`;
}

/**
 * Date of birth, sex and height: what body composition needs.
 * @param {BodySettings} settings
 * @param {{ required?: boolean }} [options]
 */
export function detailsFields({ birthDate, sex, heightCm }, { required = false } = {}) {
  return html`
    <div class="body-fields">
      <label>Date of birth
        <input type="date" name="birthDate" min="1900-01-01" max="${todayKey()}" value="${birthDate}" ${required ? 'required' : ''}>
      </label>
      <label>Sex
        <select name="sex" ${required ? 'required' : ''}>
          <option value="">Choose…</option>
          <option value="0" ${sex === 0 ? 'selected' : ''}>Female</option>
          <option value="1" ${sex === 1 ? 'selected' : ''}>Male</option>
        </select>
      </label>
      ${numberField({ name: 'heightCm', label: 'Height', unit: 'cm', value: heightCm, ...LIMITS.heightCm, required })}
    </div>`;
}

/**
 * @param {FormData} data
 * @returns {Pick<BodySettings, 'birthDate' | 'sex' | 'heightCm'>}
 */
export function readDetails(data) {
  const sex = data.get('sex');
  return {
    birthDate: String(data.get('birthDate') ?? '') || null,
    sex: sex === '0' ? 0 : sex === '1' ? 1 : null,
    heightCm: Number(data.get('heightCm')) || null,
  };
}

/**
 * The device the values come from. It is fixed for a reading measured over Bluetooth.
 * @param {readonly Reading[]} readings Suggests the devices already used in them.
 * @param {Reading | null} [reading]
 */
export function deviceField(readings, reading = null) {
  const names = new Set([...usedDevices(readings), ...scales.map((s) => s.name)]);
  return html`
    <label>Device
      <input type="text" name="device" list="body-devices" maxlength="${MAX_DEVICE_LENGTH}" placeholder="Optional, e.g. InBody 570" value="${reading && deviceName(reading)}" ${reading?.scale ? 'readonly' : ''}>
    </label>
    <datalist id="body-devices">${[...names].map((name) => html`<option value="${name}"></option>`)}</datalist>`;
}

/**
 * The device typed in, as the part of a reading that stores it.
 * @param {FormData} data
 * @returns {Pick<Reading, 'device'>}
 */
export function readDevice(data) {
  const device = String(data.get('device') ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return device ? { device } : {};
}

/**
 * @param {string} tag
 * @param {boolean} checked
 */
const tagChoice = (tag, checked) =>
  html`<label class="seg-opt"><input type="checkbox" name="tag" value="${tag}" ${checked ? 'checked' : ''}><span>${tag}</span></label>`;

/**
 * The tag picker. Call `bindTagPicker()` once it is in the page.
 * @param {readonly Reading[]} readings Offers the tags already used in them.
 * @param {readonly string[]} [selected]
 */
export function tagPicker(readings, selected = []) {
  const tags = [...new Set([...selected, ...COMMON_TAGS, ...usedTags(readings)])];
  return html`
    <fieldset class="body-tag-picker">
      <legend>Tags</legend>
      <div class="seg" data-tag-choices>${tags.map((t) => tagChoice(t, selected.includes(t)))}</div>
      <div class="row">
        <input type="text" data-new-tag aria-label="New tag" placeholder="New tag" maxlength="${MAX_TAG_LENGTH}">
        <button type="button" class="btn" data-add-tag>${ico('plus')} Add tag</button>
      </div>
    </fieldset>`;
}

/** @param {HTMLElement} form */
export function bindTagPicker(form) {
  const input = /** @type {HTMLInputElement} */ (form.querySelector('[data-new-tag]'));
  const choices = /** @type {HTMLElement} */ (form.querySelector('[data-tag-choices]'));
  const add = () => {
    const tag = input.value.trim();
    if (!tag) return;
    const boxes = /** @type {HTMLInputElement[]} */ ([...choices.querySelectorAll('[name=tag]')]);
    const existing = boxes.find((box) => box.value === tag);
    if (existing) existing.checked = true;
    else {
      const all = [...boxes.map((box) => tagChoice(box.value, box.checked)), tagChoice(tag, true)];
      setHtml(choices, html`${all}`);
    }
    input.value = '';
    input.focus();
  };
  /** @type {HTMLElement} */ (form.querySelector('[data-add-tag]')).onclick = add;
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      add();
    }
  };
}

/**
 * The tags chosen, including one typed but not added yet.
 * @param {HTMLFormElement} form
 * @returns {string[]}
 */
export function readTags(form) {
  const tags = new Set(new FormData(form).getAll('tag').map(String));
  const typed = /** @type {HTMLInputElement} */ (form.querySelector('[data-new-tag]')).value.trim();
  if (typed) tags.add(typed);
  if (tags.size > MAX_TAGS) throw new Error(`Choose up to ${MAX_TAGS} tags.`);
  return [...tags];
}
