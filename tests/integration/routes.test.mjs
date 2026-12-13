import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRoute } from '../../src/server/router.js';
import { routes } from '../../src/server/routes.js';
import { jsonRequest, startTestServer } from '../helpers/server.mjs';

test('Every route compiles, and no two routes share a method and path', () => {
  const seen = new Set();
  for (const route of routes) {
    compileRoute(route);
    const key = `${route.method} ${route.path}`;
    assert.ok(!seen.has(key), `duplicate route ${key}`);
    seen.add(key);
  }
});

test('compileRoute extracts parameters and refuses a parameter without a declared shape', () => {
  const route = compileRoute({ method: 'GET', path: '/api/v1/entries/:dateKey', handler: () => ({}) });
  assert.deepEqual(route.paramNames, ['dateKey']);
  assert.equal(route.pattern.exec('/api/v1/entries/2026-12-13')?.[1], '2026-12-13');
  assert.equal(route.pattern.exec('/api/v1/entries/today'), null);
  assert.equal(route.pattern.exec('/api/v1/entries/2026-12-13/extra'), null);
  assert.throws(() => compileRoute({ method: 'GET', path: '/api/v1/things/:id', handler: () => ({}) }), /:id/);
});

test('A known path with another method gives 405 with an Allow header', async () => {
  const srv = await startTestServer();
  try {
    const put = await fetch(`${srv.baseUrl}/api/v1/settings`, jsonRequest('PUT', {}));
    assert.equal(put.status, 405);
    assert.equal(put.headers.get('allow'), 'GET, PATCH, OPTIONS');
    assert.deepEqual(await put.json(), { error: 'Method not allowed' });

    const post = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-13`, jsonRequest('POST', {}));
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, PATCH, DELETE, OPTIONS');

    const health = await fetch(`${srv.baseUrl}/api/v1/health`, { method: 'DELETE' });
    assert.equal(health.status, 405);
    assert.equal(health.headers.get('allow'), 'GET, OPTIONS');
  } finally {
    await srv.cleanup();
  }
});

test('Unknown paths, and entry paths that are not dates, give 404; impossible dates give 400', async () => {
  const srv = await startTestServer();
  try {
    for (const p of ['/api/v1/nothing', '/api/v2/health', '/api/v1/entries/today', '/api/v1/entries/2026-12-13/x']) {
      const res = await fetch(`${srv.baseUrl}${p}`);
      assert.equal(res.status, 404, p);
      assert.deepEqual(await res.json(), { error: 'API endpoint not found' });
    }
    const impossible = await fetch(`${srv.baseUrl}/api/v1/entries/2026-02-30`);
    assert.equal(impossible.status, 400);
    assert.deepEqual(await impossible.json(), { error: 'Invalid date: 2026-02-30' });
  } finally {
    await srv.cleanup();
  }
});

test('With a token configured, callers without it get 401 for any path except the public health check', async () => {
  const token = 'b'.repeat(40);
  const srv = await startTestServer({ apiToken: token });
  try {
    for (const [method, p] of [
      ['GET', '/api/v1/nothing'],
      ['PUT', '/api/v1/settings'],
      ['DELETE', '/api/v1/health'],
      ['GET', '/api/v1/export'],
    ]) {
      const res = await fetch(`${srv.baseUrl}${p}`, { method });
      assert.equal(res.status, 401, `${method} ${p}`);
    }
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/health`)).status, 200);

    const auth = { Authorization: `Bearer ${token}` };
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/nothing`, { headers: auth })).status, 404);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/settings`, { method: 'PUT', headers: auth })).status, 405);
  } finally {
    await srv.cleanup();
  }
});
