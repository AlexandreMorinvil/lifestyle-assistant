// @ts-check
// Date keys for the UI: today's key, display formats and a shape check for keys taken from the URL.
import * as S from '../../shared/stats.js';

export const todayKey = () => S.toKey(new Date());
/** @param {string} k */
export const longDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** @param {string} k */
export const shortDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
/**
 * @param {unknown} k
 * @returns {k is string}
 */
export const isValidDateKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
