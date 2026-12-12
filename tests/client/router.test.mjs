// Browser tab titles of every route (public/js/core/router.js). The router module has no import-time side effects,
// so it loads in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageTitle } from '../../public/js/core/router.js';
import { shortDate } from '../../public/js/core/dates.js';

const PAST = '2020-01-15';
const FUTURE = '2999-01-15';

/** [hash without '#/', expected title] */
const CASES = [
  ['home', 'Lifestyle Assistant'],
  ['profile', 'Profile · Lifestyle Assistant'],
  ['data', 'Data · Lifestyle Assistant'],
  ['settings', 'Settings · Lifestyle Assistant'],
  ['settings/unknown', 'Settings · Lifestyle Assistant'],
  ['settings/backend', 'Backend connection · Lifestyle Assistant'],
  ['settings/android', 'Android settings · Lifestyle Assistant'],
  ['settings/android/permissions', 'Permissions · Android settings · Lifestyle Assistant'],
  ['settings/android/other', 'Android settings · Lifestyle Assistant'],
  ['settings/sleep', 'Sleep settings · Lifestyle Assistant'],
  ['settings/sleep/objectives', 'Objectives · Sleep settings · Lifestyle Assistant'],
  ['settings/sleep/reminders', 'Sleep reminders · Sleep settings · Lifestyle Assistant'],
  ['settings/sleep/other', 'Sleep settings · Lifestyle Assistant'],
  ['settings/move', 'Goals · Move · Lifestyle Assistant'],
  ['settings/activity', 'Goals · Move · Lifestyle Assistant'],
  ['goals', 'Objectives · Sleep settings · Lifestyle Assistant'],
  ['move', 'Move · Lifestyle Assistant'],
  ['move/overview', 'Move · Lifestyle Assistant'],
  [`move/overview/${PAST}`, `${shortDate(PAST)} · Move · Lifestyle Assistant`],
  [`move/overview/${FUTURE}`, 'Move · Lifestyle Assistant'],
  ['move/overview/not-a-date', 'Move · Lifestyle Assistant'],
  [`move/other/${PAST}`, 'Move · Lifestyle Assistant'],
  ['move/trends', 'Calendar & Trends · Move · Lifestyle Assistant'],
  ['move/stats', 'Calendar & Trends · Move · Lifestyle Assistant'],
  ['move/history', 'Calendar & Trends · Move · Lifestyle Assistant'],
  ['activity', 'Move · Lifestyle Assistant'],
  ['activity/trends', 'Calendar & Trends · Move · Lifestyle Assistant'],
  [`activity/overview/${PAST}`, `${shortDate(PAST)} · Move · Lifestyle Assistant`],
  ['dashboard', 'Sleep · Lifestyle Assistant'],
  [`dashboard/${PAST}`, `${shortDate(PAST)} · Sleep · Lifestyle Assistant`],
  [`dashboard/${FUTURE}`, 'Sleep · Lifestyle Assistant'],
  ['log', 'Sleep · Lifestyle Assistant'],
  [`log/${PAST}`, 'Sleep · Lifestyle Assistant'],
  ['assist', 'Sleep · Lifestyle Assistant'],
  ['stats', 'Sleep · Lifestyle Assistant'],
  ['history', 'Sleep · Lifestyle Assistant'],
];

for (const [hash, expected] of CASES) {
  test(`title of #/${hash}`, () => {
    const [view, arg, sub] = hash.split('/');
    assert.equal(pageTitle(view, arg, sub), expected);
  });
}
