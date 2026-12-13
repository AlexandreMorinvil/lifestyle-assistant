// @ts-check
// Date keys for the UI: today's key, display formats and the shared check for keys taken from the URL.
import * as S from '../../shared/stats.js';

export { isValidDateKey } from '../../shared/dates.js';

export const todayKey = () => S.toKey(new Date());
/** @param {string} k */
export const longDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** @param {string} k */
export const shortDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
