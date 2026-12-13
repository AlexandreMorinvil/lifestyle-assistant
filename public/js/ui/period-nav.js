// @ts-check
// Moving through time: the past-day bar of the Sleep dashboard and Move overview, and the previous / current / next
// buttons of cards that show one week or month.
import * as S from '../../shared/stats.js';
import { ico } from './icons.js';
import { html } from '../core/dom.js';

/**
 * The bar above a past day's hero: a "Past day" badge, links to the day before and after, and a date picker.
 * @param {object} options
 * @param {string} options.viewDate The day shown.
 * @param {string} options.today
 * @param {boolean} options.logged Whether the day has data ("Previously logged day").
 * @param {(key: string) => string} options.hashFor The address of a day on this page.
 * @param {string} options.pickerId The date picker's id, for `wireDayPicker`.
 * @param {string} options.pickerLabel The date picker's accessible name.
 * @returns {import('../core/dom.js').SafeHtml}
 */
export function pastDayBarHtml({ viewDate, today, logged, hashFor, pickerId, pickerLabel }) {
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  return html`
    <div class="hero-past-bar">
      <span class="hero-past-badge">${ico('history')} ${logged ? 'Previously logged day' : 'Past day'}</span>
      <div class="hero-day-nav">
        <a class="btn hero-ghost btn-sm" href="${hashFor(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
        <input type="date" id="${pickerId}" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="${pickerLabel}">
        <a class="btn hero-ghost btn-sm" href="${hashFor(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
      </div>
    </div>`;
}

/**
 * Opens the day chosen in a past-day bar's date picker, if the page shows one.
 * @param {string} pickerId
 * @param {(key: string) => string} hashFor
 */
export function wireDayPicker(pickerId, hashFor) {
  const picker = document.getElementById(pickerId);
  if (!picker) return;
  picker.onchange = (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
    if (ev.target.value) location.hash = hashFor(ev.target.value);
  };
}

/**
 * Previous / "This week" / next buttons for a card that shows one week or month. The page wires the buttons.
 * @param {object} options
 * @param {'week' | 'month'} options.unit
 * @param {{ prev: string, now: string, next: string }} options.ids
 * @param {boolean} options.showNow Show the button back to the current period.
 * @param {boolean} options.nextDisabled
 * @returns {import('../core/dom.js').SafeHtml}
 */
export function periodNavHtml({ unit, ids, showNow, nextDisabled }) {
  return html`
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="${ids.prev}" title="Previous ${unit}" aria-label="Previous ${unit}">←</button>
        ${showNow ? html`<button type="button" class="btn btn-sm" id="${ids.now}">This ${unit}</button>` : ''}
        <button type="button" class="btn btn-sm" id="${ids.next}" title="Next ${unit}" aria-label="Next ${unit}" ${nextDisabled ? 'disabled' : ''}>→</button>
      </div>`;
}
