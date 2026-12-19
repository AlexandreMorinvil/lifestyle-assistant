// Browser tab titles and canonical route resolution / legacy redirects (public/js/core/router.js).
// The router module has no import-time side effects, so it loads in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageTitle, resolveHash } from '../../public/js/core/router.js';
import { shortDate } from '../../public/js/core/dates.js';

const PAST = '2020-01-15';
const FUTURE = '2999-01-15';

/** [hash without '#/', expected title] */
const TITLE_CASES = [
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
  ['settings/move', 'Walk settings · Lifestyle Assistant'],
  ['settings/move/objectives', 'Objectives · Walk settings · Lifestyle Assistant'],
  ['settings/move/counting', 'Automatic counting · Walk settings · Lifestyle Assistant'],
  ['settings/move/other', 'Walk settings · Lifestyle Assistant'],
  ['settings/activity', 'Walk settings · Lifestyle Assistant'],
  ['goals', 'Objectives · Sleep settings · Lifestyle Assistant'],
  ['move', 'Walk · Lifestyle Assistant'],
  ['move/overview', 'Walk · Lifestyle Assistant'],
  [`move/overview/${PAST}`, `${shortDate(PAST)} · Walk · Lifestyle Assistant`],
  [`move/overview/${FUTURE}`, 'Walk · Lifestyle Assistant'],
  ['move/overview/not-a-date', 'Walk · Lifestyle Assistant'],
  [`move/other/${PAST}`, 'Walk · Lifestyle Assistant'],
  ['move/trends', 'Calendar & Trends · Walk · Lifestyle Assistant'],
  ['move/stats', 'Calendar & Trends · Walk · Lifestyle Assistant'],
  ['move/history', 'Calendar & Trends · Walk · Lifestyle Assistant'],
  ['activity', 'Walk · Lifestyle Assistant'],
  ['activity/trends', 'Calendar & Trends · Walk · Lifestyle Assistant'],
  [`activity/overview/${PAST}`, `${shortDate(PAST)} · Walk · Lifestyle Assistant`],
  ['sleep', 'Sleep · Lifestyle Assistant'],
  ['sleep/dashboard', 'Sleep · Lifestyle Assistant'],
  [`sleep/dashboard/${PAST}`, `${shortDate(PAST)} · Sleep · Lifestyle Assistant`],
  [`sleep/dashboard/${FUTURE}`, 'Sleep · Lifestyle Assistant'],
  ['sleep/log', 'Sleep · Lifestyle Assistant'],
  [`sleep/log/${PAST}`, 'Sleep · Lifestyle Assistant'],
  ['sleep/assist', 'Sleep · Lifestyle Assistant'],
  ['sleep/stats', 'Sleep · Lifestyle Assistant'],
  ['sleep/history', 'Sleep · Lifestyle Assistant'],
  ['dashboard', 'Sleep · Lifestyle Assistant'],
  [`dashboard/${PAST}`, `${shortDate(PAST)} · Sleep · Lifestyle Assistant`],
  [`dashboard/${FUTURE}`, 'Sleep · Lifestyle Assistant'],
  ['log', 'Sleep · Lifestyle Assistant'],
  [`log/${PAST}`, 'Sleep · Lifestyle Assistant'],
  ['assist', 'Sleep · Lifestyle Assistant'],
  ['stats', 'Sleep · Lifestyle Assistant'],
  ['history', 'Sleep · Lifestyle Assistant'],
];

for (const [hash, expected] of TITLE_CASES) {
  test(`title of #/${hash}`, () => {
    const [view, arg, sub] = hash.split('/');
    assert.equal(pageTitle(view, arg, sub), expected);
    assert.equal(pageTitle(`#/${hash}`), expected);
  });
}

/** [legacy hash, expected canonical hash] */
const REDIRECT_CASES = [
  ['#/dashboard', '#/sleep/dashboard'],
  [`#/dashboard/${PAST}`, `#/sleep/dashboard/${PAST}`],
  ['#/stats', '#/sleep/stats'],
  ['#/history', '#/sleep/history'],
  ['#/log', '#/sleep/log'],
  [`#/log/${PAST}`, `#/sleep/log/${PAST}`],
  ['#/assist', '#/sleep/assist'],
  [`#/assist/${PAST}`, `#/sleep/assist/${PAST}`],
  ['#/goals', '#/settings/sleep/objectives'],
  ['#/sleep', '#/sleep/dashboard'],
  ['#/move', '#/move/overview'],
  ['#/activity', '#/move/overview'],
  ['#/activity/overview', '#/move/overview'],
  [`#/activity/overview/${PAST}`, `#/move/overview/${PAST}`],
  ['#/activity/trends', '#/move/trends'],
  ['#/activity/stats', '#/move/trends'],
  ['#/activity/history', '#/move/trends'],
  [`#/activity/log/${PAST}`, `#/move/log/${PAST}`],
  ['#/move/stats', '#/move/trends'],
  ['#/move/history', '#/move/trends'],
  ['#/settings/activity', '#/settings/move'],
];

for (const [legacy, canonical] of REDIRECT_CASES) {
  test(`legacy URL ${legacy} resolves to ${canonical}`, () => {
    const res = resolveHash(legacy);
    assert.equal(res.canonicalHash, canonical);
    assert.equal(res.redirected, true);
  });
}

test('canonical URLs do not trigger a redirect', () => {
  for (const hash of [
    '#/home',
    '#/profile',
    '#/data',
    '#/settings',
    '#/settings/sleep',
    '#/settings/sleep/objectives',
    '#/settings/sleep/reminders',
    '#/settings/move',
    '#/settings/move/objectives',
    '#/settings/move/counting',
    '#/sleep/dashboard',
    `#/sleep/dashboard/${PAST}`,
    '#/sleep/stats',
    '#/sleep/history',
    '#/sleep/log',
    '#/sleep/assist',
    '#/move/overview',
    `#/move/overview/${PAST}`,
    '#/move/trends',
    '#/move/log',
  ]) {
    const res = resolveHash(hash);
    assert.equal(res.canonicalHash, hash);
    assert.equal(res.redirected, false);
  }
});
