// @ts-check
// SAMPO BF-Z2401BL body composition: an independent approximation of the scale's type 2 algorithm, version 2.2.2.
// The equations come from the owner's own research (see docs/body.md). They have no clinical validation.
const { min, max, round, abs } = Math;
const band = (x, thresholds) => thresholds.filter((t) => x >= t).length;
const sum = (a) => a.reduce((s, x) => s + x, 0);
function fatKg(w, h, b, z) {
  const [la, la20, ra, ra20, ll, ll20, rl, rl20, t, t20] = z;
  const a = la + ra,
    c = ll + rl,
    d = ll20 + rl20,
    e = la20 + ra20;
  const size = -1.613221407 * b + (254.8022461 * w) / h - 0.291507721 * h + 0.093268514 * w - 76.79109955;
  const torso =
    ((62.191719 * w) / t20 - (83.953621 * w) / t + 3335.600586 / (t + t20)) / b -
    (2.99528551 * w + 274.7619324) / (t + t20);
  const arms =
    (920991.375 / a - 861752.25 / e) / b +
    (141908.46875 * w) / ((a + e) * h) +
    (91.15013123 * a) / e -
    10833.333984 / (ra + ra20) -
    8975.010742 / (la + la20) +
    w * (0.98416394 / ra20 - 19.5560932 / la20 - 73.6596527 / ra - 72.6133118 / la);
  const legs =
    (100032.8203125 / d - 110124.25 / c) / b +
    (275.056732 * w) / (c + d) +
    (23.56066895 * c) / d +
    w *
      (817.516907 / (ll + ll20) +
        6996.009766 / (rl + rl20) -
        1608.281616 / rl -
        236.666107 / ll -
        1938.855103 / rl20 -
        210.268265 / ll20);
  return size + torso + arms + legs;
}
function regional(w, h, z, male, v, substitutions) {
  const [la, la20, ra, ra20, ll, ll20, rl, rl20, t, t20] = z;
  const a = la + ra,
    c = ll + rl,
    d = ll20 + rl20,
    e = la20 + ra20;
  const b = v.bmi,
    f = v.fatMass;
  const arm = (x, y) => [
    -4.073801994 -
      (0.000534601219 * h * h) / b +
      (5.616372109 * y) / x +
      b *
        ((0.922765017 - 1506.370117 / y - 1125.808716 / x) / h +
          0.001070704078 * x -
          0.000994225964 * y +
          0.000082958839 * a -
          0.000102954138 * e) +
      f * (0.003683648305 * b - 0.01570915617),
    -51.17086792 +
      3008.456787 / h +
      0.2606137395 * h +
      0.0859648958 * b +
      h * h * (0.01676015742 / y + 0.01090233959 / x + 0.1299815774 / a - 0.1674589664 / e - 0.000395270792) +
      0.3842983842 / f +
      f * (0.05540299416 - 12.46320629 / h),
  ];
  const leg = (x, y) => [
    -13.54188061 +
      0.01040443219 * x -
      0.0117066456 * y -
      (2.266796112 * (y - x)) / h +
      (15.49070358 * y) / x +
      w * (-15.20465946 / h - 0.0000989589607 * c + 0.000116466254 * d + 29.25626755 / d - 13.80566692 / c) +
      f * (0.1913698912 + 0.003766381415 * b - (0.2114234865 * w) / h) -
      0.298765868 / f +
      b * ((8044.020508 / y - 7715.50293 / x) / h + 0.000717833114 * x - 0.000621749845 * y),
    -7.293582916 +
      (3.520264149 * w) / h +
      0.000410866196 * h * h +
      1.405896187 / f +
      b *
        (158.9324951 / c -
          196.530716 / d -
          0.001594908885 * f +
          2592.97583 / (x + y) -
          548.976563 / x -
          716.339905 / y),
  ];
  const trunk = [
    -2.022102356 +
      (12.36783218 - 0.770258486 * b) / f +
      f * (0.789934874 - 0.00828884449 * b) +
      (w / h) *
        (-6.0385294 +
          3298.302246 / a +
          3466.569336 / e +
          3713.858643 / c -
          7158.200195 / d +
          98.2748642 / t -
          21.8981743 / t20),
    -16.08011246 +
      (15.24499416 * t20) / t +
      (0.08424568176 * b) / f +
      61.24403381 / t20 -
      268.5868835 / t +
      (w / h) * (39.11128616 + 91.48742676 / t - 273.2834473 / t20) +
      f * (0.00081113342 * b - 0.12641057372) +
      h *
        h *
        (0.604892135 / a -
          0.425122648 / e +
          0.162839636 / c -
          0.286128432 / d -
          0.00516522164 / t +
          0.01887258142 / t20),
  ];
  const pairs = [arm(la, la20), arm(ra, ra20), leg(ll, ll20), leg(rl, rl20), trunk];
  const fatRef = male
    ? [0.005787077 * h - 0.402920721, 0.019848208 * h - 1.731484552, 0.047375243 * h - 4.011908978]
    : [0.011476405 * h - 0.935761283, 0.029042876 * h - 2.342819934, 0.063761599 * h - 5.133024234];
  const muscleRef = male
    ? [
        -1.272197627 + 0.016012066 * h + 0.023039784 * w,
        -3.123978946 + 0.037056326 * h + 0.078973951 * w,
        -9.04041442 + 0.10612553 * h + 0.223896014 * w,
      ]
    : [
        0.150979764 - 0.001192786 * h + 0.03729364 * w,
        0.107482658 - 0.000797418 * h + 0.115949246 * w,
        -0.234498627 + 0.002210348 * h + 0.329678817 * w,
      ];
  for (const [field, index, total, reference, shares] of [
    ['fat', 0, f, fatRef, [0.064810752869, 0.15967155993, 0.49034035206]],
    ['muscle', 1, v.muscleMass, muscleRef, [0.051169328392, 0.16893771291, 0.47382950783]],
  ]) {
    const defaults = pairs.map((_, i) => total * shares[i >> 1]);
    let parts = pairs.map((pair, i) => {
      const x = pair[index];
      if (!(!index || i < 2 ? x < 0.1 : x <= 0)) return x;
      substitutions.push(field + i);
      return !index && i === 4 && x < 0 ? 0.1 : defaults[i];
    });
    if (sum(parts) < 0.6 * total || sum(parts) > total) {
      parts = defaults;
      substitutions.push(field + '.all');
    }
    parts.forEach((kg, i) => {
      const k = i >> 1;
      v[field + i] = kg;
      v[field + 'Ref' + i] = (100 * kg) / reference[k];
      if (!index) v['fraction' + i] = (100 * kg) / (w * [0.058121316, 0.162446573, 0.479114234][k]);
    });
    if (index) v.smi = (sum(parts.slice(0, 4)) * 10000) / h ** 2;
  }
}

/**
 * @param {number} w
 * @param {number} h
 * @param {{ sex: number, age: number, region: string, activity?: number | null }} profile
 * @param {Record<string, number>} v
 */
function indices(w, h, { sex, age, activity, region }, v) {
  const p = v.bodyFat,
    m = v.muscle,
    f = v.fatMass;
  const [lo, hi, ml, mh, b0, b1] = sex ? [10, 20, 70.2, 86, 18.7, 25.3] : [18, 28, 65, 81.9, 17.85, 24.17];
  const col = v.bmi < b0 ? 0 : v.bmi > b1 ? 2 : 1;
  v.storage = [0.5, 1, 2, 3, 4, 5][band(100 - p, sex ? [50, 65, 75, 80, 85] : [48, 61, 69, 75, 80])];
  v.type = (p < lo ? 7 : 4) + col;
  if (p > hi) v.type = !col ? 1 : v.bmi < (b0 + b1) / 2 ? 4 + col : v.bmi >= (region === 'external' ? 30 : 28) ? 3 : 2;
  v.lowerPulse = round(((sex ? 220 : 226) - age) * 0.6);
  v.upperPulse = round(((sex ? 220 : 226) - age) * 0.8);
  v.liverCode = band(v.visceral, [8, 10, 13, 15]);
  if (activity != null)
    v.age = max(
      18,
      age + 1 - activity + Number(p < lo || p > hi) + Number(m < ml) - Number(m > mh) + Number(v.visceral > 9),
    );
  const ref = ((sex ? 22 : 21.01) * h * h) / 10000;
  v.relative = round((100 * w) / ref);
  const fatMid = ref * (sex ? 0.17973 : 0.25974);
  const skelMid = sex ? 2 * ref * 0.25226271 - 1.95719242 : 2 * ref * 0.21819891 - 0.89562953;
  v.score = max(
    60,
    round(
      89.8684082 - 0.81916076 * abs(f - fatMid) + 1.5930227 * (v.skeletalMass - skelMid) - 0.8 * (p - (lo + hi) / 2),
    ),
  );
  const mc = max(
    0,
    sex
      ? -1.00119 * w + 0.020129 + 0.850566 * ref + 1.001114 * f
      : -1.00091 * w - 0.08306 + 0.771717 * ref + 1.001689 * f,
  );
  const fc =
    mc > 0
      ? sex
        ? 0.150256 * ref - 0.02253 - 0.99925 * f
        : 0.231487 * ref - 0.08044 - 1.00013 * f
      : w <= ref
        ? ref - w
        : min(0, sex ? 0.175873 * w - 1.1742 * f - 0.00342 : 0.297309 * w - 1.29739 * f + 0.067256);
  v.muscleChange = round(mc * 10) / 10;
  v.fatChange = (Math.sign(fc) * round(abs(fc) * 10)) / 10;
  v.weightChange = mc + v.fatChange;
  v.suggested = w + v.weightChange;
}
/**
 * Estimates 63 values from a weight, a height and the ten impedance inputs. Throws outside the supported range.
 * Activity metabolism (`amr`) and body age (`age`) are only computed with an activity level, which the app never asks.
 * @param {{ kg: number, cm: number, z: number[], profile: { sex: number, age: number, algorithm: number,
 *   version: string, region: string, activity?: number | null } }} input
 * @returns {{ values: Record<string, number>, substitutions: string[] }} `substitutions` lists the body regions whose
 *   value comes from fixed proportions because the equations gave an implausible one.
 */
export function estimate({ kg: w, cm: h, z, profile }) {
  if (
    profile?.algorithm !== 2 ||
    profile.version !== 'bodyFatScaleAlg_2.2.2' ||
    ![0, 1].includes(profile.sex) ||
    (profile.activity != null && ![1, 2, 3, 4, 5].includes(profile.activity)) ||
    !Number.isInteger(profile.age) ||
    profile.age < 18 ||
    profile.age > 120 ||
    !['internal', 'external'].includes(profile.region) ||
    h < 140 ||
    !Array.isArray(z) ||
    z.length !== 10 ||
    ![w, h, ...z].every((x) => Number.isFinite(x) && x > 0)
  )
    throw Error('Unsupported research input');
  const bmi = (w * 10000) / h ** 2;
  const fatMass = fatKg(w, h, bmi, z);
  if (!(fatMass > 0.04 * w + 0.001 && fatMass < 0.75 * w - 0.001)) throw Error('Outside reconstructed range');
  const lean = w - fatMass,
    waterMass = 0.72949862 * w - 0.30257455 + 0.03452878 * bmi - 0.74828416 * fatMass;
  const muscleMass = 1.275 * waterMass - 0.2,
    minerals = lean - muscleMass,
    bmr = round(21.59 * lean + 370.3);
  /** @type {Record<string, number>} */
  const v = {
    bmi,
    fatMass,
    lean,
    waterMass,
    muscleMass,
    minerals,
    bmr,
    ...(profile.activity != null
      ? {
          amr: round(bmr * [1.2, 1.375, 1.55, 1.725, 1.9][profile.activity - 1]),
        }
      : {}),
    visceral: min(20, max(1, round(0.4872 * fatMass - 0.06923 * bmi - 0.09157))),
    whr: 0.6 + 0.01 * bmi,
    ecw: 0.37 * waterMass,
    icw: 0.63 * waterMass,
    cellMass: 0.63 * waterMass * 2.4,
    proteinMass: muscleMass - waterMass,
    boneMass: 0.79799998 * minerals - 0.033,
    skeletalMass: profile.sex ? 0.59765708 * lean - 1.91104591 : 0.59740084 * lean - 2.1805253,
    subcutaneousMass: fatMass - min(8.3, max(0.2764705, 0.24968025 * bmi - 4.25569057 + 0.00942898 * fatMass)),
  };
  for (const name of ['protein', 'bone', 'muscle', 'water', 'skeletal', 'subcutaneous'])
    v[name] = (100 * v[name + 'Mass']) / w;
  v.bodyFat = (100 * fatMass) / w;
  v.mineralRate = (100 * minerals) / w;
  if (!Object.values(v).every((x) => Number.isFinite(x) && x > 0)) throw Error('Invalid composition');
  /** @type {string[]} */
  const substitutions = [];
  regional(w, h, z, profile.sex, v, substitutions);
  indices(w, h, profile, v);
  if (!Object.values(v).every(Number.isFinite)) throw Error('Nonfinite output');
  return { values: v, substitutions };
}
