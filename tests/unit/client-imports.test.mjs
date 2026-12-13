// Structure rules for the web client's ES modules (Plan step 07): no import cycles, imports that only point down the
// layers (app.js and its startup/ modules → core/router → views and categories → ui → core → shared; only a page
// group's routes.js, such as views/settings/routes.js, imports the pages next to it), relative paths only (Capacitor
// serves public/ as files), and a `// @ts-check` header on every module of the new folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../scripts/sync-version.mjs';

const PUBLIC = path.join(ROOT, 'public');
/** Folders under public/js whose modules must start with `// @ts-check` and a description line. */
const CHECKED_DIRS = ['startup', 'core', 'ui', 'views', 'categories'];

/** Every .js file under public/js and public/shared, as a path relative to public/ with forward slashes. */
function clientFiles() {
  return ['js', 'shared'].flatMap((dir) =>
    fs
      .readdirSync(path.join(PUBLIC, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.js'))
      .map((f) => `${dir}/${f.split(path.sep).join('/')}`),
  );
}

const IMPORT_RE = /^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm;

/**
 * The module specifiers a file imports or re-exports.
 * @param {string} file Path relative to public/.
 */
function specifiersOf(file) {
  const source = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  return [...source.matchAll(IMPORT_RE)].map((m) => m[1]);
}

const files = clientFiles();
/** @type {Map<string, string[]>} file → files it imports (relative to public/) */
const graph = new Map(
  files.map((file) => [
    file,
    specifiersOf(file)
      .filter((s) => s.startsWith('.'))
      .map((s) => path.posix.normalize(path.posix.join(path.posix.dirname(file), s))),
  ]),
);

test('client modules import each other by relative path only', () => {
  const bad = files.flatMap((file) =>
    specifiersOf(file)
      .filter((s) => !s.startsWith('./') && !s.startsWith('../'))
      .map((s) => `${file} imports '${s}'`),
  );
  assert.deepEqual(bad, []);
});

test('every relative import points to an existing client file', () => {
  const missing = [...graph].flatMap(([file, deps]) =>
    deps.filter((d) => !graph.has(d)).map((d) => `${file} imports ${d}`),
  );
  assert.deepEqual(missing, []);
});

test('client modules have no import cycles', () => {
  /** @type {Map<string, 'visiting' | 'done'>} */
  const marks = new Map();
  /** @type {string[]} */
  const cycles = [];
  /** @param {string} file @param {string[]} trail */
  const visit = (file, trail) => {
    if (marks.get(file) === 'done') return;
    if (marks.get(file) === 'visiting') {
      cycles.push([...trail.slice(trail.indexOf(file)), file].join(' → '));
      return;
    }
    marks.set(file, 'visiting');
    for (const dep of graph.get(file) ?? []) visit(dep, [...trail, file]);
    marks.set(file, 'done');
  };
  for (const file of files) visit(file, []);
  assert.deepEqual(cycles, []);
});

/**
 * The layer rules: returns why `file` may not import `dep`, or null when it may.
 * @param {string} file
 * @param {string} dep
 */
function layerViolation(file, dep) {
  const isUnder = (/** @type {string} */ p, /** @type {string} */ dir) => p.startsWith(`${dir}/`);
  if (dep === 'js/app.js') return 'app.js is the entry point; nothing imports it';
  if (isUnder(dep, 'js/startup') && file !== 'js/app.js') return 'startup/ is part of app.js: only app.js imports it';
  if (isUnder(file, 'shared') && !isUnder(dep, 'shared'))
    return 'shared/ is used by the server too: it imports only shared/';
  const isPage = (/** @type {string} */ p) => isUnder(p, 'js/views') || isUnder(p, 'js/categories');
  if (
    isUnder(file, 'js/core') &&
    file !== 'js/core/router.js' &&
    (isUnder(dep, 'js/ui') || isPage(dep) || dep === 'js/core/router.js')
  ) {
    return 'core/ is the bottom layer: it does not import ui/, pages or the router';
  }
  if (isUnder(file, 'js/ui') && (isPage(dep) || dep === 'js/core/router.js')) {
    return 'ui/ widgets do not import pages or the router';
  }
  if (isUnder(file, 'js/views') && isUnder(dep, 'js/views')) {
    // A page group's routes.js (views/settings/routes.js) picks one of the pages next to it.
    const folder = path.posix.dirname(file);
    const isGroupRouter = folder !== 'js/views' && path.posix.basename(file) === 'routes.js';
    if (!isGroupRouter || path.posix.dirname(dep) !== folder) {
      return 'views do not import other views: move the shared code into ui/ or core/';
    }
  }
  if (isUnder(file, 'js/categories')) {
    if (file === 'js/categories/registry.js') {
      if (!/^js\/categories\/[^/]+\/index\.js$/.test(dep)) {
        return 'categories/registry.js imports only each category’s index.js';
      }
      return null;
    }
    const category = file.split('/')[2];
    if (isUnder(dep, 'js/views') || (isUnder(dep, 'js/categories') && dep.split('/')[2] !== category)) {
      return 'a category imports only its own folder, ui/ and core/';
    }
  }
  if (
    (file === 'js/app.js' || file === 'js/core/router.js' || isUnder(file, 'js/views')) &&
    isUnder(dep, 'js/categories') &&
    dep !== 'js/categories/registry.js'
  ) {
    return 'app, router and views reach categories only through categories/registry.js';
  }
  return null;
}

test('client imports follow the layers', () => {
  const violations = [...graph].flatMap(([file, deps]) =>
    deps.flatMap((dep) => {
      const why = layerViolation(file, dep);
      return why ? [`${file} → ${dep}: ${why}`] : [];
    }),
  );
  assert.deepEqual(violations, []);
});

test('app.js and the modules in the new client folders start with // @ts-check and a description', () => {
  const bad = files
    .filter((f) => f === 'js/app.js' || CHECKED_DIRS.some((dir) => f.startsWith(`js/${dir}/`)))
    .filter((f) => {
      const [first, second] = fs.readFileSync(path.join(PUBLIC, f), 'utf8').split(/\r?\n/);
      return first !== '// @ts-check' || !second?.startsWith('// ');
    });
  assert.deepEqual(bad, []);
});

test('tsconfig.json type-checks app.js and the new client folders', () => {
  const tsconfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'tsconfig.json'), 'utf8'));
  const missing = ['public/js/app.js', ...CHECKED_DIRS.map((dir) => `public/js/${dir}/**/*.js`)].filter(
    (g) => !tsconfig.include.includes(g),
  );
  assert.deepEqual(missing, []);
});
