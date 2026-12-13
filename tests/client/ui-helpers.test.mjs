// Shared HTML helpers of public/js/ui/ (segmented controls, period navigation). They build strings only, so they
// load in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as forms from '../../public/js/ui/forms.js';
import * as periodNav from '../../public/js/ui/period-nav.js';

// The helpers return SafeHtml (html``); the tests compare its markup.
const segmentedControl = (/** @type {Parameters<typeof forms.segmentedControl>[0]} */ o) =>
  String(forms.segmentedControl(o));
const periodNavHtml = (/** @type {Parameters<typeof periodNav.periodNavHtml>[0]} */ o) =>
  String(periodNav.periodNavHtml(o));
const pastDayBarHtml = (/** @type {Parameters<typeof periodNav.pastDayBarHtml>[0]} */ o) =>
  String(periodNav.pastDayBarHtml(o));

const RANGES = /** @type {const} */ ([
  ['7', '7 days'],
  ['30', '30 days'],
]);

test('segmentedControl marks the active option and escapes values and labels', () => {
  assert.equal(
    segmentedControl({ options: RANGES, active: '30' }),
    '<div class="seg ranges"><button type="button" class="" data-r="7">7 days</button>' +
      '<button type="button" class="active" data-r="30">30 days</button></div>',
  );
  const html = segmentedControl({ options: [['a"b', '<b>x</b>']], active: 'none' });
  assert.match(html, /data-r="a&quot;b">&lt;b&gt;x&lt;\/b&gt;<\/button>/);
  assert.doesNotMatch(html, /active/);
});

test('segmentedControl can be a tab list with its own data attribute and classes', () => {
  const html = segmentedControl({
    options: [
      ['table', 'Table'],
      ['graph', 'Graph'],
    ],
    active: 'graph',
    dataAttr: 'weekly-mode',
    className: 'weekly-mode-toggle',
    tabsLabel: 'Weekly summary view',
  });
  assert.match(html, /^<div class="seg ranges weekly-mode-toggle" role="tablist" aria-label="Weekly summary view">/);
  assert.match(html, /role="tab" aria-selected="false" class="" data-weekly-mode="table">Table</);
  assert.match(html, /role="tab" aria-selected="true" class="active" data-weekly-mode="graph">Graph</);
});

test('periodNavHtml names the period and hides "This …" at the present', () => {
  const ids = { prev: 'p', now: 'n', next: 'x' };
  const past = periodNavHtml({ unit: 'month', ids, showNow: true, nextDisabled: false });
  assert.match(past, /id="p" title="Previous month" aria-label="Previous month"/);
  assert.match(past, /id="n">This month</);
  assert.doesNotMatch(past, /disabled/);
  const present = periodNavHtml({ unit: 'week', ids, showNow: false, nextDisabled: true });
  assert.doesNotMatch(present, /id="n"/);
  assert.match(present, /id="x" title="Next week" aria-label="Next week" disabled>/);
});

test('pastDayBarHtml links the days around the one shown', () => {
  const hashFor = (/** @type {string} */ k) => `#/day/${k}`;
  const base = { today: '2026-06-30', hashFor, pickerId: 'pick', pickerLabel: 'Choose date' };
  const html = pastDayBarHtml({ ...base, viewDate: '2026-06-28', logged: true });
  assert.match(html, /Previously logged day/);
  assert.match(html, /href="#\/day\/2026-06-27" title="Previous day"/);
  assert.match(html, /href="#\/day\/2026-06-29" title="Next day"/);
  assert.match(html, /id="pick" class="hero-date-input" value="2026-06-28" max="2026-06-30" aria-label="Choose date"/);
  const yesterday = pastDayBarHtml({ ...base, viewDate: '2026-06-29', logged: false });
  assert.match(yesterday, /Past day/);
  assert.match(yesterday, /href="#\/day\/2026-06-30" title="Back to today"/);
});
