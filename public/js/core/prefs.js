// @ts-check
// UI preferences kept in localStorage on this device only: the home page layout and which cards are collapsed.
import { state } from './state.js';

const HOME_VIEW_KEY = 'homeView';
function getSavedHomeView() {
  try {
    return localStorage.getItem(HOME_VIEW_KEY) === 'summary' ? 'summary' : 'categories';
  } catch {
    return 'categories';
  }
}
/** @param {string} mode */
export function saveHomeView(mode) {
  state.homeView = mode === 'summary' ? 'summary' : 'categories';
  try {
    localStorage.setItem(HOME_VIEW_KEY, state.homeView);
  } catch {
    /* storage full or unavailable: the preference just is not persisted */
  }
}

const CARD_STATES_KEY = 'collapsibleCards';
/** @type {Record<string, boolean>} */
const DEFAULT_CARD_OPEN = {
  'body.report.measurements': false,
  'sleep.dash.streaks': false,
  'sleep.dash.insights': false,
  'move.overview.timeline': false,
};
function loadCardStates() {
  try {
    const raw = localStorage.getItem(CARD_STATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
/** @param {string} id */
export function isCardOpen(id) {
  if (typeof state.cardOpen[id] === 'boolean') return state.cardOpen[id];
  return DEFAULT_CARD_OPEN[id] ?? true;
}
/**
 * @param {string} id
 * @param {boolean} open
 */
export function setCardOpen(id, open) {
  state.cardOpen[id] = Boolean(open);
  try {
    localStorage.setItem(CARD_STATES_KEY, JSON.stringify(state.cardOpen));
  } catch {
    /* storage full or unavailable: the preference just is not persisted */
  }
}

/** Reads the saved preferences into `state`. Called once at startup, before the first render. */
export function loadPrefs() {
  state.homeView = getSavedHomeView();
  state.cardOpen = loadCardStates();
}
