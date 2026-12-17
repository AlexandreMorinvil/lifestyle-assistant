// @ts-check
// Body settings (#/settings/body): personal details, goals, the scale, and files in and out.
import { todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { closeDialog, openDialog } from './dialog.js';
import { detailsFields, deviceField, numberField, readDetails, readDevice } from './fields.js';
import { saveTextFile } from './files.js';
import { fmt, fmtMoment } from './format.js';
import { measurementList } from './measurements.js';
import { fromGrams, toGrams } from './model/metrics.js';
import { LIMITS } from './model/settings.js';
import { newReadings, parseImport, readingsCsv } from './model/transfer.js';
import { activeScale, scales } from './scales/registry.js';
import { bodySettings, readings, saveBodySettings, saveImported } from './store.js';

/** @import { BodySettings } from './types.js' */

/** Larger files are not backups of one person's readings. */
const MAX_IMPORT_BYTES = 16_000_000;

/** @param {number} n */
const countLabel = (n) => `${n} ${n === 1 ? 'reading' : 'readings'}`;

/**
 * @param {number | null} grams
 * @param {string} unit
 */
const shownGoal = (grams, unit) => (grams == null ? '' : fmt(fromGrams(grams, unit)));

/** @param {BodySettings} settings */
function scaleCard(settings) {
  const scale = activeScale(settings);
  return html`
    <section class="card">
      <h3>${ico('scale')} Scale</h3>
      ${
        scales.length > 1
          ? html`<label>Model<select name="scaleId">${scales.map((s) => html`<option value="${s.id}" ${s.id === scale.id ? 'selected' : ''}>${s.name}</option>`)}</select></label>`
          : html`<p><strong>${scale.name}</strong></p>`
      }
      <p class="muted small">There is nothing to pair: choose New measurement and step on the scale. It works in the Android app, and in browsers with Web Bluetooth over HTTPS. Android asks to find nearby devices. Android 11 and older ask for location instead, which they require to find any Bluetooth device.</p>
    </section>`;
}

export function renderBodySettings() {
  const settings = bodySettings();
  const count = readings().length;
  const { weightUnit } = settings;
  setHtml(
    main,
    html`
    <div class="page-head">
      <h1>${ico('settings')} Body settings</h1>
      <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
    </div>
    <form id="body-settings" autocomplete="off">
      <section class="card">
        <h3>${ico('user')} About you</h3>
        <p class="muted small">Used to work out your body composition when you measure. Earlier readings keep the height they were taken with.</p>
        ${detailsFields(settings)}
      </section>
      <section class="card">
        <h3>${ico('target')} Units &amp; goals</h3>
        <div class="body-fields">
          <label>Weight unit
            <select name="weightUnit">
              <option value="kg" ${weightUnit === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
              <option value="lb" ${weightUnit === 'lb' ? 'selected' : ''}>Pounds (lb)</option>
            </select>
          </label>
          ${numberField({ name: 'goal', label: 'Goal weight', unit: weightUnit, value: shownGoal(settings.goalGrams, weightUnit), min: 0.01, max: 2204 })}
          ${numberField({ name: 'goalBodyFat', label: 'Goal body fat', unit: '%', value: settings.goalBodyFat, ...LIMITS.goalBodyFat })}
        </div>
      </section>
      ${scaleCard(settings)}
      <div class="actions sticky"><button type="submit" class="btn primary big">${ico('save')} Save settings</button></div>
    </form>
    <section class="card">
      <h3>${ico('database')} Import &amp; export</h3>
      <p class="muted small">Readings are part of the app’s own backups on the <a href="#/data">Data page</a>. The CSV here has every reading with every measurement.</p>
      <button type="button" class="btn" id="body-export" ${count ? '' : 'disabled'}>${ico('download')} Export ${countLabel(count)} (CSV)</button>
      <label class="body-import">Import from Weighline
        <input type="file" id="body-import" accept=".json,application/json">
        <small class="muted">A profile backup, or a converted body report (JSON). Readings you already have are skipped.</small>
      </label>
    </section>`,
  );
  bindSettingsForm(settings);

  /** @type {HTMLElement} */ (document.getElementById('body-export')).onclick = exportCsv;
  const input = /** @type {HTMLInputElement} */ (document.getElementById('body-import'));
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('This file is too large.');
      reviewImport(parseImport(await file.text()));
    } catch (err) {
      toast(`Could not import: ${err.message}`, 'error');
    } finally {
      // So the same file can be chosen again.
      input.value = '';
    }
  };
}

/** @param {BodySettings} settings */
function bindSettingsForm(settings) {
  const form = /** @type {HTMLFormElement} */ (document.getElementById('body-settings'));
  const unit = /** @type {HTMLSelectElement} */ (form.elements.namedItem('weightUnit'));
  const goal = /** @type {HTMLInputElement} */ (form.elements.namedItem('goal'));
  let goalUnit = settings.weightUnit;
  // The exact goal behind the rounded number shown, until it is edited.
  let exactGoal = settings.goalGrams;
  goal.oninput = () => {
    exactGoal = goal.value === '' ? null : toGrams(goal.value, goalUnit);
  };
  unit.onchange = () => {
    goalUnit = unit.value === 'lb' ? 'lb' : 'kg';
    goal.value = shownGoal(exactGoal, goalUnit);
    /** @type {HTMLElement} */ (form.querySelector('[data-unit="goal"]')).textContent = goalUnit;
  };

  const save = async () => {
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    try {
      await saveBodySettings({
        ...readDetails(data),
        weightUnit: goalUnit,
        goalGrams: exactGoal,
        goalBodyFat: Number(data.get('goalBodyFat')) || null,
        ...(data.has('scaleId') ? { scaleId: String(data.get('scaleId')) } : {}),
      });
      toast('Body settings saved');
      renderBodySettings();
    } catch (err) {
      toast(`Could not save: ${err.message}`, 'error');
    }
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    save();
  };
  state.onSaveShortcut = save;
}

async function exportCsv() {
  try {
    // The byte order mark makes Excel read the file as UTF-8.
    const content = `\ufeff${readingsCsv(readings(), bodySettings())}`;
    const saved = await saveTextFile({ name: `body-readings-${todayKey()}.csv`, type: 'text/csv', content });
    if (saved) toast('Readings exported');
  } catch (err) {
    toast(`Could not export: ${err.message}`, 'error');
  }
}

/** @param {import('./model/transfer.js').ImportedFile} file */
function reviewImport(file) {
  const settings = bodySettings();
  const found = newReadings(file.readings, readings());
  const skipped = file.readings.length - found.length;
  const hasDetails = Object.keys(file.settings).length > 0;
  const incomplete = !settings.birthDate || settings.sex === null || !settings.heightCm;
  if (!found.length && !hasDetails) {
    toast('You already have every reading in this file.');
    return;
  }
  const [first] = found;
  openDialog({
    title: 'Import readings?',
    body: html`
      <p><strong>${found.length} new ${found.length === 1 ? 'reading' : 'readings'}</strong>${skipped ? `, ${skipped} you already have` : ''}.</p>
      ${
        hasDetails
          ? html`<label class="body-check"><input type="checkbox" name="details" ${incomplete ? 'checked' : ''}> Also use the date of birth, sex, height, unit and goals from this file</label>`
          : ''
      }
      ${
        file.kind === 'report' && first
          ? html`<p class="muted">${fmtMoment(first.at)} · ${first.heightCm} cm. The values come from the file and are not verified.</p>${deviceField(readings())}${measurementList(first, settings, { links: false })}`
          : ''
      }`,
    submitLabel: 'Import',
    onSubmit: async (form) => {
      const data = new FormData(form);
      const useDetails = data.has('details');
      await saveImported(found.map((r) => ({ ...r, ...readDevice(data) })));
      if (useDetails) await saveBodySettings(file.settings);
      closeDialog();
      toast(`Imported ${countLabel(found.length)}`);
      renderBodySettings();
    },
  });
}
