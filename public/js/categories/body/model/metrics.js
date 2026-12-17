// @ts-check
// Every measurement Body knows: labels, units, precision and limits, and weight unit conversion.

/**
 * @typedef {object} Metric
 * @property {string} label
 * @property {string} unit Empty for an index or a code.
 * @property {number} digits Decimals shown.
 * @property {number} min
 * @property {number} max
 */

const LB_GRAMS = 453.59237;
const gramsPer = (/** @type {string} */ unit) => (unit === 'lb' ? LB_GRAMS : 1000);

/** @param {number} grams @param {string} unit */
export const fromGrams = (grams, unit) => grams / gramsPer(unit);
/** @param {number | string} value @param {string} unit */
export const toGrams = (value, unit) => Math.round(Number(value) * gramsPer(unit));

/**
 * @param {string} label
 * @param {string} [unit]
 * @param {number} [digits]
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {Metric}
 */
function metric(label, unit = '', digits = 1, { min = 0, max } = {}) {
  return { label, unit, digits, min, max: max ?? (unit === '%' ? 100 : unit === 'kg' ? 1000 : 100_000) };
}

export const BODY_PARTS = ['Left arm', 'Right arm', 'Left leg', 'Right leg', 'Trunk'];

/**
 * Measurements stored in `reading.values`, by section, in display order.
 * @type {Record<string, Record<string, Metric>>}
 */
export const SECTIONS = {
  'Body composition': {
    bodyFat: metric('Body fat', '%'),
    fatMass: metric('Fat mass', 'kg'),
    lean: metric('Fat-free mass', 'kg'),
    water: metric('Body water', '%'),
    waterMass: metric('Water mass', 'kg'),
    muscle: metric('Muscle', '%'),
    muscleMass: metric('Muscle mass', 'kg'),
    skeletal: metric('Skeletal muscle', '%'),
    skeletalMass: metric('Skeletal muscle mass', 'kg'),
    protein: metric('Protein', '%'),
    proteinMass: metric('Protein mass', 'kg'),
    minerals: metric('Mineral mass', 'kg'),
    mineralRate: metric('Minerals', '%'),
    bone: metric('Bone', '%'),
    boneMass: metric('Bone mass', 'kg'),
    subcutaneous: metric('Subcutaneous fat', '%'),
    subcutaneousMass: metric('Subcutaneous fat mass', 'kg'),
    visceral: metric('Visceral fat index', '', 0),
  },
  'Metabolism & other values': {
    bmr: metric('Basal metabolism', 'kcal/day', 0),
    pulse: metric('Pulse', 'bpm', 0),
    cardiac: metric('Cardiac index', 'L/min/m²', 2),
    storage: metric('Muscle storage level'),
    type: metric('Body type code', '', 0),
    smi: metric('Skeletal muscle index', 'kg/m²', 2),
    whr: metric('Waist-to-hip ratio', '', 2),
    ecw: metric('Extracellular water', 'kg'),
    icw: metric('Intracellular water', 'kg'),
    cellMass: metric('Cell mass', 'kg'),
    relative: metric('Relative weight', '%', 1, { max: 1000 }),
    lowerPulse: metric('Lower pulse index', 'bpm', 0),
    upperPulse: metric('Upper pulse index', 'bpm', 0),
    liverCode: metric('Liver category code', '', 0),
  },
  'Segment measurements': Object.fromEntries(
    BODY_PARTS.flatMap((part, i) => [
      [`fraction${i}`, metric(`${part} fat fraction`, '%', 2)],
      ...['fat', 'muscle'].flatMap((kind) => [
        [`${kind}${i}`, metric(`${part} ${kind}`, 'kg', 2)],
        [`${kind}Ref${i}`, metric(`${part} ${kind} vs reference`, '%', 1, { max: 1000 })],
      ]),
    ]),
  ),
  'Reported targets': {
    suggested: metric('Suggested weight', 'kg'),
    weightChange: metric('Weight change', 'kg', 2, { min: -1000, max: 1000 }),
    fatChange: metric('Fat change', 'kg', 2, { min: -1000, max: 1000 }),
    muscleChange: metric('Muscle change', 'kg', 2, { min: -1000, max: 1000 }),
  },
};

/** Every measurement a person can enter or see in `reading.values`. @type {Record<string, Metric>} */
export const VALUE_METRICS = Object.assign({}, ...Object.values(SECTIONS));

/**
 * Every measurement accepted in `reading.values`. The last three come with older backups and imported reports but are
 * never shown: they depend on an activity level the app does not ask for, or are the vendor's own score, replaced by
 * the recomp score.
 * @type {Record<string, Metric>}
 */
export const ACCEPTED_VALUES = {
  ...VALUE_METRICS,
  amr: metric('Activity metabolism', 'kcal/day', 0),
  age: metric('Body age', 'yr', 0),
  score: metric('Body score', 'pts', 0),
};

/** Values computed from a reading instead of stored in it. @type {Record<string, Metric>} */
export const COMPUTED_METRICS = {
  weight: metric('Weight', 'kg', 2),
  bmi: metric('BMI'),
  recomp: metric('Recomp score', 'pts', 0, { max: 100 }),
  fmi: metric('Fat mass index', 'kg/m²', 2),
  ffmi: metric('Fat-free mass index', 'kg/m²', 2),
};

/** Every metric that can be charted. @type {Record<string, Metric>} */
export const METRICS = { ...COMPUTED_METRICS, ...VALUE_METRICS };

/**
 * @param {unknown} key
 * @returns {key is string}
 */
export const isMetric = (key) => typeof key === 'string' && Object.hasOwn(METRICS, key);

/** Codes name a category: the difference between two of them means nothing. */
export const CODE_METRICS = new Set(['type', 'liverCode']);

/**
 * The unit a metric is shown in. Weight follows the weight unit setting, other masses stay in kg.
 * @param {string} key
 * @param {{ weightUnit: string }} settings
 */
export const metricUnit = (key, settings) => (key === 'weight' ? settings.weightUnit : METRICS[key].unit);
