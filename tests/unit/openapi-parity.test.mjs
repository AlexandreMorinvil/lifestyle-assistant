// Keeps docs/openapi.yaml and the route table (src/server/routes.js) in step. The spec is read line by line: under
// `paths:`, a path is a 2-space key, an operation a 4-space HTTP method, and its responses 8-space quoted codes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { routes } from '../../src/server/routes.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

/**
 * @returns {Map<string, { operationId: string | null, statuses: Set<string> }>} Keyed by `METHOD /path/:param`.
 */
function readSpecOperations() {
  const lines = fs.readFileSync(path.join(ROOT, 'docs', 'openapi.yaml'), 'utf8').split(/\r?\n/);
  const operations = new Map();
  let inPaths = false;
  let currentPath = null;
  let current = null;
  for (const line of lines) {
    if (/^\S/.test(line)) {
      inPaths = line === 'paths:';
      currentPath = null;
      current = null;
      continue;
    }
    if (!inPaths) continue;
    let m;
    if ((m = /^ {2}(\/\S*):\s*$/.exec(line))) {
      currentPath = m[1].replace(/\{(\w+)\}/g, ':$1');
      current = null;
    } else if ((m = /^ {4}(\w+):\s*$/.exec(line))) {
      current = null;
      if (METHODS.has(m[1]) && currentPath) {
        const key = `${m[1].toUpperCase()} ${currentPath}`;
        assert.ok(!operations.has(key), `${key} is listed twice in openapi.yaml`);
        current = { operationId: null, statuses: new Set() };
        operations.set(key, current);
      }
    } else if (current && (m = /^ {6}operationId:\s*(\S+)\s*$/.exec(line))) {
      current.operationId = m[1];
    } else if (current && (m = /^ {8}'(\d{3})':\s*$/.exec(line))) {
      current.statuses.add(m[1]);
    }
  }
  return operations;
}

const spec = readSpecOperations();

test('openapi.yaml documents exactly the routes of the route table', () => {
  const fromRoutes = routes.map((r) => `${r.method} ${r.path}`).sort();
  assert.deepEqual([...spec.keys()].sort(), fromRoutes);
});

test('Each operationId is the name of the route handler', () => {
  for (const route of routes) {
    const op = spec.get(`${route.method} ${route.path}`);
    assert.equal(op?.operationId, route.handler.name, `${route.method} ${route.path}`);
  }
});

test('Each operation documents the status codes its route can return', () => {
  for (const route of routes) {
    const key = `${route.method} ${route.path}`;
    const expected = ['200'];
    if (route.auth !== false) expected.push('401');
    if (route.body) expected.push('400', '413', '415');
    if (route.path.includes(':')) expected.push('400', '404');
    const statuses = spec.get(key)?.statuses ?? new Set();
    for (const status of expected) assert.ok(statuses.has(status), `${key} should document ${status}`);
  }
});
