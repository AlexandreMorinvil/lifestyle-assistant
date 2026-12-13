// Escaping by construction (Plan step 7f): the web client builds markup only with html`` from core/dom.js, which
// escapes every value, and writes it to the page only through setHtml(). These rules keep it that way: no markup in
// plain strings or untagged templates (it would be escaped by html``, or written unescaped by other code), no
// innerHTML and friends outside core/dom.js, and raw() (trusted markup) only where it is allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as espree from 'espree';
import { ROOT } from '../../scripts/sync-version.mjs';

const PUBLIC = path.join(ROOT, 'public');
const DOM = 'js/core/dom.js';
/** Files that may call raw(), and why. Anything else that needs it is worth a second look. */
const RAW_ALLOWED = { 'js/ui/icons.js': 'the SVG paths of the icons, written in that file' };
/** Text that reads as markup: a tag, an entity or an attribute assignment. */
const MARKUP = /<\/?[a-zA-Z!]|&[#a-zA-Z0-9]+;|(^|\s)[a-zA-Z-]+="/;
/** Calls whose string arguments are CSS selectors, not markup. */
const SELECTOR_CALLS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches']);
const HTML_SINKS = new Set(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createContextualFragment', 'write']);

/** Every .js file under public/js and public/shared, relative to public/ with forward slashes. */
function clientFiles() {
  return ['js', 'shared'].flatMap((dir) =>
    fs
      .readdirSync(path.join(PUBLIC, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.js'))
      .map((f) => `${dir}/${f.split(path.sep).join('/')}`),
  );
}

/**
 * Calls `visit(node, parent)` for every node of a syntax tree.
 * @param {any} node
 * @param {(node: any, parent: any) => void} visit
 * @param {any} [parent]
 */
function walk(node, visit, parent = null) {
  visit(node, parent);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child.type === 'string') walk(child, visit, node);
    }
  }
}

const calleeName = (call) => (call.callee.type === 'MemberExpression' ? call.callee.property.name : call.callee.name);

/** Findings of one file, as `file:line: message`. */
function check(file) {
  const ast = espree.parse(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), {
    ecmaVersion: 'latest',
    sourceType: 'module',
    loc: true,
  });
  const found = [];
  const at = (node, msg) => found.push(`${file}:${node.loc.start.line}: ${msg}`);
  walk(ast, (node, parent) => {
    const inSelectorCall = parent?.type === 'CallExpression' && SELECTOR_CALLS.has(calleeName(parent));
    if (node.type === 'TemplateLiteral' && parent?.type !== 'TaggedTemplateExpression' && !inSelectorCall) {
      if (node.quasis.some((q) => MARKUP.test(q.value.cooked))) at(node, 'markup in a template without html``');
    }
    if (node.type === 'TaggedTemplateExpression' && node.tag.name !== 'html') at(node, `template tag ${node.tag.name}`);
    if (node.type === 'Literal' && typeof node.value === 'string' && MARKUP.test(node.value) && !inSelectorCall) {
      const isIconPath = file === 'js/ui/icons.js' && parent?.type === 'Property';
      const isEscapeTable = file === DOM && parent?.type === 'Property';
      if (!isIconPath && !isEscapeTable) at(node, `markup in a string: ${node.value.slice(0, 40)}`);
    }
    if (file !== DOM) {
      if (node.type === 'MemberExpression' && HTML_SINKS.has(node.property.name) && node.property.name !== 'write')
        at(node, `${node.property.name} outside core/dom.js (use setHtml)`);
      if (node.type === 'MemberExpression' && node.property.name === 'write' && node.object.name === 'document')
        at(node, 'document.write');
    }
    if (node.type === 'CallExpression' && node.callee.name === 'raw' && file !== DOM && !(file in RAW_ALLOWED))
      at(node, 'raw() outside the allowed files');
  });
  return found;
}

test('the client builds markup only with html`` and writes it only through setHtml()', () => {
  assert.deepEqual(clientFiles().flatMap(check), []);
});

test('the checks above catch the mistakes they are meant for', () => {
  const dir = path.join(PUBLIC, 'js', '__html-rules-sample__');
  const sample = `${dir}/sample.js`;
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(
      sample,
      [
        "const a = '<b>x</b>';",
        'const b = `<i>${a}</i>`;',
        'document.body.innerHTML = b;',
        'const c = raw(a);',
        'const d = \' title="x"\';',
        "const e = '&nbsp;';",
        // Not markup: a selector, plain text, a tagged template.
        'document.querySelector(`[data-day="${a}"]`);',
        "const f = 'a < b and c > d';",
        'const g = html`<b>${a}</b>`;',
      ].join('\n'),
    );
    const found = check('js/__html-rules-sample__/sample.js').map((f) => f.replace(/^[^:]+:/, ''));
    assert.deepEqual(found, [
      '1: markup in a string: <b>x</b>',
      '2: markup in a template without html``',
      '3: innerHTML outside core/dom.js (use setHtml)',
      '4: raw() outside the allowed files',
      '5: markup in a string:  title="x"',
      '6: markup in a string: &nbsp;',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('esc() is private to core/dom.js: pages escape through html``', () => {
  const source = fs.readFileSync(path.join(PUBLIC, DOM), 'utf8');
  assert.doesNotMatch(source, /export\s+(const|function)\s+esc\b/);
});
