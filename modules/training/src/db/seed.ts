import { normalize } from '../domain/search'
import type { Exercise, Measure, SessionType } from './types'
import { CONFIRMED_BARS, SQUAT_BAR } from './upgrades'

/**
 * Starter library with stable ids for backup compatibility.
 *
 * The ids are fixed, so existing backups can refer to these exercises and two
 * devices do not each create their own copy. Do not change an existing id, nor the date:
 * a copy that still has it was never changed, and gives way to any other version.
 */
export const SEEDED_AT = '2026-12-11T00:00:00.000Z'
const stamps = { createdAt: SEEDED_AT, updatedAt: SEEDED_AT }

const ABS = 'type-abs'
const LEGS = 'type-legs'
const UPPER = 'type-upper-body'
const CALI = 'type-calisthenics'

export const seedSessionTypes = (): SessionType[] => [
  { id: ABS, name: 'Abs', color: 'yellow', order: 0, archived: false, ...stamps },
  { id: LEGS, name: 'Legs', color: 'blue', order: 1, archived: false, ...stamps },
  { id: UPPER, name: 'Upper body', color: 'red', order: 2, archived: false, ...stamps },
  { id: CALI, name: 'Calisthenics', color: 'green', order: 3, archived: false, ...stamps },
]

type Options = Partial<Pick<Exercise, 'aliases' | 'unit' | 'weightMode' | 'bar' | 'repsPerSide' | 'step' | 'note'>>

const exercise = (name: string, usualFor: string[], measures: Measure[], options: Options = {}): Exercise => ({
  id: `exercise-${normalize(name).replaceAll(' ', '-')}`,
  name,
  aliases: [],
  measures,
  unit: 'kg',
  weightMode: 'total',
  repsPerSide: false,
  step: 2.5,
  note: '',
  usualFor,
  archived: false,
  ...stamps,
  ...options,
})

const WEIGHTED: Measure[] = ['reps', 'weight']

/** The order is the order of suggestions until there is some history, kept through `createdAt`. */
export const seedExercises = (): Exercise[] =>
  EXERCISES.map((fields, index) => ({
    ...fields,
    createdAt: new Date(Date.parse(SEEDED_AT) + index).toISOString(),
  }))

const EXERCISES: Exercise[] = [
  // Upper body
  exercise('Pull-up', [UPPER, CALI], ['reps', 'assist', 'band'], {
    unit: 'lb',
    step: 15,
  }),
  exercise('Dips', [UPPER, CALI], ['reps', 'assist'], { unit: 'lb', step: 15 }),
  exercise('Inclined dumbbell press', [UPPER], WEIGHTED, {
    weightMode: 'perArm',
    step: 2,
  }),
  exercise('Machine curl', [UPPER], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Rope triceps pushdown', [UPPER], WEIGHTED, {
    unit: 'lb',
    step: 5,
  }),
  exercise('Barbell bent over row', [UPPER], WEIGHTED, {
    weightMode: 'perSide',
    bar: CONFIRMED_BARS['exercise-barbell-bent-over-row'],
  }),
  exercise('Lateral raise machine', [UPPER], WEIGHTED, { unit: 'lb', step: 10 }),
  exercise('Lat pulldown', [UPPER], WEIGHTED, { unit: 'lb', step: 10 }),
  exercise('Machine fly', [UPPER], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Machine reverse fly', [UPPER], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Dumbbell press', [UPPER], WEIGHTED, { weightMode: 'perArm', step: 2 }),
  exercise('Dumbbell curl', [UPPER], WEIGHTED, { weightMode: 'perArm', step: 2 }),
  exercise('Lateral raise', [UPPER], WEIGHTED, {
    weightMode: 'perArm',
    step: 1,
  }),
  exercise('Barbell curl', [UPPER], WEIGHTED, {
    weightMode: 'perSide',
    bar: CONFIRMED_BARS['exercise-barbell-curl'],
  }),
  exercise('One-arm dumbbell row', [UPPER], WEIGHTED, { repsPerSide: true, step: 2 }),
  exercise('Dumbbell shoulder press', [UPPER], WEIGHTED, {
    weightMode: 'perArm',
    step: 2,
  }),
  exercise('Dumbbell triceps kickback', [UPPER], WEIGHTED, { step: 2 }),
  exercise('Inclined bench press', [UPPER], WEIGHTED, {
    weightMode: 'perSide',
    bar: CONFIRMED_BARS['exercise-inclined-bench-press'],
  }),
  exercise('Biceps curl', [UPPER], WEIGHTED),
  exercise('Negative pull-up', [], ['reps']),

  // Legs
  exercise('Squat', [LEGS], WEIGHTED, {
    weightMode: 'perSide',
    bar: SQUAT_BAR,
  }),
  exercise('Leg extension', [LEGS], WEIGHTED, {
    unit: 'lb',
    step: 15,
  }),
  exercise('Leg curl', [LEGS], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Bulgarian split squat', [LEGS], WEIGHTED, {
    weightMode: 'perArm',
    repsPerSide: true,
    step: 2,
  }),
  exercise('Glute trainer', [LEGS], WEIGHTED, { step: 5 }),
  exercise('Back extension', [LEGS], WEIGHTED, {
    step: 4,
  }),
  exercise('Leg press', [LEGS], WEIGHTED, { step: 5 }),
  exercise('Hip adduction', [LEGS], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Hip abduction', [LEGS], WEIGHTED, { unit: 'lb', step: 15 }),
  exercise('Standing calf raise', [LEGS], WEIGHTED, { step: 5 }),
  exercise('Calf press', [LEGS], WEIGHTED, { step: 5 }),
  exercise('Walking lunges', [LEGS], WEIGHTED, {
    weightMode: 'perArm',
    repsPerSide: true,
    step: 2,
  }),
  exercise('Glute raise facing floor', [], WEIGHTED),
  exercise('Ball bridge', [], ['reps']),
  exercise('Ball hip raise', [], ['reps']),
  exercise('Skateboard plank', [], ['reps']),

  // Abs
  exercise('Abdominal machine', [ABS], WEIGHTED, { unit: 'lb', step: 10 }),
  exercise('Russian twists', [ABS], WEIGHTED, { repsPerSide: true, step: 2 }),
  exercise('Incline bench leg raises', [ABS], ['reps']),
  exercise('Cable woodchopper', [ABS], WEIGHTED, {
    unit: 'lb',
    repsPerSide: true,
    step: 5,
  }),
  exercise('Plank', [ABS, CALI], ['time']),
  exercise('Ab crunch machine', [ABS], WEIGHTED),
  exercise('Hanging leg raises', [ABS], ['reps']),
  exercise('Decline sit-ups', [ABS], WEIGHTED, { step: 5 }),
  exercise('Cable crunch', [ABS], WEIGHTED, { unit: 'lb', step: 5 }),
  exercise('Ab wheel rollout', [ABS], ['reps']),
  exercise('Side plank', [ABS, CALI], ['time'], { repsPerSide: true }),

  // Calisthenics
  exercise('Australian rows', [CALI], ['reps']),
  exercise('Chin-up', [CALI], ['reps', 'assist', 'band'], {
    unit: 'lb',
    step: 15,
  }),
  exercise('Push-ups', [CALI], ['reps']),
  exercise('Pike push-ups', [CALI], ['reps']),
  exercise('Dead hang', [CALI], ['time', 'band']),
  exercise('Bicycle crunch', [CALI], ['reps'], { repsPerSide: true }),

  // Cardio
  exercise('Treadmill', [], ['distance', 'time']),
  exercise('Rowing machine', [], ['distance', 'time']),
]

/** By table, as in the database. */
export const SEED_IDS: { readonly [table: string]: ReadonlySet<string> | undefined } = {
  sessionTypes: new Set(seedSessionTypes().map((type) => type.id)),
  exercises: new Set(EXERCISES.map((fields) => fields.id)),
}

/** A first-run record that the user never changed. */
export const isUntouchedSeed = (table: string, record: { id: string; updatedAt: string }) =>
  record.updatedAt === SEEDED_AT && SEED_IDS[table]?.has(record.id) === true
