import type { Bar, Exercise, Part, SetRecord, Unit, WeightMode } from '../db/types'
import { KG_PER_LB, totalLoad } from './bar'
import { round } from './numbers'
import { normalize } from './search'

/** Above 0: the first is better. Below 0: the second. 0: no difference. */
type Order = number

/** One difference between two sets, as it is written: "2.5 kg more per side", "1 fewer pause". */
export type Fact = { better: boolean } & (
  | { kind: 'weight' | 'assist'; amount: number; unit: Unit; mode: WeightMode; rounded: boolean }
  | { kind: 'band' } // one of them without a band
  | { kind: 'reps'; amount: number; perSide: boolean }
  | { kind: 'time' | 'distance' | 'pace'; amount: number } // seconds, meters, seconds for the same distance
  | { kind: 'pauses'; amount: number | null } // null when one of them only says "some" or "many"
  | { kind: 'firstPause'; amount: number; timed: boolean }
  | { kind: 'drops'; amount: number }
)

export interface Comparison {
  /** null when the two cannot be compared, for example with different bands. */
  order: Order | null
  facts: Fact[]
}

type Rules = Pick<Exercise, 'weightMode' | 'measures' | 'repsPerSide' | 'unit'>

const NOTHING: Comparison = { order: 0, facts: [] }
const UNKNOWN: Comparison = { order: null, facts: [] }
const fact = (value: Fact): Comparison => ({ order: value.better ? 1 : -1, facts: [value] })
const both = (a: Comparison, b: Comparison): Comparison => ({ order: a.order || b.order, facts: [...a.facts, ...b.facts] })

/** An attempt without a single complete rep is not a result. */
export const isResult = (set: SetRecord) => set.parts[0].reps !== 0

/**
 * What changed from set `b` to set `a`, the deciding difference first. The order of importance is
 * load, then reps or time, then pauses, then drops.
 */
export function compareSets(a: SetRecord, b: SetRecord, exercise: Rules): Comparison {
  if (!isResult(a) || !isResult(b)) return UNKNOWN
  const load = compareLoad(a, b, exercise)
  if (load.order === null) return UNKNOWN
  const [x] = a.parts
  const [y] = b.parts
  const amount = compareAmount(x, y, exercise)
  const result = both(load, amount)
  // Pauses with another weight say nothing.
  if (load.order !== 0) return result
  const withPauses = both(result, comparePauses(x, y, amount.order === 0))
  return withPauses.facts.length ? withPauses : both(withPauses, compareDrops(a, b, exercise))
}

// Load: the weight, the assistance and the band

const toKg = (value: number, unit: Unit) => (unit === 'lb' ? value * KG_PER_LB : value)

/** Two machines, one in kg and one in lb, never match exactly. Below half a kilogram it is the same weight. */
const TOLERANCE = { sameUnit: 0.05, otherUnit: 0.5 }

/** The load alone. Less assistance is better. */
export function compareLoad(a: SetRecord, b: SetRecord, exercise: Rules): Comparison {
  const [x] = a.parts
  const [y] = b.parts
  if (bandOf(x) !== bandOf(y)) {
    // Where assistance is recorded, a band helps too, but nobody knows by how much.
    const helps = exercise.measures.includes('assist')
    if (helps && !bandOf(x) && !x.assist) return fact({ kind: 'band', better: true })
    if (helps && !bandOf(y) && !y.assist) return fact({ kind: 'band', better: false })
    return UNKNOWN
  }
  const weight = weightDifference(a, b, exercise)
  const assist = difference(x.assist, y.assist, x.unit, y.unit, exercise.unit)
  const facts: Fact[] = []
  if (weight.kg) facts.push({ kind: 'weight', better: weight.kg > 0, ...weight.shown })
  if (assist.kg) facts.push({ kind: 'assist', better: assist.kg < 0, mode: 'total', ...assist.shown })
  return { order: weight.kg - assist.kg, facts }
}

const bandOf = (part: Part) => normalize(part.band ?? '')

function difference(a = 0, b = 0, unitA: Unit | undefined, unitB: Unit | undefined, usual: Unit) {
  // A missing value is 0 in any unit.
  const unit = (a ? unitA : unitB) ?? usual
  const other = (b ? unitB : unitA) ?? unit
  const same = unit === other
  const kg = toKg(a, unit) - toKg(b, other)
  const exact = unit === 'lb' ? kg / KG_PER_LB : kg
  return {
    kg: Math.abs(kg) < (same ? TOLERANCE.sameUnit : TOLERANCE.otherUnit) ? 0 : kg,
    shown: { amount: same ? round(exact) : Math.round(exact * 2) / 2, unit, rounded: !same },
  }
}

const sameBar = (a: Bar | undefined, b: Bar | undefined) => a?.weight === b?.weight && a?.unit === b?.unit

function weightDifference(a: SetRecord, b: SetRecord, exercise: Rules) {
  const [x] = a.parts
  const [y] = b.parts
  const mode = exercise.weightMode
  // With a bar of unknown weight on one side, only the plates can be compared.
  if (mode !== 'perSide' || sameBar(a.bar, b.bar) || !barIsKnown(a) || !barIsKnown(b)) {
    const { kg, shown } = difference(x.weight, y.weight, x.unit, y.unit, exercise.unit)
    return { kg, shown: { ...shown, mode } }
  }
  const { kg, shown } = difference(fullWeight(a), fullWeight(b), x.unit, y.unit, exercise.unit)
  return { kg, shown: { ...shown, mode: 'total' as const } }
}

/** True when the whole load of a set with plates on each side is known. Without any weight, it is 0. */
export const barIsKnown = (set: SetRecord) => set.bar !== undefined || set.parts[0].weight === undefined

const fullWeight = ({ parts: [{ weight, unit = 'kg' }], bar }: SetRecord) =>
  weight === undefined ? undefined : bar ? totalLoad(weight, unit, bar) : 2 * weight

// How much was done

/** A longer distance, or the same one in less time; otherwise more reps, or a longer time. */
export function compareAmount(x: Part, y: Part, exercise: Pick<Rules, 'repsPerSide'>): Comparison {
  const more = (kind: 'reps' | 'time' | 'distance', a: number, b: number) =>
    a === b ? NOTHING : fact({ kind, amount: round(a - b), better: a > b, perSide: exercise.repsPerSide } as Fact)
  if (x.reps !== undefined && y.reps !== undefined) return more('reps', x.reps, y.reps)
  if (x.meters !== undefined && y.meters !== undefined) {
    if (x.meters !== y.meters) return more('distance', x.meters, y.meters)
    if (x.seconds === undefined || y.seconds === undefined || x.seconds === y.seconds) return NOTHING
    return fact({ kind: 'pace', amount: x.seconds - y.seconds, better: x.seconds < y.seconds })
  }
  if (x.seconds !== undefined && y.seconds !== undefined) return more('time', x.seconds, y.seconds)
  // Some old notes give no reps. A known result counts for more than an unknown one.
  return { order: Number(hasAmount(x)) - Number(hasAmount(y)), facts: [] }
}

export const hasAmount = (part: Part) =>
  part.reps !== undefined || part.seconds !== undefined || part.meters !== undefined

// Pauses

function comparePauses(x: Part, y: Part, sameAmount: boolean): Comparison {
  const a = pauseCount(x)
  const b = pauseCount(y)
  if (a !== null && b !== null) {
    if (a !== b) return fact({ kind: 'pauses', amount: a - b, better: a < b })
    const first = (x.pauses?.at?.[0] ?? 0) - (y.pauses?.at?.[0] ?? 0)
    // As many pauses, but the first one came later.
    if (!first || !sameAmount) return NOTHING
    return fact({ kind: 'firstPause', amount: first, better: first > 0, timed: x.reps === undefined })
  }
  const rank = (count: number | null, { pauses }: Part) => (count === 0 ? 0 : pauses?.level === 'many' ? 2 : 1)
  // "Some" or "many" against exact positions: they cannot be counted the same way.
  if (a !== 0 && b !== 0 && (a ?? b) !== null) return NOTHING
  const extra = rank(a, x) - rank(b, y)
  return extra ? fact({ kind: 'pauses', amount: null, better: extra < 0 }) : NOTHING
}

/** null when the positions were not recorded. */
const pauseCount = ({ pauses }: Part) => (!pauses ? 0 : (pauses.at?.length ?? null))

// Drops

/** Only when one of them has none, or when both drop to the same loads. */
function compareDrops(a: SetRecord, b: SetRecord, exercise: Rules): Comparison {
  const [, ...dropsA] = a.parts
  const [, ...dropsB] = b.parts
  const asSet = (set: SetRecord, part: Part) => ({ ...set, parts: [part] })
  const alike =
    dropsA.length === dropsB.length &&
    dropsA.every((part, index) => compareLoad(asSet(a, part), asSet(b, dropsB[index]), exercise).order === 0)
  if (!alike && dropsA.length && dropsB.length) return NOTHING
  const reps = (drops: Part[]) => drops.reduce((sum, part) => sum + (part.reps ?? 0), 0)
  const amount = round(reps(dropsA) - reps(dropsB))
  return amount ? fact({ kind: 'drops', amount, better: amount > 0 }) : NOTHING
}
