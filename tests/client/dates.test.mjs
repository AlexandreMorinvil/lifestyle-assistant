// Day headings of the Sleep log, Sleep dashboard and Move overview (public/js/core/dates.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayHeading, shortDate } from '../../public/js/core/dates.js';

test('dayHeading names today and the two days before it, and dates the rest', () => {
  const today = '2026-06-30';
  assert.equal(dayHeading('2026-06-30', today), 'Today');
  assert.equal(dayHeading('2026-06-29', today), 'Yesterday');
  assert.equal(dayHeading('2026-06-28', today), 'Day before yesterday');
  assert.equal(dayHeading('2026-06-27', today), shortDate('2026-06-27'));
  // Across a month boundary.
  assert.equal(dayHeading('2026-06-30', '2026-07-01'), 'Yesterday');
  assert.equal(dayHeading('2026-06-29', '2026-07-01'), 'Day before yesterday');
});
