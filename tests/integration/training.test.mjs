import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, jsonRequest } from '../helpers/server.mjs';
import { openDatabase } from '../../src/server/storage/db.js';
import { importTraining } from '../../modules/training/import.mjs';

const now = '2026-05-20T08:00:00Z';
const record = {
  id: 'workout',
  typeId: '',
  startedAt: now,
  endedAt: now,
  createdAt: now,
  updatedAt: now,
  place: 'Demo gym',
  note: 'Private',
  timeKnown: true,
  entries: [],
  source: 'app',
  review: [],
};
const change = { kind: 'sessions', id: record.id, base: 0, changedAt: now, mode: 'edit', record };

test('Training routes require the host token and reject malformed changes atomically', async (t) => {
  const server = await startTestServer({ apiToken: 'demo-secret' });
  t.after(() => server.cleanup());
  const url = server.baseUrl + '/api/v1/training/';
  const headers = { Authorization: 'Bearer demo-secret' };
  const body = { api: 4, device: 'browser', server: null, since: 0, changes: [change] };
  const post = (b) => fetch(url + 'sync', jsonRequest('POST', b, headers));
  for (const path of ['summary', 'replaced?api=4', 'sync']) {
    const res = await fetch(url + path, path === 'sync' ? jsonRequest('POST', body) : {});
    assert.equal(res.status, 401);
  }
  assert.equal((await post({ ...body, api: 1 })).status, 409);
  assert.equal((await fetch(url + 'replaced?api=3', { headers })).status, 409);
  assert.equal((await post({ ...body, changes: [change, { ...change, record: {} }] })).status, 400);
  const pull = async () => (await post({ ...body, device: 'phone', changes: [] })).json();
  assert.deepEqual((await pull()).rows, []);
  assert.equal((await post(body)).status, 200);
  assert.deepEqual((await pull()).rows[0].record, record);
  assert.deepEqual(await (await fetch(url + 'summary', { headers })).json(), { completed: [now], active: false });
  assert.deepEqual(await (await fetch(url + 'replaced?api=4', { headers })).json(), []);
  assert.equal(
    (await fetch(server.baseUrl + '/api/v1/entries/2026-05-20?category=training', { method: 'DELETE', headers }))
      .status,
    400,
  );
});

test('offline Training import verifies a legacy backup, preserves daily records and refuses to overwrite', () => {
  const db = openDatabase(':memory:');
  try {
    db.prepare("INSERT INTO entries(date_key,data_json,field_ts_json,rev,updated_at) VALUES(?, ?, '{}', 1, ?)").run(
      '2026-05-20',
      '{"steps":800}',
      now,
    );
    const backup = JSON.stringify({
      app: 'sports-tracker',
      format: 5,
      exportedAt: now,
      data: { sessions: [record], sessionTypes: [], exercises: [] },
    });
    assert.throws(() => importTraining(db, '{}'));
    assert.equal(importTraining(db, backup).sessions, 1);
    assert.throws(() => importTraining(db, backup), /already contains/);
    assert.deepEqual(JSON.parse(db.prepare('SELECT record FROM training_records').get().record), record);
    assert.equal(db.prepare('SELECT data_json FROM entries').get().data_json, '{"steps":800}');
  } finally {
    db.close();
  }
});
