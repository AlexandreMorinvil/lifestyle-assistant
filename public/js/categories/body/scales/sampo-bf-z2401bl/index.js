// @ts-check
// The SAMPO BF-Z2401BL (W) scale: its Bluetooth profile, its decoder and its body composition model.
import { estimate } from './composition.js';
import { Receiver } from './protocol.js';
import { CompositionTrial, SessionDetails } from './results.js';

/** @import { ScaleDecoder, ScaleDriver } from '../../types.js' */

/** Saved with every estimate, so readings from an older version of the equations can be told apart. */
const REVISION = 'type2-2.2.2-r1';

/**
 * Decodes one session. Weight arrives on FFF1, the body composition result on FFF3.
 * @returns {ScaleDecoder}
 */
function createDecoder() {
  const trial = new CompositionTrial();
  const details = new SessionDetails();
  /** @type {Set<number>} */
  const seen = new Set();
  const receiver = new Receiver((channel, frame) => {
    details.frame(channel, frame, seen);
    trial.observeResult(channel, frame);
  });
  /** @type {import('../../types.js').LiveWeight | null} */
  let live = null;

  return {
    get live() {
      return live;
    },
    get settled() {
      return trial.settled;
    },
    receive(channel, bytes) {
      const value = receiver.receive(channel, bytes);
      if (channel !== 'fff1' || value === undefined) return false;
      trial.observeWeight(value);
      live = value?.status === 'preview' ? value : null;
      if (live) {
        seen.add(live.grams);
        if (live.stable) details.stable += 1;
      }
      return true;
    },
    expire() {
      live = null;
    },
    result: () => trial.review()?.z ?? null,
    technical: (composition) => [
      composition ? (trial.rejection() ?? 'Result matched.') : 'Weight only',
      details.summary(),
    ],
  };
}

/** @type {ScaleDriver} */
export default {
  id: 'sampo-bf-z2401bl',
  name: 'SAMPO BF-Z2401BL',
  bluetooth: {
    companyId: 0x1880,
    dataPrefix: [0x11, 0x03, 0x19],
    dataLength: 9,
    service: 'fff0',
    channels: [
      { id: 'fff1', mode: 'notify' },
      { id: 'fff3', mode: 'indicate' },
    ],
    streamMs: 42_000,
  },
  instructions: {
    stance: 'Stand barefoot and hold the handle with both hands.',
    weightOnlyStance: 'Stand barefoot.',
    compositionTitle: 'Keep holding the handle',
    compositionText: 'Measuring your body composition. This can take up to 30 seconds.',
    noContact:
      'Body composition wasn’t measured. Stand barefoot and hold the handle with both hands until your results appear.',
  },
  createDecoder,
  composition: {
    supports: ({ age, heightCm }) => age >= 18 && age <= 120 && heightCm >= 140,
    requirement: 'Body composition is available for adults who are at least 140 cm tall.',
    estimate(inputs, { grams, heightCm, sex, age }) {
      const { values, substitutions } = estimate({
        kg: grams / 1000,
        cm: heightCm,
        z: inputs,
        // The scale does not say which algorithm it uses: type 2, version 2.2.2 matched its own results. The region
        // only moves the BMI limit between two body type codes.
        profile: { sex, age, region: 'external', algorithm: 2, version: 'bodyFatScaleAlg_2.2.2' },
      });
      delete values.bmi; // Always computed from weight and height.
      return { values, model: { revision: REVISION, substitutions } };
    },
  },
};
