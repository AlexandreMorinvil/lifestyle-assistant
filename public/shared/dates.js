// @ts-check
// Date-key validation shared by the web client and the server. No DOM access so it can be unit-tested.

/**
 * True for a well-formed `YYYY-MM-DD` key that is also a real calendar date (rejects e.g. `2026-13-45`).
 * @param {unknown} key
 * @returns {key is string}
 */
export function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key;
}
