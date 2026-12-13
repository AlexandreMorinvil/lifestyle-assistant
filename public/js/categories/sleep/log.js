// @ts-check
// The Sleep daily log form (#/log/<date>).
import * as S from '../../../shared/stats.js';
import { dashboardHash, entries, isLogged, saveEntries } from '../../core/data.js';
import { longDate, shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { radio } from '../../ui/forms.js';
import { ico } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { glance } from './glance.js';

export function renderLog(key) {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) key = todayKey();
  const prev = S.addDays(key, -1),
    next = S.addDays(key, 1);
  const prevEntry = entries()[prev] || {};
  const e = entries()[key] || {};
  const vp = (k) => esc(prevEntry[k] ?? '');
  const v = (k) => esc(e[k] ?? '');
  const today = todayKey();
  const isToday = key === today;
  const dayHeading = isToday
    ? 'Today'
    : key === S.addDays(today, -1)
      ? 'Yesterday'
      : key === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(key);
  const logged = S.hasNightLog(entries(), key) || isLogged(key);

  main.innerHTML = `
  <div class="log-head">
    <a class="btn" href="#/log/${prev}" title="Previous day">←</a>
    <div class="log-title"><h1>${dayHeading}</h1><input type="date" id="pick" value="${key}" max="${today}"></div>
    <a class="btn ${key >= today ? 'disabled' : ''}" href="#/log/${next}" title="Next day">→</a>
  </div>
  <p class="muted center">${longDate(key)} ${logged ? '· <span class="saved-tag">saved</span>' : '· not logged yet'} · <a href="#/assist/${key}" class="assist-inline-link">${ico('sparkles')} Assisted fill</a> · <a href="${dashboardHash(key)}" class="assist-inline-link">View on dashboard</a></p>

  <form id="log" class="log-grid" autocomplete="off">
    <fieldset class="card">
      <legend>${ico('moon')} ${isToday ? 'Yesterday night' : `Night of ${shortDate(prev)}`}</legend>
      <label>Went to sleep at <small class="muted">(${isToday ? 'last night' : shortDate(prev)} – after midnight is fine)</small><input type="time" name="prevBedtime" value="${vp('bedtime')}"></label>
      <label>Screen in bed (minutes)${prevEntry.screenInBedPending && prevEntry.screenInBedMin == null ? `<span class="pill-pending">${ico('clock')} Pending from last night</span>` : ''}<input type="number" min="0" step="5" name="prevScreenInBedMin" value="${vp('screenInBedMin')}"></label>
      <div class="quick" data-target="prevScreenInBedMin">${[0, 15, 30, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      <label>Screen note<input name="prevScreenNote" value="${vp('screenNote')}" placeholder="e.g. tablet, phone"></label>
    </fieldset>

    <fieldset class="card">
      <legend>${ico('sunrise')} ${isToday ? 'This morning' : `Morning of ${shortDate(key)}`}</legend>
      <label>Woke up at<input type="time" name="wake" value="${v('wake')}"></label>
      <label>Got out of bed at<input type="time" name="outOfBed" value="${v('outOfBed')}"></label>
      <div class="field"><span>Was the night disrupted?</span>
        <div class="seg">${radio('disrupted', 'no', 'No', e.disrupted === false)}${radio('disrupted', 'yes', 'Yes', e.disrupted === true)}</div></div>
      <div id="disrupted-min-wrap" ${e.disrupted === true ? '' : 'hidden'}>
        <label>Sleep lost (minutes)<input type="number" min="0" step="5" name="disruptedMin" value="${esc(e.disruptedMin ?? 0)}"></label>
        <div class="quick" data-target="disruptedMin">${[0, 15, 30, 45, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      </div>
      <label>Sleep note<input name="sleepNote" value="${v('sleepNote')}" placeholder="e.g. woken up by noise"></label>
      <label>Nap (minutes)<input type="number" step="5" min="0" name="napMin" value="${esc(S.napMinutes(e) ?? 0)}"></label>
      <div class="quick" data-target="napMin">${[0, 15, 30, 45, 60].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
    </fieldset>

    <fieldset class="card log-tonight">
      <legend>${ico('moon')} ${isToday ? 'This night' : `Night of ${shortDate(key)}`}</legend>
      <p class="log-box-note">${isToday ? "Counts toward tomorrow's sleep score (not today's)." : `Counts toward ${shortDate(next)}'s sleep score.`}</p>
      <label>Went to sleep at <small class="muted">(${isToday ? 'tonight' : shortDate(key)} – after midnight is fine)</small><input type="time" name="tonightBedtime" value="${v('bedtime')}"></label>
      <label>Screen in bed (minutes)${e.screenInBedPending && e.screenInBedMin == null ? `<span class="pill-pending">${ico('clock')} Ask tomorrow morning</span>` : ''}<input type="number" min="0" step="5" name="tonightScreenInBedMin" value="${v('screenInBedMin')}"></label>
      <div class="quick" data-target="tonightScreenInBedMin">${[0, 15, 30, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      <label>Screen note<input name="tonightScreenNote" value="${v('screenNote')}" placeholder="e.g. tablet, phone"></label>
    </fieldset>
  </form>

  <div class="card glance-card preview" id="preview"></div>

  <div class="actions sticky">
    ${logged ? '<button class="btn danger" id="del">Delete day</button>' : '<span></span>'}
    <button class="btn primary big" id="save">${ico('save')} Save ${isToday ? 'today' : shortDate(key)}</button>
  </div>`;

  const form = /** @type {HTMLFormElement} */ (document.getElementById('log'));
  /** @type {HTMLInputElement} */ (document.getElementById('pick')).onchange = (
    /** @type {Event & { target: HTMLInputElement }} */ ev,
  ) => {
    if (ev.target.value) location.hash = `#/log/${ev.target.value}`;
  };
  form.querySelectorAll('.quick').forEach((/** @type {HTMLElement} */ q) =>
    q.addEventListener('click', (ev) => {
      const b = /** @type {Element} */ (ev.target).closest('button');
      if (!b) return;
      /** @type {any} */ (form.elements)[/** @type {string} */ (q.dataset.target)].value = b.dataset.v;
      updatePreview();
    }),
  );
  // Allow un-selecting a segmented radio by clicking it again.
  form.querySelectorAll('.seg input').forEach((/** @type {HTMLInputElement} */ r) => {
    r.addEventListener('mousedown', () => {
      r.dataset.was = /** @type {any} */ (r.checked);
    });
    r.addEventListener('click', () => {
      if (r.dataset.was === 'true') {
        r.checked = false;
        updatePreview();
      }
    });
  });

  const disruptedWrap = /** @type {HTMLElement} */ (document.getElementById('disrupted-min-wrap'));
  function updatePreview() {
    disruptedWrap.hidden = /** @type {any} */ (form.elements).disrupted.value !== 'yes';
    const draft = readForm(form);
    const { prevKey, prevEntry: nextPrev, curEntry: nextCur } = S.mergeNightLog(entries(), key, draft);
    const tmp = { ...entries() };
    if (nextPrev) tmp[prevKey] = nextPrev;
    else delete tmp[prevKey];
    if (nextCur) tmp[key] = nextCur;
    else delete tmp[key];
    /** @type {HTMLElement} */ (document.getElementById('preview')).innerHTML = `
      <div class="card-head">
        <h3>Live sleep score preview</h3>
        <span class="small muted">${isToday ? "Yesterday night's bedtime through this morning's wake-up" : "Previous night's bedtime through this morning's wake-up"}</span>
      </div>
      ${glance(key, tmp)}`;
  }
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  const doSave = async () => {
    const draft = readForm(form);
    if (!Object.keys(draft.night).length && !Object.keys(draft.morning).length && !Object.keys(draft.tonight).length) {
      return toast('Nothing to save yet – fill in at least one field.', 'warn');
    }
    const { prevKey, prevEntry: nextPrev, curEntry: nextCur } = S.mergeNightLog(entries(), key, draft);
    try {
      await saveEntries({ [prevKey]: nextPrev, [key]: nextCur });
    } catch (err) {
      return toast(`Could not save: ${esc(err.message)}`, 'error');
    }
    toast('Saved!');
    renderLog(key);
  };
  /** @type {HTMLElement} */ (document.getElementById('save')).onclick = doSave;
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    doSave();
  });
  state.onSaveShortcut = doSave;

  const del = document.getElementById('del');
  if (del)
    del.onclick = async () => {
      if (!confirm(`Delete the sleep data shown for ${longDate(key)}?`)) return;
      const {
        prevKey,
        prevEntry: nextPrev,
        curEntry: nextCur,
      } = S.mergeNightLog(entries(), key, { night: {}, morning: {}, tonight: {} });
      try {
        await saveEntries({ [prevKey]: nextPrev, [key]: nextCur });
        toast('Day deleted');
        renderLog(key);
      } catch (err) {
        toast(`Could not delete: ${esc(err.message)}`, 'error');
      }
    };
}

/**
 * The bedtime and screen fields of one night of the log form.
 * @param {FormData} f
 * @param {'prev' | 'tonight'} prefix
 */
function readNightFields(f, prefix) {
  /** @type {{ bedtime?: string, screenNote?: string, screenInBedMin?: number }} */
  const out = {};
  const bed = /** @type {string} */ (f.get(`${prefix}Bedtime`) || '').trim();
  if (bed) out.bedtime = bed;
  const screenNote = /** @type {string} */ (f.get(`${prefix}ScreenNote`) || '').trim();
  if (screenNote) out.screenNote = screenNote;
  const screenVal = f.get(`${prefix}ScreenInBedMin`);
  if (screenVal != null && screenVal !== '' && !Number.isNaN(Number(screenVal))) {
    out.screenInBedMin = Number(screenVal);
  }
  return out;
}

/**
 * The log form as the three parts `S.mergeNightLog()` takes: last night, this morning and tonight.
 * @param {HTMLFormElement} form
 */
function readForm(form) {
  const f = new FormData(form);
  const night = readNightFields(f, 'prev');
  const tonight = readNightFields(f, 'tonight');
  /** @type {Record<string, string | number | boolean>} */
  const morning = {};
  for (const k of ['wake', 'outOfBed', 'sleepNote']) {
    const val = /** @type {string} */ (f.get(k) || '').trim();
    if (val) morning[k] = val;
  }
  const napVal = f.get('napMin');
  if (napVal != null && napVal !== '' && !Number.isNaN(Number(napVal))) {
    morning.napMin = Number(napVal);
  }
  if (f.get('disrupted')) morning.disrupted = f.get('disrupted') === 'yes';
  if (morning.disrupted === true) {
    const lost = f.get('disruptedMin');
    if (lost != null && lost !== '' && !Number.isNaN(Number(lost)) && Number(lost) >= 0) {
      morning.disruptedMin = Number(lost);
    }
  }
  return { night, morning, tonight };
}
