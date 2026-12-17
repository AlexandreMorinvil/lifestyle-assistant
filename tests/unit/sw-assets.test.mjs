// The service worker pre-caches SHELL_ASSETS for offline use. A client file missing from the list is not available
// offline; a listed file that does not exist makes the service worker's install fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readShellAssets } from '../../scripts/sync-version.mjs';

const PUBLIC = path.join(ROOT, 'public');
const FIXED_FILES = ['./index.html', './manifest.webmanifest', './icon.svg'];
const SCRIPT_DIRS = ['js', 'shared'];

const assets = readShellAssets(fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'));

/**
 * Every file with the given extension under public/<dir>, as `./dir/sub/file.ext`.
 * @param {string} dir
 * @param {string} ext
 * @returns {string[]}
 */
function filesUnder(dir, ext) {
  return fs
    .readdirSync(path.join(PUBLIC, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith(ext))
    .map((f) => `./${dir}/${f.split(path.sep).join('/')}`);
}
const stylesheets = filesUnder('css', '.css');

test('SHELL_ASSETS lists every client script, stylesheet and the fixed shell files', () => {
  const expected = [...FIXED_FILES, ...SCRIPT_DIRS.flatMap((dir) => filesUnder(dir, '.js')), ...stylesheets];
  const missing = expected.filter((f) => !assets.includes(f));
  assert.deepEqual(missing, [], 'add these to SHELL_ASSETS in public/sw.js, then run: npm run sync-version');
});

test('every file in SHELL_ASSETS exists', () => {
  const absent = assets.filter((a) => a !== './' && !fs.existsSync(path.join(PUBLIC, a)));
  assert.deepEqual(absent, [], 'remove these from SHELL_ASSETS in public/sw.js or restore the files');
});

// The stylesheets are plain <link> tags (no @import, which loads files one after another). Their order is the
// cascade order: a later file wins over an earlier one at equal specificity.
test('index.html links every stylesheet in public/css, in the documented order', () => {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const linked = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => `./${m[1]}`);
  assert.deepEqual(linked, [
    './css/base.css',
    './css/components.css',
    './css/pages.css',
    './css/sleep.css',
    './css/move.css',
    './css/body.css',
  ]);
  assert.deepEqual([...stylesheets].sort(), [...linked].sort(), 'link each new stylesheet in public/index.html');
});

test('SHELL_ASSETS has no duplicates and includes the start page', () => {
  assert.equal(new Set(assets).size, assets.length);
  assert.ok(assets.includes('./'));
});
