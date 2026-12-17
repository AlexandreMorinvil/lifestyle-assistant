// @ts-check
// One measurement with any scale, from the search to the outcome and the reading to save. No screens and no storage.
import { ageAt } from '../model/settings.js';
import { newReadingId, roundValues, validateReading } from '../model/readings.js';

/** @import { BodySettings, LiveWeight, Reading, ScaleDriver } from '../types.js' */
/** @typedef {import('./transport.js').ConnectionStage | 'weight' | 'composition'} MeasureStep */

/**
 * @typedef {object} MeasureOutcome
 * @property {string} code `done`, or why it ended without a weight (see the wording in guide.js).
 * @property {(LiveWeight & { at: number }) | null} reading Null without a settled weight.
 * @property {number[] | null} inputs Raw body composition inputs. Used once by `toReading()`, never saved.
 * @property {string} technical
 */

/** Wait for a late conflicting packet before finishing. */
const SETTLE_MS = 1000;
/** Hide the live weight after this long without a packet. */
const STALE_MS = 3000;

/**
 * Whether the scale can estimate body composition for this person. `details` can be fixed by completing the settings,
 * `unsupported` cannot.
 * @param {BodySettings} settings
 * @param {ScaleDriver} scale
 * @param {number} [at]
 * @returns {'ready' | 'details' | 'unsupported'}
 */
export function readiness(settings, scale, at = Date.now()) {
  const { birthDate, sex, heightCm } = settings;
  if (!scale.composition) return 'unsupported';
  if (!birthDate || sex == null || !heightCm) return 'details';
  return scale.composition.supports({ age: ageAt(birthDate, at), heightCm, sex }) ? 'ready' : 'unsupported';
}

/**
 * Runs a measurement: calls `onUpdate` while measuring, then `onDone` exactly once, unless `stop()` is called first.
 * @param {object} options
 * @param {ScaleDriver} options.scale
 * @param {typeof import('./transport.js').connect} options.connect Must not call back before it returns.
 * @param {boolean} options.composition Wait for the body composition result, not only for the weight.
 * @param {(update: { step: MeasureStep, reading: LiveWeight | null }) => void} options.onUpdate
 * @param {(outcome: MeasureOutcome) => void} options.onDone
 * @returns {{ finish: (code?: string) => void, stop: () => void }} `finish` ends now with what was measured so far.
 */
export function takeMeasurement({ scale, connect, composition, onUpdate, onDone }) {
  const decoder = scale.createDecoder();
  /** @type {import('./transport.js').ConnectionStage} */
  let stage = 'searching';
  let settledAt = 0;
  let finished = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let settling = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let stale;

  function update() {
    const step = stage !== 'connected' ? stage : composition && decoder.settled ? 'composition' : 'weight';
    onUpdate({ step, reading: decoder.settled ?? decoder.live });
  }

  function end() {
    finished = true;
    if (settling) clearTimeout(settling);
    clearTimeout(stale);
    link.stop();
  }

  function finish(code = 'done') {
    if (finished) return;
    end();
    const reading = decoder.settled && { ...decoder.settled, at: settledAt };
    onDone({
      code: reading ? 'done' : code,
      reading,
      inputs: composition ? decoder.result() : null,
      technical: [`Ended: ${code}`, ...decoder.technical(composition)].join(' · '),
    });
  }

  function settle() {
    settling ??= setTimeout(() => {
      settling = null;
      if (!composition || decoder.result()) finish();
    }, SETTLE_MS);
  }

  const link = connect(scale.bluetooth, {
    onStage(next) {
      if (finished) return;
      stage = next;
      update();
    },
    onData(channel, bytes) {
      if (finished) return;
      const previous = decoder.settled?.grams;
      const refreshed = decoder.receive(channel, bytes);
      if (composition && decoder.result()) settle();
      if (!refreshed) return;
      clearTimeout(stale);
      stale = setTimeout(() => {
        decoder.expire();
        update();
      }, STALE_MS);
      if (decoder.live?.stable) {
        if (decoder.live.grams !== previous) settledAt = Date.now();
        if (!composition) settle();
      }
      update();
    },
    onEnd: finish,
  });
  return { finish, stop: end };
}

/**
 * Builds the reading to save from a finished measurement.
 * @param {MeasureOutcome} outcome Must have a `reading`.
 * @param {BodySettings} settings
 * @param {ScaleDriver} scale
 * @returns {{ reading: Reading, missing: 'details' | 'unsupported' | 'contact' | 'failed' | null }} `missing` says why
 *   the reading has no body composition.
 */
export function toReading({ reading: measured, inputs }, settings, scale) {
  if (!measured) throw new Error('No weight was measured');
  /** @type {Reading} */
  const reading = {
    id: newReadingId(),
    at: measured.at,
    grams: measured.grams,
    heightCm: settings.heightCm,
    source: 'scale',
    scale: scale.id,
    display: { value: measured.display, unit: measured.unit },
    values: {},
    note: '',
    tags: [],
  };
  const ready = readiness(settings, scale, reading.at);
  if (ready !== 'ready') return { reading, missing: ready };
  if (!inputs) return { reading, missing: 'contact' };
  try {
    const { values, model } = /** @type {NonNullable<ScaleDriver['composition']>} */ (scale.composition).estimate(
      inputs,
      {
        grams: reading.grams,
        heightCm: /** @type {number} */ (settings.heightCm),
        sex: /** @type {0 | 1} */ (settings.sex),
        age: ageAt(/** @type {string} */ (settings.birthDate), reading.at),
      },
    );
    const full = { ...reading, values: roundValues(values), model };
    validateReading(full);
    return { reading: full, missing: null };
  } catch {
    return { reading, missing: 'failed' };
  }
}
