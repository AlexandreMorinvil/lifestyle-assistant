import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp, MUTATION_RETENTION_DAYS } from '../../src/server/index.js';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { createLogger } from '../../src/server/log.js';
import { makeTempDir } from '../helpers/server.mjs';

const DAY = 86400_000;

function appOptions(dir, extra = {}) {
  return {
    dataDir: dir,
    dbFile: path.join(dir, 'lifestyle.db'),
    legacyDataFile: path.join(dir, 'data.json'),
    backupDir: path.join(dir, 'backups'),
    heartbeatMs: 60_000,
    env: {},
    logger: createLogger({ stdout: () => {}, stderr: () => {} }),
    ...extra,
  };
}

test('pruneOldMutations removes only the ids older than the limit, and says how many', () => {
  const db = openDatabase(':memory:');
  try {
    const repo = createRepository(db);
    const now = new Date('2026-12-13T12:00:00.000Z');
    repo.recordMutation('old', 'c1', new Date(now.getTime() - 31 * DAY).toISOString());
    repo.recordMutation('edge', 'c1', new Date(now.getTime() - 29 * DAY).toISOString());
    repo.recordMutation('new', 'c1', now.toISOString());

    assert.equal(repo.pruneOldMutations(30, now), 1);
    assert.equal(repo.hasMutation('old'), false);
    assert.equal(repo.hasMutation('edge'), true);
    assert.equal(repo.hasMutation('new'), true);
    assert.equal(repo.pruneOldMutations(30, now), 0);
  } finally {
    db.close();
  }
});

test('The server prunes old mutation ids when it starts', async () => {
  const dir = makeTempDir();
  try {
    const dbFile = path.join(dir, 'lifestyle.db');
    const db = openDatabase(dbFile);
    const repo = createRepository(db);
    repo.recordMutation('ancient', 'c1', new Date(Date.now() - (MUTATION_RETENTION_DAYS + 5) * DAY).toISOString());
    repo.recordMutation('recent', 'c1');
    db.close();

    const lines = [];
    const app = createApp(appOptions(dir, { logger: createLogger({ stdout: (l) => lines.push(l) }) }));
    try {
      assert.equal(app.repo.hasMutation('ancient'), false);
      assert.equal(app.repo.hasMutation('recent'), true);
      assert.match(lines.join('\n'), /Pruned 1 sync mutation id\(s\) older than 30 days/);
    } finally {
      await app.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pruning runs again once a day, stops when the app closes, and a failure is only logged', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = makeTempDir();
  const errors = [];
  const app = createApp(appOptions(dir, { logger: createLogger({ stdout: () => {}, stderr: (l) => errors.push(l) }) }));
  try {
    const prune = mock.fn(() => 0);
    app.repo.pruneOldMutations = prune;

    t.mock.timers.tick(DAY - 1);
    assert.equal(prune.mock.callCount(), 0);
    t.mock.timers.tick(1);
    assert.equal(prune.mock.callCount(), 1);
    assert.deepEqual(prune.mock.calls[0].arguments, [MUTATION_RETENTION_DAYS]);

    app.repo.pruneOldMutations = () => {
      throw new Error('database is locked');
    };
    t.mock.timers.tick(DAY);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Housekeeping failed[\s\S]*database is locked/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const afterClose = mock.fn(() => 0);
  app.repo.pruneOldMutations = afterClose;
  t.mock.timers.tick(DAY);
  assert.equal(afterClose.mock.callCount(), 0);
});
