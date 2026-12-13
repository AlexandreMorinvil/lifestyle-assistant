import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/server/log.js';

const NOW = () => new Date('2026-12-13T09:30:00.000Z');

function capture(options = {}) {
  const out = [];
  const err = [];
  const log = createLogger({ now: NOW, stdout: (l) => out.push(l), stderr: (l) => err.push(l), ...options });
  return { log, out, err };
}

test('Text lines carry the time, the level and the fields; errors and warnings go to stderr', () => {
  const { log, out, err } = capture();
  log.info('Started', { port: 4321, host: '127.0.0.1' });
  log.warn('Careful', { note: 'two words' });
  log.error('Broken');
  assert.deepEqual(out, ['2026-12-13T09:30:00.000Z INFO  Started port=4321 host=127.0.0.1']);
  assert.deepEqual(err, [
    '2026-12-13T09:30:00.000Z WARN  Careful note="two words"',
    '2026-12-13T09:30:00.000Z ERROR Broken',
  ]);
});

test('The level hides less important messages; debug is off by default', () => {
  const byDefault = capture();
  byDefault.log.debug('hidden');
  assert.deepEqual(byDefault.out, []);
  assert.equal(byDefault.log.isEnabled('debug'), false);
  assert.equal(byDefault.log.isEnabled('info'), true);

  const quiet = capture({ level: 'warn' });
  quiet.log.info('hidden');
  quiet.log.warn('shown');
  assert.equal(quiet.out.length + quiet.err.length, 1);

  const verbose = capture({ level: 'debug' });
  verbose.log.debug('shown');
  assert.equal(verbose.out.length, 1);
});

test('An error field prints the stack after the line in text, and inside the line in JSON', () => {
  const failure = new Error('disk full');
  const text = capture();
  text.log.error('Write failed', { err: failure });
  assert.equal(text.err.length, 1);
  const [first, ...stack] = text.err[0].split('\n');
  assert.equal(first, '2026-12-13T09:30:00.000Z ERROR Write failed');
  assert.match(stack.join('\n'), /^Error: disk full\n\s+at /);

  const json = capture({ format: 'json' });
  json.log.error('Write failed', { err: failure, mutationId: 'm1' });
  assert.equal(json.err.length, 1);
  assert.ok(!json.err[0].includes('\n'), 'one line');
  const parsed = JSON.parse(json.err[0]);
  assert.equal(parsed.time, '2026-12-13T09:30:00.000Z');
  assert.equal(parsed.level, 'error');
  assert.equal(parsed.msg, 'Write failed');
  assert.equal(parsed.mutationId, 'm1');
  assert.equal(parsed.err.message, 'disk full');
  assert.match(parsed.err.stack, /disk full/);
});

test('Unknown levels and formats are refused', () => {
  assert.throws(() => createLogger({ level: 'verbose' }), /Unknown log level/);
  assert.throws(() => createLogger({ format: 'xml' }), /Unknown log format/);
});
