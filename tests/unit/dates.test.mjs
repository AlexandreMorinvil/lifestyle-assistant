import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockTime, isValidDateKey } from '../../public/shared/dates.js';

test('isValidDateKey accepts real calendar dates in YYYY-MM-DD form', () => {
  for (const key of ['2026-06-30', '2026-01-01', '2026-12-31', '2024-02-29', '2000-02-29']) {
    assert.equal(isValidDateKey(key), true, key);
  }
});

test('isValidDateKey rejects impossible dates that have the right shape', () => {
  for (const key of [
    '2026-02-30',
    '2026-13-01',
    '2026-00-10',
    '2026-06-00',
    '2026-06-31',
    '2025-02-29',
    '1900-02-29',
  ]) {
    assert.equal(isValidDateKey(key), false, key);
  }
});

test('isValidDateKey rejects other shapes and non-strings', () => {
  for (const key of ['', '2026-6-30', '2026/06/30', '20260630', ' 2026-06-30', '2026-06-30T00:00', 'abcd-ef-gh']) {
    assert.equal(isValidDateKey(key), false, JSON.stringify(key));
  }
  for (const key of [undefined, null, 20260630, new Date('2026-06-30'), ['2026-06-30']]) {
    assert.equal(isValidDateKey(key), false, String(key));
  }
});

test('clockTime formats the local time of day as HH:MM', () => {
  assert.equal(clockTime(new Date(2026, 5, 30, 7, 5)), '07:05');
  assert.equal(clockTime(new Date(2026, 5, 30, 0, 0, 59)), '00:00');
  assert.equal(clockTime(new Date(2026, 5, 30, 23, 59)), '23:59');
  assert.match(clockTime(), /^([01]\d|2[0-3]):[0-5]\d$/);
});
