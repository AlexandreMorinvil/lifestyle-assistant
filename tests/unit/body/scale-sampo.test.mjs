// The SAMPO BF-Z2401BL driver: weight packets, fragments, which results are accepted, and the composition model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate } from '../../../public/js/categories/body/scales/sampo-bf-z2401bl/composition.js';
import { Receiver, decode } from '../../../public/js/categories/body/scales/sampo-bf-z2401bl/protocol.js';
import {
  CompositionTrial,
  SessionDetails,
  structure,
  unpackChannels,
} from '../../../public/js/categories/body/scales/sampo-bf-z2401bl/results.js';
import { scales } from '../../../public/js/categories/body/scales/registry.js';
import { REPORT_FIELDS } from '../../../public/js/categories/body/model/transfer.js';
import {
  changedResult,
  hexBytes,
  overloadPacket,
  packet,
  readFixture,
  resultPacket,
  weightPacket,
} from '../../helpers/scale-packets.mjs';

const composition = readFixture('composition');
const vectors = readFixture('weight');
const stable = () => /** @type {any} */ (decode(weightPacket()));

test('every scale driver has a unique id and a complete Bluetooth profile', () => {
  assert.equal(new Set(scales.map((s) => s.id)).size, scales.length);
  for (const scale of scales) {
    assert.match(scale.id, /^[a-z0-9-]+$/);
    const { bluetooth: b } = scale;
    assert.match(b.service, /^[0-9a-f]{4}$|^[0-9a-f-]{36}$/);
    assert.ok(b.channels.length > 0 && b.channels.every((c) => ['notify', 'indicate'].includes(c.mode)));
    assert.ok(b.dataPrefix.length > 0 && b.dataPrefix.length <= b.dataLength);
    assert.ok(Object.values(scale.instructions).every(Boolean));
  }
});

for (const { id, hex, expected } of vectors) {
  test(`weight packet ${id}`, () => {
    const data = hexBytes(hex);
    const value = decode(data);
    if (['unstable', 'stable'].includes(expected.status)) {
      const { status, ...rest } = expected;
      assert.deepEqual(value, { ...rest, status: 'preview', stable: status === 'stable' });
    } else if (['zero', 'overload'].includes(expected.status)) assert.deepEqual(value, expected);
    else assert.equal(value, null);
    assert.equal(decode(data, 'fff3'), null);
    data[8] ^= 2;
    assert.equal(decode(data), null);
  });
}

test('fragments are joined per channel, and expire after two seconds', () => {
  const live = weightPacket();
  for (let i = 1; i < live.length; i++) {
    const r = new Receiver();
    assert.equal(r.receive('fff1', live.slice(0, i), 0), undefined);
    assert.equal(r.receive('fff3', live.slice(0, i), 0), undefined);
    assert.equal(r.receive('fff3', live.slice(i), 200), null);
    assert.equal(/** @type {any} */ (r.receive('fff1', live.slice(i), 200)).display, '70.00');
  }
  const r = new Receiver();
  r.receive('fff1', live.slice(0, 5), 0);
  assert.equal(r.receive('fff1', live.slice(5), 2001), null);
  r.receive('fff1', live.slice(0, 5), 3000);
  r.reset();
  assert.equal(r.receive('fff1', live.slice(5), 3001), null);
  assert.equal(r.receive('other', live), null);
});

test('a split result needs a complete frame with a valid checksum', () => {
  const trial = new CompositionTrial();
  const receiver = new Receiver((channel, b) => trial.observeResult(channel, b));
  trial.observeWeight(/** @type {any} */ (receiver.receive('fff1', weightPacket(), 0)));
  const damaged = [...resultPacket];
  damaged[63] ^= 1;
  receiver.receive('fff3', damaged, 200);
  receiver.receive('fff3', resultPacket.slice(0, 20), 500);
  receiver.receive('fff3', resultPacket.slice(20), 2501);
  assert.equal(trial.results, 0);
  for (let i = 0; i < resultPacket.length; i += 20) receiver.receive('fff3', resultPacket.slice(i, i + 20), 3000 + i);
  assert.ok(trial.review());
});

test('only one result that matches the settled weight is accepted', () => {
  const trial = new CompositionTrial();
  trial.observeWeight(stable());
  trial.observeResult('fff3', resultPacket);
  assert.deepEqual(trial.review()?.z, composition.z);
  trial.observeResult('fff3', resultPacket);
  assert.equal(trial.review(), null);
  for (const offset of [10, 14, 15, 17, 21, 23, 65, 66]) {
    const next = new CompositionTrial();
    next.observeWeight(stable());
    next.observeResult('fff3', changedResult(offset, resultPacket[offset] + 1));
    assert.equal(next.review(), null, `byte ${offset}`);
  }
});

test('in pounds the result must match the displayed digits, not only the mass', () => {
  for (const agrees of [true, false]) {
    const trial = new CompositionTrial();
    trial.observeWeight({ ...stable(), unit: 'lb', display: '154.32' });
    const b = changedResult(12, 60, agrees ? 72 : 71);
    trial.observeResult('fff3', packet([...b.slice(0, 15), 2, ...b.slice(16, -1)]));
    assert.equal(Boolean(trial.review()), agrees);
  }
});

test('results without a settled weight, on the wrong channel, or after an overload or conflict are refused', () => {
  const unsolicited = new CompositionTrial();
  unsolicited.observeResult('fff3', resultPacket);
  unsolicited.observeWeight(stable());
  assert.equal(unsolicited.review(), null);

  const wrongChannel = new CompositionTrial();
  wrongChannel.observeWeight(stable());
  wrongChannel.observeResult('fff1', resultPacket);
  assert.equal(wrongChannel.review(), null);

  for (const [late, reason] of [
    [decode(overloadPacket), /Overload/],
    [{ ...stable(), grams: 71_000 }, /Conflicting/],
  ]) {
    const trial = new CompositionTrial();
    trial.observeWeight(stable());
    trial.observeResult('fff3', resultPacket);
    assert.ok(trial.review());
    trial.observeWeight(/** @type {any} */ (late));
    assert.match(String(trial.rejection()), /** @type {RegExp} */ (reason));
    assert.equal(trial.review(), null);
  }
});

test('refused results say why without showing a reading', () => {
  for (const [offset, bytes, reason] of /** @type {[number, number[], RegExp][]} */ ([
    [17, [128], /flags/],
    [18, [1], /timestamp/],
    [23, [5], /layout/],
    [24, [0, 0, 0, 0], /positive/],
    [24, [0, 0, 0x7f, 0x80], /finite/],
    [24, [0, 0, 0xbf, 0x80], /positive/],
    [66, [75], /block 03/],
  ])) {
    const trial = new CompositionTrial();
    trial.observeWeight(stable());
    trial.observeResult('fff3', changedResult(offset, ...bytes));
    assert.equal(trial.review(), null);
    assert.match(String(trial.rejection()), reason);
    assert.doesNotMatch(String(trial.rejection()), /70000|75/);
  }
  assert.equal(unpackChannels(new Uint8Array(40)), null);
});

test('the technical summary counts packets and never holds readings or timestamps', () => {
  const flagged = structure(changedResult(17, 1, 0, 0, 100), new Set([70_000]));
  assert.match(flagged, /flags 01, clock other, mass matches, 04 \(40 B\) ten positive inputs/);
  assert.doesNotMatch(flagged, /70000|25600/);

  const details = new SessionDetails();
  const command = packet([51, 204, 0, 0, 0, 3, 0x82, 0, 0]);
  details.frame('fff1', command, new Set(), 100);
  details.frame('fff1', weightPacket(), new Set(), 300);
  details.frame('fff1', command, new Set(), 400);
  details.frame('fff3', resultPacket, new Set([70_000]), 26_400);
  assert.match(details.summary(), /Command 82 \(2\) first on FFF1 \(10 B\) before live/);
  assert.match(details.summary(), /FFF3 at 26\.1 s, 68 bytes/);
  assert.doesNotMatch(details.summary(), /70000|70\.00|270|310/);
});

test('the composition model reproduces the reference values', () => {
  const { values } = estimate(composition);
  assert.equal(Object.keys(values).length, 63);
  for (const [field, expected] of Object.entries(composition.expected)) {
    const key = field === 'bhBMI' ? 'bmi' : Object.keys(REPORT_FIELDS).find((k) => REPORT_FIELDS[k] === field);
    assert.ok(Math.abs(values[String(key)] - Number(expected)) < 1e-6, field);
  }
  assert.throws(() => estimate({ ...composition, z: [] }));
  assert.throws(() => estimate({ ...composition, profile: { ...composition.profile, version: 'unknown' } }));
});
