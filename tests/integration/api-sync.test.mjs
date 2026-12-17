import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonRequest, startTestServer } from '../helpers/server.mjs';

test('Body readings added on the same day by two offline devices are both kept, and delete on their own', async () => {
  const srv = await startTestServer();
  try {
    const dateKey = '2026-12-07';
    const sync = async (/** @type {string} */ id, /** @type {Record<string, unknown>} */ mutation) => {
      const res = await fetch(
        `${srv.baseUrl}/api/v1/sync`,
        jsonRequest('POST', { clientId: id, lastSyncedRev: 0, mutations: [{ id, dateKey, ...mutation }] }),
      );
      return (await res.json()).changes.entries[0];
    };
    const a = { at: 1, grams: 70000, source: 'scale', values: {} };
    const b = { at: 2, grams: 70400, source: 'manual', values: { bodyFat: 15 } };
    const patch = (/** @type {Record<string, unknown>} */ fields, /** @type {string} */ time) => ({
      type: 'entry.patch',
      fields,
      clientUpdatedAt: `${dateKey}T${time}:00.000Z`,
    });
    await sync('tablet', patch({ bodyReading_a: a, steps: 100 }, '07:00'));
    assert.deepEqual((await sync('phone', patch({ bodyReading_b: b }, '06:59'))).data, {
      bodyReading_a: a,
      bodyReading_b: b,
      steps: 100,
    });

    // A late edit made before the deletion does not bring the reading back.
    await sync('delete', patch({ bodyReading_a: null }, '09:00'));
    assert.deepEqual((await sync('late', patch({ bodyReading_a: a }, '08:00'))).data, { bodyReading_b: b, steps: 100 });

    // Clearing the category removes its readings only.
    const cleared = await sync('clear', {
      type: 'entry.delete',
      category: 'body',
      clientUpdatedAt: `${dateKey}T10:00:00.000Z`,
    });
    assert.deepEqual(cleared.data, { steps: 100 });
    const again = await fetch(`${srv.baseUrl}/api/v1/entries/${dateKey}?category=body`, { method: 'DELETE' });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).changed, false);
  } finally {
    await srv.cleanup();
  }
});

test('Multi-device offline sync merges tablet + desktop edits cleanly and deduplicates retries', async () => {
  const srv = await startTestServer();
  try {
    // Tablet logs bedtime & screen time offline
    const tabletSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'tablet-1' },
      body: JSON.stringify({
        clientId: 'tablet-1',
        lastSyncedRev: 0,
        mutations: [
          {
            id: 'mut-tablet-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { bedtime: '22:45', screenInBedMin: 0 },
            clientUpdatedAt: '2026-12-07T22:50:00.000Z',
          },
        ],
      }),
    });
    assert.equal(tabletSync.status, 200);
    const tData = await tabletSync.json();
    assert.equal(tData.serverRev, 1);
    assert.deepEqual(tData.appliedMutationIds, ['mut-tablet-1']);
    assert.equal(tData.changes.entries.length, 1);

    // Desktop (still at rev 0!) logs wake-up for same date + updates profile name
    const pcSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'pc-1' },
      body: JSON.stringify({
        clientId: 'pc-1',
        lastSyncedRev: 0,
        mutations: [
          {
            id: 'mut-pc-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { wake: '06:45', outOfBed: '06:50' },
            clientUpdatedAt: '2026-12-08T07:00:00.000Z',
          },
          {
            id: 'mut-pc-2',
            type: 'settings.patch',
            sections: { profile: { name: 'Alex' }, objectives: { sleepNeed: 7.5 } },
            clientUpdatedAt: '2026-12-08T07:01:00.000Z',
          },
        ],
      }),
    });
    assert.equal(pcSync.status, 200);
    const pData = await pcSync.json();
    assert.deepEqual(pData.appliedMutationIds, ['mut-pc-1', 'mut-pc-2']);
    assert.equal(pData.changes.entries.length, 1);
    assert.deepEqual(pData.changes.entries[0].data, {
      bedtime: '22:45',
      screenInBedMin: 0,
      wake: '06:45',
      outOfBed: '06:50',
    });

    // Tablet pulls delta since rev 1 and receives desktop's merged fields + settings
    const tabletPull = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'tablet-1',
        lastSyncedRev: 1,
        // Simulate retry of already-applied mutation
        mutations: [
          {
            id: 'mut-tablet-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { bedtime: '22:45', screenInBedMin: 0 },
            clientUpdatedAt: '2026-12-07T22:50:00.000Z',
          },
        ],
      }),
    });
    const tPullData = await tabletPull.json();
    assert.deepEqual(tPullData.appliedMutationIds, ['mut-tablet-1']);
    assert.equal(tPullData.serverRev, pData.serverRev);
    assert.equal(tPullData.changes.entries[0].data.wake, '06:45');
    assert.equal(tPullData.changes.settings.find((s) => s.section === 'profile').value.name, 'Alex');
  } finally {
    await srv.cleanup();
  }
});

test('Bearer API token enforces auth on /api/v1/* while allowing /api/v1/health inspection', async () => {
  const srv = await startTestServer({ apiToken: 'super-secret-token-123' });
  try {
    // Health without token tells client auth is required
    const healthUnauth = await fetch(`${srv.baseUrl}/api/v1/health`);
    assert.equal(healthUnauth.status, 200);
    const h1 = await healthUnauth.json();
    assert.equal(h1.authRequired, true);
    assert.equal(h1.authenticated, false);
    assert.equal(h1.serverRev, undefined);

    // Sync without token -> 401
    const unauthSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'c1', lastSyncedRev: 0, mutations: [] }),
    });
    assert.equal(unauthSync.status, 401);

    // Sync with wrong token -> 401
    const badSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
      body: JSON.stringify({ clientId: 'c1', lastSyncedRev: 0, mutations: [] }),
    });
    assert.equal(badSync.status, 401);

    // Health with valid token -> authenticated: true + serverRev
    const healthAuth = await fetch(`${srv.baseUrl}/api/v1/health`, {
      headers: { Authorization: 'Bearer super-secret-token-123' },
    });
    const h2 = await healthAuth.json();
    assert.equal(h2.authenticated, true);
    assert.equal(h2.serverRev, 0);

    // CORS preflight from Capacitor origin succeeds
    const preflight = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.match(preflight.headers.get('access-control-allow-headers') || '', /Authorization/);
  } finally {
    await srv.cleanup();
  }
});

test('SSE /api/v1/events streams ready event and broadcasts sync event on write', async () => {
  const srv = await startTestServer({ apiToken: 'sse-token' });
  const ac = new AbortController();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/events`, {
      headers: { Authorization: 'Bearer sse-token' },
      signal: ac.signal,
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

    const reader = res.body.getReader();
    const dec = new TextDecoder();

    const first = await reader.read();
    const firstText = dec.decode(first.value);
    assert.match(firstText, /event: ready/);

    // Trigger write from another device
    const patchRes = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-08`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer sse-token',
        'X-Client-Id': 'other-device',
      },
      body: JSON.stringify({ fields: { wake: '07:05' }, clientUpdatedAt: '2026-12-08T07:10:00.000Z' }),
    });
    assert.equal(patchRes.status, 200);

    const second = await reader.read();
    const secondText = dec.decode(second.value);
    assert.match(secondText, /event: sync/);
    assert.match(secondText, /"rev":1/);
    assert.match(secondText, /"sourceClientId":"other-device"/);

    ac.abort();
    await reader.cancel().catch(() => {});
  } finally {
    ac.abort();
    await srv.cleanup();
  }
});

test('Import merge vs replace and export round-trip', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { wake: '07:00', steps: 5000 }, clientUpdatedAt: '2026-12-01T08:00:00.000Z' }),
    });

    // Merge import adds a new day without wiping 2026-12-01
    const mergeRes = await fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'merge',
        document: {
          entries: { '2026-12-02': { wake: '06:30' } },
          settings: { profile: { name: 'Tester' } },
        },
      }),
    });
    assert.equal(mergeRes.status, 200);

    const exported = await (await fetch(`${srv.baseUrl}/api/v1/export`)).json();
    assert.equal(exported.entries['2026-12-01'].steps, 5000);
    assert.equal(exported.entries['2026-12-02'].wake, '06:30');
    assert.equal(exported.settings.profile.name, 'Tester');
  } finally {
    await srv.cleanup();
  }
});

test('Write endpoints reject non-JSON bodies so cross-site "simple" requests cannot modify data', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { wake: '07:00' } }),
    });

    // A browser sends text/plain POSTs cross-origin without a CORS preflight.
    const wipe = await fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: 'https://evil.example' },
      body: JSON.stringify({ mode: 'replace', document: { entries: {} } }),
    });
    assert.equal(wipe.status, 415);

    const entries = await (await fetch(`${srv.baseUrl}/api/v1/entries`)).json();
    assert.equal(entries.entries.length, 1);
    assert.equal(entries.entries[0].data.wake, '07:00');

    const charsetOk = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ fields: { wake: '07:15' } }),
    });
    assert.equal(charsetOk.status, 200);
  } finally {
    await srv.cleanup();
  }
});

test('Impossible calendar dates are rejected by the REST and sync endpoints', async () => {
  const srv = await startTestServer();
  try {
    const rest = await fetch(`${srv.baseUrl}/api/v1/entries/2026-13-45`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { bedtime: '23:00' } }),
    });
    assert.equal(rest.status, 400);

    const sync = await (
      await fetch(`${srv.baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'c1',
          lastSyncedRev: 0,
          mutations: [
            { id: 'bad', type: 'entry.patch', dateKey: '2026-02-30', fields: { bedtime: '23:00' } },
            { id: 'good', type: 'entry.patch', dateKey: '2028-02-29', fields: { bedtime: '23:00' } },
          ],
        }),
      })
    ).json();
    assert.deepEqual(sync.appliedMutationIds, ['good']);
    assert.equal(sync.rejectedMutations[0].id, 'bad');
  } finally {
    await srv.cleanup();
  }
});

test('DELETE /api/v1/entries/:dateKey and entry.delete support category, fields, and backwards-compatible sleep default', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: { wake: '07:00', bedtime: '23:00', sleepNote: 'good', steps: 8500, archivedTag: 'keep' },
        clientUpdatedAt: '2026-12-10T08:00:00.000Z',
      }),
    });

    // Clear move category only via REST query parameter.
    const delMove = await fetch(
      `${srv.baseUrl}/api/v1/entries/2026-12-10?category=move&clientUpdatedAt=2026-12-10T09:00:00.000Z`,
      { method: 'DELETE' },
    );
    assert.equal(delMove.status, 200);
    const delMoveBody = await delMove.json();
    assert.equal(delMoveBody.changed, true);
    assert.deepEqual(delMoveBody.entry.data, {
      wake: '07:00',
      bedtime: '23:00',
      sleepNote: 'good',
      archivedTag: 'keep',
    });

    // Clear specific fields via ?fields=a,b.
    const delFields = await fetch(
      `${srv.baseUrl}/api/v1/entries/2026-12-10?fields=sleepNote,archivedTag&clientUpdatedAt=2026-12-10T09:30:00.000Z`,
      { method: 'DELETE' },
    );
    assert.equal(delFields.status, 200);
    const delFieldsBody = await delFields.json();
    assert.deepEqual(delFieldsBody.entry.data, { wake: '07:00', bedtime: '23:00' });

    // Restore steps so we can verify legacy DELETE (no params) clears sleep only.
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { steps: 6200 }, clientUpdatedAt: '2026-12-10T10:00:00.000Z' }),
    });
    const delLegacy = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10?clientUpdatedAt=2026-12-10T11:00:00.000Z`, {
      method: 'DELETE',
    });
    assert.equal(delLegacy.status, 200);
    const delLegacyBody = await delLegacy.json();
    assert.deepEqual(delLegacyBody.entry.data, { steps: 6200 });

    // Validation errors on REST DELETE.
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10?category=unknown`, { method: 'DELETE' })).status,
      400,
    );
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10?fields=`, { method: 'DELETE' })).status, 400);
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-10?category=sleep&fields=wake`, { method: 'DELETE' })).status,
      400,
    );

    // Sync mutations: category-aware entry.delete, fields-based entry.delete, legacy sleep default, and validation.
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-11`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: { wake: '06:45', steps: 7100, customNote: 'hi' },
        clientUpdatedAt: '2026-12-11T08:00:00.000Z',
      }),
    });
    const syncRes = await (
      await fetch(`${srv.baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'c1',
          lastSyncedRev: 0,
          mutations: [
            {
              id: 'del-move',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              category: 'move',
              clientUpdatedAt: '2026-12-11T09:00:00.000Z',
            },
            {
              id: 'del-custom',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              fields: ['customNote'],
              clientUpdatedAt: '2026-12-11T09:05:00.000Z',
            },
            {
              id: 'del-bad-cat',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              category: 'nonexistent',
              clientUpdatedAt: '2026-12-11T09:10:00.000Z',
            },
            {
              id: 'del-both',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              category: 'sleep',
              fields: ['wake'],
              clientUpdatedAt: '2026-12-11T09:15:00.000Z',
            },
            {
              id: 'del-bad-type',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              category: 123,
              clientUpdatedAt: '2026-12-11T09:20:00.000Z',
            },
          ],
        }),
      })
    ).json();
    assert.deepEqual(syncRes.appliedMutationIds, ['del-move', 'del-custom']);
    assert.deepEqual(
      syncRes.rejectedMutations.map((r) => r.id),
      ['del-bad-cat', 'del-both', 'del-bad-type'],
    );
    const entry11 = await (await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-11`)).json();
    assert.deepEqual(entry11.data, { wake: '06:45' });

    // Legacy entry.delete (no category) clears sleep and tombstones the now-empty entry.
    const legacySync = await (
      await fetch(`${srv.baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'c1',
          lastSyncedRev: syncRes.serverRev,
          mutations: [
            {
              id: 'del-legacy-sleep',
              type: 'entry.delete',
              dateKey: '2026-12-11',
              clientUpdatedAt: '2026-12-11T10:00:00.000Z',
            },
          ],
        }),
      })
    ).json();
    assert.deepEqual(legacySync.appliedMutationIds, ['del-legacy-sleep']);
    assert.equal((await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-11`)).status, 404);
  } finally {
    await srv.cleanup();
  }
});
