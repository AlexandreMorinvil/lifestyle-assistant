// @ts-check
// The Training banner above Progress. It lives in the host page, so it shares the other categories' hero styles.
import { dayHeading, longDate } from '../../core/dates.js';
import { html } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { glance } from './summary.js';

/** @param {number} n */
const sessions = (n) => n + (n === 1 ? ' session' : ' sessions');

export function heroHtml() {
  const { active, today, last, week, month } = glance();
  const message = active
    ? 'A session is in progress. Pick up where you left off.'
    : last === today
      ? 'You trained today. Nice work.'
      : last
        ? 'Last session · ' + dayHeading(last, today)
        : week === null
          ? 'Workouts, plans and progress in one place.'
          : 'No sessions yet. Start your first one from Today.';
  return html`
    <section class="hero hero-training" data-testid="training-hero">
      <h1>Training</h1>
      <p class="muted">${longDate(today)}</p>
      <p class="motivation">${message}</p>
      ${
        week === null || month === null
          ? ''
          : html`<div class="training-hero-pills">
              <span class="training-hero-pill">${ico('calendar')} ${sessions(week)} this week</span>
              <span class="training-hero-pill">${ico('chart')} ${sessions(month)} in 30 days</span>
            </div>`
      }
      <div class="hero-actions">
        <a class="btn primary big" href="#/training/today" data-testid="training-hero-today">
          ${active ? html`${ico('play')} Resume session` : html`${ico('play')} Start a session`}
        </a>
        <a class="btn hero-ghost big" href="#/training/history">${ico('history')} History</a>
      </div>
    </section>`;
}
