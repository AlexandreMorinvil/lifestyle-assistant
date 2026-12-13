// @ts-check
// Date keys for the UI: today's key, display formats, day headings, the shared check for keys taken from the URL and clock times.
import * as S from '../../shared/stats.js';

export { clockTime, isValidDateKey } from '../../shared/dates.js';

export const todayKey = () => S.toKey(new Date());
/** @param {string} k */
export const longDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** @param {string} k */
export const shortDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
/**
 * A day's page heading: "Today", "Yesterday", "Day before yesterday", or its short date.
 * @param {string} k
 * @param {string} [today]
 */
export const dayHeading = (k, today = todayKey()) =>
  k === today
    ? 'Today'
    : k === S.addDays(today, -1)
      ? 'Yesterday'
      : k === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(k);
