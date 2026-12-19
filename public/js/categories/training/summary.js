// @ts-check
// Home uses only workout start times. The full application loads when the category opens.
import { addDays, toKey } from '../../../shared/stats.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { html, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';

/** @typedef {{completed: string[], active: boolean}} Summary */
const KEY = 'la.training.summary';
/** @type {Summary | null} */
let summary = null;
let connected = false;
let refresh = () => {};

/** @param {Summary} value */
function save(value) {
  if (JSON.stringify(summary) === JSON.stringify(value)) return;
  summary = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* Optional offline preview. */
  }
  refresh();
}

/** @param {Summary} value */
export function updateSummary(value) {
  connected = true;
  save(value);
}

/**
 * @param {{getRoute:()=>any,refreshHome:()=>void}} ctx
 * @param {(path:string)=>Promise<Summary>} request
 */
export function setupSummary({ getRoute, refreshHome }, request) {
  const home = () => getRoute().view === 'home';
  refresh = () => {
    if (home() && state.doc) refreshHome();
  };
  try {
    const cached = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (Array.isArray(cached?.completed) && cached.completed.every((iso) => Number.isFinite(Date.parse(iso))))
      summary = cached;
  } catch {
    /* A damaged cache can be replaced on the next fetch. */
  }
  const pull = async () => {
    if (connected || !home()) return;
    try {
      const value = await request('summary');
      if (!connected && Array.isArray(value.completed)) save(value);
    } catch {
      /* Offline or no backend configured. */
    }
  };
  window.addEventListener('hashchange', pull);
  window.addEventListener('online', pull);
  window.addEventListener('focus', pull);
  void pull();
}

const days = () => (summary?.completed ?? []).map((iso) => toKey(new Date(iso))).sort();

/** True while a workout is open on any synced device, as last reported. */
export const sessionActive = () => Boolean(summary?.active);

/**
 * What Home and the Training banner show. Counts are null until a first summary arrives.
 * @returns {{active: boolean, today: string, last: string | null, week: number | null, month: number | null}}
 */
export function glance() {
  const today = todayKey();
  const monday = addDays(today, -((new Date().getDay() + 6) % 7));
  const completed = days();
  /** @param {string} start */
  const count = (start) => (summary ? completed.filter((day) => day >= start && day <= today).length : null);
  return {
    active: sessionActive(),
    today,
    last: completed.at(-1) ?? null,
    week: count(monday),
    month: count(addDays(today, -29)),
  };
}

/** @type {import('../../../shared/types.js').CategoryHomeCard} */
export const homeCard = {
  status: () => {
    if (summary?.active) return { text: 'Session in progress', tone: 'active' };
    const last = days().at(-1);
    return {
      text: last ? 'Last session · ' + shortDate(last) : summary ? 'No sessions yet' : 'Workouts & plans',
      tone: 'muted',
    };
  },
  metrics: () => {
    const { week, month } = glance();
    return [
      { label: 'This week', value: week === null ? '—' : String(week) },
      { label: 'Last 30 days', value: month === null ? '—' : String(month) },
    ];
  },
  summary: {
    subtitle: 'Completed sessions – last 12 months',
    render(container) {
      if (!container) return;
      const now = new Date();
      const completed = days();
      const months = Array.from({ length: 12 }, (_, i) => {
        const date = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
        const key = toKey(date).slice(0, 7);
        return {
          label: date.toLocaleString(undefined, { month: 'short' }),
          count: completed.filter((day) => day.startsWith(key)).length,
        };
      });
      const max = Math.max(...months.map((m) => m.count), 1);
      setHtml(
        container,
        html`<div class="training-months">${months.map((m) => html`<div><b>${summary ? m.count : '—'}</b><i style="height:${(m.count * 90) / max}px"></i>${m.label}</div>`)}</div>`,
      );
    },
  },
};
