// Pure Move reducer unit tests executing every shared synthetic fixture under `tests/fixtures/move/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyLegacyStepWrite,
  applyMoveClear,
  applyMoveCorrection,
  applyMoveSnapshot,
  applyMoveTransfer,
  computeMeasuredSteps,
  computePublicSteps,
  emptyMoveDay,
  emptyMoveSource,
  normalizeCoverage,
} from '../../public/shared/move-reconcile.js';

const FIXTURES_DIR = new URL('../fixtures/move/', import.meta.url);

function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(name, FIXTURES_DIR), 'utf8'));
}

test('fixture: correction-sequence.json converges to 5,080 in both delivery orders and supports Use phone count', () => {
  const fixture = loadFixture('correction-sequence.json');
  const convergedResults = [];

  for (const order of fixture.orders) {
    let day = null;
    const activeSource = { ...emptyMoveSource(), ...fixture.source };
    const existingSteps = fixture.initialEntry.steps;

    order.steps.forEach((step, idx) => {
      const { op, expected } = step;
      let res;
      if (op.type === 'move.snapshot') {
        res = applyMoveSnapshot(day, op, { activeSource, existingSteps });
      } else if (op.type === 'move.correct') {
        res = applyMoveCorrection(day, op, { existingSteps });
      } else {
        throw new Error(`Unexpected op ${op.type}`);
      }
      day = res.day;

      assert.equal(res.applied, expected.applied, `${order.name} step ${idx}: ${step.label}`);
      if (expected.reason) assert.equal(res.reason, expected.reason, `${order.name} step ${idx}`);
      assert.equal(computeMeasuredSteps(day), expected.measured, `${order.name} step ${idx} measured`);
      assert.equal(day.adjustment, expected.adjustment, `${order.name} step ${idx} adjustment`);
      assert.equal(day.editRev, expected.editRev, `${order.name} step ${idx} editRev`);
      assert.equal(res.publicSteps, expected.publicSteps, `${order.name} step ${idx} publicSteps`);
      assert.equal(computePublicSteps(day), expected.publicSteps, `${order.name} step ${idx} computePublicSteps`);

      if (idx === order.convergedAfterStepIndex) {
        const snapshot = {
          measured: computeMeasuredSteps(day),
          adjustment: day.adjustment,
          editRev: day.editRev,
          publicSteps: computePublicSteps(day),
        };
        assert.deepEqual(snapshot, order.convergedState, `${order.name} convergedState`);
        convergedResults.push(snapshot);
      }
    });
  }

  assert.equal(convergedResults.length, 2);
  assert.deepEqual(convergedResults[0], convergedResults[1]);
});

test('fixture: zero-vs-clear.json distinguishes absent, explicit 0, confirmed clear, and stale generation suppression', () => {
  const fixture = loadFixture('zero-vs-clear.json');

  for (const scenario of fixture.scenarios) {
    let day = scenario.initialMoveDay ? { ...scenario.initialMoveDay } : null;
    const activeSource = { ...emptyMoveSource(), ...scenario.source };
    const existingSteps = scenario.initialEntry?.steps ?? null;

    if ('expectedInitialPublicSteps' in scenario) {
      assert.equal(computePublicSteps(day), scenario.expectedInitialPublicSteps);
    }

    for (const step of scenario.steps) {
      const { op, expected } = step;
      let res;
      if (op.type === 'move.correct') {
        res = applyMoveCorrection(day, op, { existingSteps });
      } else if (op.type === 'move.clear') {
        res = applyMoveClear(day, op, { existingSteps });
      } else if (op.type === 'move.snapshot') {
        res = applyMoveSnapshot(day, op, { activeSource, existingSteps });
      } else {
        throw new Error(`Unexpected op ${op.type}`);
      }
      day = res.day;

      assert.equal(res.applied, expected.applied, `${scenario.name}: ${step.label}`);
      if (expected.reason) assert.equal(res.reason, expected.reason);
      if ('generation' in expected) assert.equal(day.generation, expected.generation);
      if ('lastSeq' in expected) assert.equal(day.lastSeq, expected.lastSeq);
      if ('priorMeasured' in expected) assert.equal(day.priorMeasured, expected.priorMeasured);
      if ('currentMeasured' in expected) assert.equal(day.currentMeasured, expected.currentMeasured);
      if ('measured' in expected) assert.equal(computeMeasuredSteps(day), expected.measured);
      if ('adjustment' in expected) assert.equal(day.adjustment, expected.adjustment);
      if ('hasExplicitValue' in expected) assert.equal(day.hasExplicitValue, expected.hasExplicitValue);
      if ('editRev' in expected) assert.equal(day.editRev, expected.editRev);
      if ('cleared' in expected) assert.equal(day.clearedAt != null, expected.cleared);
      assert.equal(res.publicSteps, expected.publicSteps);
      assert.equal(computePublicSteps(day), expected.publicSteps);
    }
  }
});

test('fixture: phone-transfer.json freezes prior subtotal, advances epoch, and rejects stale writes & transfers', () => {
  const fixture = loadFixture('phone-transfer.json');
  let source = { ...emptyMoveSource(), ...fixture.initialSource };
  let day = { ...fixture.initialMoveDay };

  for (const step of fixture.steps) {
    const { op, expected } = step;
    if (op.type === 'move.transfer') {
      const res = applyMoveTransfer(source, [day], op);
      assert.equal(res.applied, expected.applied, step.label);
      if (expected.conflict) {
        assert.equal(res.conflict, true);
        assert.equal(res.reason, expected.reason);
        assert.equal(res.currentEpoch, expected.currentEpoch);
      } else {
        source = res.source;
        assert.equal(source.installationId, step.expectedSource.installationId);
        assert.equal(source.countingEpoch, step.expectedSource.countingEpoch);
        assert.equal(source.deviceLabel, step.expectedSource.deviceLabel);
        assert.equal(res.updatedDays.length, 1);
        day = res.updatedDays[0];
        assert.equal(day.sourceEpoch, expected.sourceEpoch);
        assert.equal(day.lastSeq, expected.lastSeq);
        assert.equal(day.priorMeasured, expected.priorMeasured);
        assert.equal(day.currentMeasured, expected.currentMeasured);
        assert.equal(computeMeasuredSteps(day), expected.measured);
        assert.equal(day.adjustment, expected.adjustment);
        assert.equal(day.editRev, expected.editRev);
        assert.equal(computePublicSteps(day), expected.publicSteps);
      }
    } else if (op.type === 'move.snapshot') {
      const res = applyMoveSnapshot(day, op, { activeSource: source });
      day = res.day;
      assert.equal(res.applied, expected.applied, step.label);
      if (expected.reason) assert.equal(res.reason, expected.reason);
      assert.equal(day.priorMeasured, expected.priorMeasured);
      assert.equal(day.currentMeasured, expected.currentMeasured);
      assert.equal(computeMeasuredSteps(day), expected.measured);
      assert.equal(day.adjustment, expected.adjustment);
      assert.equal(res.publicSteps, expected.publicSteps);
    }
  }
});

test('fixture: competing-manual-edit.json detects editRev & sourceEpoch conflicts and clamps at zero', () => {
  const fixture = loadFixture('competing-manual-edit.json');

  for (const scenario of fixture.scenarios) {
    let day = { ...scenario.initialMoveDay };
    const activeSource = { ...emptyMoveSource(), ...scenario.source };

    for (const step of scenario.steps) {
      const { op, expected } = step;
      const res =
        op.type === 'move.correct' ? applyMoveCorrection(day, op) : applyMoveSnapshot(day, op, { activeSource });
      day = res.day;

      assert.equal(res.applied, expected.applied, `${scenario.name}: ${step.label}`);
      if (expected.conflict) {
        assert.equal(res.conflict, true);
        assert.equal(res.reason, expected.reason);
        assert.equal(res.serverState.publicSteps, expected.publicSteps);
      }
      assert.equal(computeMeasuredSteps(day), expected.measured);
      assert.equal(day.adjustment, expected.adjustment);
      assert.equal(day.editRev, expected.editRev);
      assert.equal(computePublicSteps(day), expected.publicSteps);
    }
  }
});

test('fixture: midnight-and-reboot.json preserves cumulative subtotal across reboot and splits at local midnight', () => {
  const fixture = loadFixture('midnight-and-reboot.json');
  const activeSource = { ...emptyMoveSource(), ...fixture.source };
  /** @type {Record<string, any>} */
  const days = {};

  for (const step of fixture.reducerSequence) {
    const { op, expected } = step;
    const res = applyMoveSnapshot(days[op.dateKey] ?? null, op, { activeSource });
    days[op.dateKey] = res.day;
    assert.equal(res.applied, expected.applied, step.label);
    assert.equal(computeMeasuredSteps(res.day), expected.measured, step.label);
    assert.equal(res.publicSteps, expected.publicSteps, step.label);
  }

  assert.equal(computePublicSteps(days['2026-07-05']), 850);
  assert.equal(computePublicSteps(days['2026-07-06']), 150);
});

test('move-reconcile handles legacy step writes, coverage normalization, generation advancement, and input validation', () => {
  // Coverage normalization
  assert.equal(normalizeCoverage(null), null);
  assert.equal(normalizeCoverage({ kind: 'bogus' }), null);
  assert.deepEqual(normalizeCoverage({ kind: 'complete', tz: 'UTC', lastCapturedAt: '2026-07-01T12:00:00Z' }), {
    kind: 'complete',
    tz: 'UTC',
    lastCapturedAt: '2026-07-01T12:00:00Z',
  });

  // Untracked legacy date does not create a move_days row
  assert.deepEqual(applyLegacyStepWrite(null, 4200), { changed: false, day: null, publicSteps: 4200 });
  assert.deepEqual(applyLegacyStepWrite(null, null), { changed: false, day: null, publicSteps: null });

  // Tracked day reconciled by legacy write preserves measured baseline
  const tracked = {
    ...emptyMoveDay('2026-07-10'),
    sourceEpoch: 1,
    lastSeq: 3,
    currentMeasured: 3000,
    hasExplicitValue: true,
  };
  const legacyEdit = applyLegacyStepWrite(tracked, 4500);
  assert.equal(legacyEdit.changed, true);
  assert.equal(legacyEdit.day?.adjustment, 1500);
  assert.equal(legacyEdit.day?.editRev, 1);
  assert.equal(legacyEdit.publicSteps, 4500);

  // Replace-mode import bumps generation and resets measured subtotals
  const replaced = applyLegacyStepWrite(tracked, 1800, { bumpGeneration: true });
  assert.equal(replaced.day?.generation, 1);
  assert.equal(replaced.day?.currentMeasured, 0);
  assert.equal(replaced.day?.adjustment, 1800);
  assert.equal(replaced.publicSteps, 1800);

  // Legacy clear bumps generation
  const cleared = applyLegacyStepWrite(tracked, null, { now: '2026-07-10T18:00:00.000Z' });
  assert.equal(cleared.day?.generation, 1);
  assert.equal(cleared.day?.hasExplicitValue, false);
  assert.equal(cleared.publicSteps, null);

  // Snapshot on higher generation resets day cleanly; snapshot on higher epoch freezes priorMeasured
  const higherGen = applyMoveSnapshot(tracked, {
    dateKey: '2026-07-10',
    generation: 2,
    sourceEpoch: 1,
    seq: 1,
    measuredSteps: 250,
    coverage: { kind: 'partial' },
  });
  assert.equal(higherGen.applied, true);
  assert.equal(higherGen.day.generation, 2);
  assert.equal(higherGen.day.currentMeasured, 250);
  assert.deepEqual(higherGen.day.coverage, { kind: 'partial' });

  const higherEpoch = applyMoveSnapshot(tracked, {
    dateKey: '2026-07-10',
    generation: 0,
    sourceEpoch: 2,
    seq: 1,
    measuredSteps: 100,
  });
  assert.equal(higherEpoch.applied, true);
  assert.equal(higherEpoch.day.priorMeasured, 3000);
  assert.equal(higherEpoch.day.currentMeasured, 100);
  assert.equal(higherEpoch.publicSteps, 3100);

  // Stale epoch against day's own sourceEpoch (without activeSource)
  const staleAgainstDay = applyMoveSnapshot(higherEpoch.day, {
    dateKey: '2026-07-10',
    generation: 0,
    sourceEpoch: 1,
    seq: 99,
    measuredSteps: 9999,
  });
  assert.equal(staleAgainstDay.applied, false);
  assert.equal(staleAgainstDay.reason, 'stale_epoch');

  // Clear conflict checks
  const clearGenConflict = applyMoveClear(higherGen.day, { dateKey: '2026-07-10', generation: 0 });
  assert.equal(clearGenConflict.conflict, true);
  assert.equal(clearGenConflict.reason, 'generation_conflict');
  const clearEditConflict = applyMoveClear(legacyEdit.day, { dateKey: '2026-07-10', baseEditRev: 0 });
  assert.equal(clearEditConflict.conflict, true);
  assert.equal(clearEditConflict.reason, 'edit_rev_conflict');

  // Correction generation conflict
  const corrGenConflict = applyMoveCorrection(higherGen.day, {
    dateKey: '2026-07-10',
    desiredSteps: 500,
    observedMeasured: 250,
    sourceEpoch: 1,
    baseEditRev: 0,
    generation: 0,
  });
  assert.equal(corrGenConflict.conflict, true);
  assert.equal(corrGenConflict.reason, 'generation_conflict');

  // Validation errors
  assert.throws(() => applyMoveSnapshot(null, /** @type {any} */ (null)), /Invalid move\.snapshot/);
  assert.throws(() => applyMoveSnapshot(null, /** @type {any} */ ({ dateKey: 'bad' })), /Invalid dateKey/);
  assert.throws(
    () => applyMoveSnapshot(null, { dateKey: '2026-07-10', generation: -1, sourceEpoch: 1, seq: 1, measuredSteps: 0 }),
    /generation/,
  );
  assert.throws(
    () => applyMoveSnapshot(null, { dateKey: '2026-07-10', generation: 0, sourceEpoch: 0, seq: 1, measuredSteps: 0 }),
    /sourceEpoch/,
  );
  assert.throws(
    () => applyMoveSnapshot(null, { dateKey: '2026-07-10', generation: 0, sourceEpoch: 1, seq: 0, measuredSteps: 0 }),
    /seq/,
  );
  assert.throws(
    () => applyMoveSnapshot(null, { dateKey: '2026-07-10', generation: 0, sourceEpoch: 1, seq: 1, measuredSteps: -5 }),
    /measuredSteps/,
  );
  assert.throws(() => applyMoveCorrection(null, /** @type {any} */ ({ dateKey: 'bad' })), /Invalid dateKey/);
  assert.throws(
    () =>
      applyMoveCorrection(null, {
        dateKey: '2026-07-10',
        desiredSteps: -1,
        observedMeasured: 0,
        sourceEpoch: 0,
        baseEditRev: 0,
        generation: 0,
      }),
    /desiredSteps/,
  );
  assert.throws(() => applyMoveClear(null, /** @type {any} */ ({ dateKey: 'bad' })), /Invalid dateKey/);
  assert.throws(() => applyMoveClear(null, { dateKey: '2026-07-10', generation: -1 }), /generation/);
  assert.throws(() => applyMoveClear(null, { dateKey: '2026-07-10', baseEditRev: -1 }), /baseEditRev/);
  assert.throws(() => applyMoveTransfer(null, [], { installationId: '', expectedEpoch: 0 }), /installationId/);
  assert.throws(() => applyMoveTransfer(null, [], { installationId: 'p1', expectedEpoch: -1 }), /expectedEpoch/);
});
