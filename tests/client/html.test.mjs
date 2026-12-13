// The html`` tagged template of public/js/core/dom.js: every value is escaped unless it is already SafeHtml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html, joinHtml, raw, setHtml, SafeHtml } from '../../public/js/core/dom.js';

const str = (/** @type {SafeHtml} */ h) => h.markup;

test('html escapes every interpolated value, in text and in attributes', () => {
  const name = `<img src=x onerror="alert('x')"> & co`;
  const out = html`<p title="${name}">${name}</p>`;
  assert.ok(out instanceof SafeHtml);
  assert.equal(
    str(out),
    '<p title="&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp; co">' +
      '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp; co</p>',
  );
});

test('html keeps the static parts of the template as they are written', () => {
  assert.equal(str(html`<a href="#/x" class='y'>&nbsp;→</a>`), `<a href="#/x" class='y'>&nbsp;→</a>`);
  assert.equal(str(html``), '');
  assert.equal(str(html`plain`), 'plain');
});

test('html inserts nested html and raw() without escaping them again', () => {
  const inner = html`<b>${'a & b'}</b>`;
  assert.equal(str(html`<p>${inner} ${raw('<i>x</i>')}</p>`), '<p><b>a &amp; b</b> <i>x</i></p>');
});

test('html joins arrays, handling each item like a single value', () => {
  const items = ['<x>', 'y'];
  assert.equal(str(html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`), '<ul><li>&lt;x&gt;</li><li>y</li></ul>');
  assert.equal(str(html`${['<a>', raw('<b>'), [1, [2]]]}`), '&lt;a&gt;<b>12');
  assert.equal(str(html`<ul>${[]}</ul>`), '<ul></ul>');
});

test('joinHtml joins markup and text with a separator, escaping the text', () => {
  assert.equal(str(joinHtml([html`<b>1</b>`, 'a<b', 2], ' · ')), '<b>1</b> · a&lt;b · 2');
  assert.equal(str(joinHtml([html`<i>x</i>`, html`<i>y</i>`], html`<br>`)), '<i>x</i><br><i>y</i>');
  assert.equal(str(joinHtml(['a', 'b'], '&')), 'a&amp;b');
  assert.equal(str(joinHtml([], ' · ')), '');
});

test('html prints numbers and booleans, and nothing for null and undefined', () => {
  assert.equal(str(html`${0}|${12.5}|${false}|${true}|${null}|${undefined}|${''}`), '0|12.5|false|true|||');
});

test('raw() wraps trusted markup once and returns SafeHtml unchanged', () => {
  const r = raw('<svg></svg>');
  assert.equal(str(r), '<svg></svg>');
  assert.equal(raw(r), r);
  assert.equal(str(raw(/** @type {any} */ (undefined))), '');
});

test('SafeHtml cannot be confused with a string', () => {
  const h = html`<b>x</b>`;
  assert.equal(typeof h, 'object');
  // A plain template, concatenation or join would hand its markup to code that escapes it again, or to none.
  assert.throws(() => `${h}`, TypeError);
  assert.throws(() => 'a' + h, TypeError);
  assert.throws(() => [h, h].join(''), TypeError);
  assert.throws(() => String(h), TypeError);
  assert.equal(str(html`${'<b>x</b>'}`), '&lt;b&gt;x&lt;/b&gt;');
});

test('setHtml writes SafeHtml and refuses plain strings', () => {
  const el = /** @type {Element} */ (/** @type {unknown} */ ({ innerHTML: '' }));
  setHtml(el, html`<i>${'<b>'}</i>`);
  assert.equal(el.innerHTML, '<i>&lt;b&gt;</i>');
  assert.throws(() => setHtml(el, /** @type {any} */ ('<b>x</b>')), TypeError);
  assert.equal(el.innerHTML, '<i>&lt;b&gt;</i>');
});
