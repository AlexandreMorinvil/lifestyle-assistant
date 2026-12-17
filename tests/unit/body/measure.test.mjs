// The measurement flow, driven with synthetic packets: when it finishes, and the reading it produces.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readiness, takeMeasurement, toReading } from '../../../public/js/categories/body/scales/measure.js';
import { scales } from '../../../public/js/categories/body/scales/registry.js';
import { ageAt, normalizeSettings } from '../../../public/js/categories/body/model/settings.js';
import { changedResult, resultPacket, weightPacket } from '../../helpers/scale-packets.mjs';

const [scale] = scales;
const person = normalizeSettings({ birthDate: '1990-06-15', sex: 1, heightCm: 175 });

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

function start(composition = true) {
  /** @type {{ steps: string[], live: any[], outcomes: any[], stopped: number }} */
  const run = { steps: [], live: [], outcomes: [], stopped: 0 };
  /** @type {any} */
  let callbacks;
  const session = takeMeasurement({
    scale,
    composition,
    connect(_profile, given) {
      callbacks = given;
      return { stop: () => (run.stopped += 1) };
    },
    onUpdate: ({ step, reading }) => {
      run.steps.push(step);
      run.live.push(reading);
    },
    onDone: (outcome) => run.outcomes.push(outcome),
  });
  callbacks.onStage('connected');
  return Object.assign(run, session, {
    weight: (/** @type {number} */ grams, /** @type {any} */ options) =>
      callbacks.onData('fff1', weightPacket(grams, options)),
    result: (bytes = resultPacket) => callbacks.onData('fff3', bytes),
    end: callbacks.onEnd,
  });
}

test('a matching result finishes by itself', () => {
  const run = start();
  run.weight(70_000, { stable: false });
  run.weight(70_000);
  mock.timers.tick(2900);
  assert.equal(run.outcomes.length, 0);
  run.result();
  mock.timers.tick(1000);
  assert.equal(run.outcomes.length, 1);
  assert.equal(run.outcomes[0].inputs.length, 10);
  assert.equal(run.stopped, 1);
  assert.deepEqual([...new Set(run.steps)], ['weight', 'composition']);
  run.end('disconnected');
  assert.equal(run.outcomes.length, 1);
});

test('weight only finishes once settled, without body composition inputs', () => {
  const run = start(false);
  run.weight(70_000);
  run.result();
  mock.timers.tick(1000);
  assert.equal(run.outcomes[0].reading.grams, 70_000);
  assert.equal(run.outcomes[0].inputs, null);
});

test('a live weight disappears after a silence, a settled one stays', () => {
  const run = start();
  run.weight(69_000, { stable: false });
  assert.equal(run.live.at(-1).grams, 69_000);
  mock.timers.tick(3000);
  assert.equal(run.live.at(-1), null);
  run.weight(70_000);
  mock.timers.tick(3000);
  assert.equal(run.live.at(-1).grams, 70_000);
});

test('an interruption keeps a settled weight and reports an unsettled one', () => {
  const settled = start();
  settled.weight(70_000);
  settled.finish('background');
  assert.equal(settled.outcomes[0].code, 'done');
  assert.equal(settled.outcomes[0].reading.display, '70.00');

  const moving = start();
  moving.weight(70_000, { stable: false });
  moving.end('disconnected');
  assert.equal(moving.outcomes[0].reading, null);
  assert.equal(moving.outcomes[0].code, 'disconnected');
  assert.doesNotMatch(moving.outcomes[0].technical, /70000|70\.00/);
});

test('closing a measurement never produces a result', () => {
  const run = start();
  run.weight(70_000);
  run.stop();
  run.end('disconnected');
  mock.timers.tick(5000);
  assert.equal(run.outcomes.length, 0);
});

test('records stored in the scale are ignored, and the weight may settle again before the result', () => {
  const run = start();
  run.weight(69_000);
  run.result(changedResult(17, 128));
  run.result(changedResult(20, 9));
  run.weight(70_000);
  run.result();
  run.result(changedResult(17, 128));
  run.end('disconnected');
  assert.equal(run.outcomes[0].reading.grams, 70_000);
  assert.equal(run.outcomes[0].inputs.length, 10);
});

test('a result for another weight leaves only the weight', () => {
  const run = start();
  run.weight(71_000);
  run.result();
  run.end('disconnected');
  assert.equal(run.outcomes[0].reading.grams, 71_000);
  assert.equal(run.outcomes[0].inputs, null);
});

test('readiness separates missing details from people the model does not cover', () => {
  assert.equal(ageAt('1990-06-15', new Date(2026, 5, 14)), 35);
  assert.equal(ageAt('1990-06-15', new Date(2026, 5, 15)), 36);
  assert.equal(readiness(person, scale), 'ready');
  for (const field of ['birthDate', 'sex', 'heightCm'])
    assert.equal(readiness({ ...person, [field]: null }, scale), 'details');
  assert.equal(readiness({ ...person, heightCm: 139 }, scale), 'unsupported');
  assert.equal(readiness({ ...person, birthDate: '2015-01-01' }, scale, +new Date(2026, 1, 1)), 'unsupported');
  assert.equal(readiness(normalizeSettings({}), { ...scale, composition: null }), 'unsupported');
});

test('the reading has every estimate, or says why it only has a weight', () => {
  const run = start();
  run.weight(70_000);
  run.result();
  run.end('disconnected');
  const [outcome] = run.outcomes;
  const { reading, missing } = toReading(outcome, person, scale);
  assert.equal(missing, null);
  assert.equal(reading.source, 'scale');
  assert.equal(reading.scale, scale.id);
  assert.equal(reading.heightCm, 175);
  assert.equal(Object.keys(reading.values).length, 60);
  assert.equal(reading.values.bmi, undefined);
  assert.equal(/** @type {any} */ (reading).inputs, undefined);

  for (const [settings, changed, reason] of /** @type {[any, any, string][]} */ ([
    [{ ...person, birthDate: null }, outcome, 'details'],
    [{ ...person, heightCm: 120 }, outcome, 'unsupported'],
    [person, { ...outcome, inputs: null }, 'contact'],
    [person, { ...outcome, inputs: Array(10).fill(1e-9) }, 'failed'],
  ])) {
    const weightOnly = toReading(changed, settings, scale);
    assert.equal(weightOnly.missing, reason);
    assert.deepEqual(weightOnly.reading.values, {});
    assert.equal(weightOnly.reading.model, undefined);
  }
});
