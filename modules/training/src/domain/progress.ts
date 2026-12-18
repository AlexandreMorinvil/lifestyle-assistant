import type { Exercise, Session, SetRecord, Unit } from '../db/types'
import { KG_PER_LB, totalLoad } from './bar'
import { liftsBody, type BodyWeightAt } from './bodyWeight'
import { barIsKnown, compareAmount, compareLoad, compareSets, hasAmount, isResult } from './compare'

/** A set and the session it belongs to. */
export interface Done {
  session: Session
  set: SetRecord
}

/**
 * Every result for an exercise, oldest first, or only those from before one session.
 * `sessions` must be sorted newest first.
 */
export function resultsOf(sessions: Session[], exerciseId: string, before?: Session): Done[] {
  const done: Done[] = []
  for (const session of sessions.toReversed()) {
    if (before && (session.id === before.id || session.startedAt >= before.startedAt)) continue
    for (const entry of session.entries)
      if (entry.exerciseId === exerciseId) done.push(...entry.sets.filter(isResult).map((set) => ({ session, set })))
  }
  return done
}

/**
 * The best result, and the first time it was reached. After a change that cannot be compared,
 * such as another band, it starts again from there.
 */
export function bestOf<T extends { set: SetRecord }>(done: T[], exercise: Exercise): T | undefined {
  let best: T | undefined
  for (const item of done) {
    const order = best ? compareSets(item.set, best.set, exercise).order : null
    if (order === null || order > 0) best = item
  }
  return best
}

export interface LoadRecord extends Done {
  /** A heavier load was done for at least as many reps. */
  beaten: boolean
  /** How many sessions used this load. */
  sessions: number
}

/** The best result at each weight or assistance, hardest first. */
export function recordsByLoad(done: Done[], exercise: Exercise): LoadRecord[] {
  const loads: { best: Done; sessions: Set<string> }[] = []
  for (const item of done) {
    if (!hasAmount(item.set.parts[0])) continue
    const load = loads.find(({ best }) => compareLoad(item.set, best.set, exercise).order === 0)
    if (!load) {
      loads.push({ best: item, sessions: new Set([item.session.id]) })
      continue
    }
    load.sessions.add(item.session.id)
    if ((compareSets(item.set, load.best.set, exercise).order ?? 0) > 0) load.best = item
  }
  return loads
    .sort((a, b) => compareLoad(b.best.set, a.best.set, exercise).order ?? b.best.session.startedAt.localeCompare(a.best.session.startedAt))
    .map(({ best, sessions }) => ({
      ...best,
      sessions: sessions.size,
      beaten: loads.some(({ best: other }) => isHarder(other.set, best.set, exercise) && reachesAmount(other.set, best.set, exercise)),
    }))
}

const isHarder = (a: SetRecord, b: SetRecord, exercise: Exercise) => (compareLoad(a, b, exercise).order ?? 0) > 0
const reachesAmount = (a: SetRecord, b: SetRecord, exercise: Exercise) =>
  (compareAmount(a.parts[0], b.parts[0], exercise).order ?? -1) >= 0

export type Mark = 'best' | 'bestAtLoad'

/** Better than everything before it. The first result of all is not a record. */
function isNewBest(set: SetRecord, before: Done[], exercise: Exercise): boolean {
  const best = bestOf(before, exercise)
  return best !== undefined && beats(set, best.set, exercise)
}

/** A difference that can be told, and in the right direction. */
export function beats(set: SetRecord, best: SetRecord, exercise: Exercise): boolean {
  const { order, facts } = compareSets(set, best, exercise)
  return order !== null && order > 0 && facts.length > 0
}

/** More than ever with this weight, unless a heavier one was already done for as many. */
function isBestAtLoad(set: SetRecord, before: Done[], exercise: Exercise): boolean {
  if (!hasAmount(set.parts[0])) return false
  let usedBefore = false
  for (const item of before) {
    const { order } = compareLoad(item.set, set, exercise)
    if (order === null || order < 0 || !hasAmount(item.set.parts[0])) continue
    if (reachesAmount(item.set, set, exercise)) return false
    if (order === 0) usedBefore = true
  }
  return usedBefore
}

/** What the sets of a session achieved compared with everything before them, by set id. */
export function marksOf(session: Session, sessions: Session[], exerciseById: Map<string, Exercise>): Map<string, Mark> {
  const marks = new Map<string, Mark>()
  const byExercise = Map.groupBy(session.entries, (entry) => entry.exerciseId)
  for (const [id, entries] of byExercise) {
    const exercise = exerciseById.get(id)
    if (!exercise) continue
    const before = resultsOf(sessions, id, session)
    const own = entries.flatMap((entry) => entry.sets).filter(isResult).map((set) => ({ session, set }))
    // One new best per session: the others were only steps towards it.
    const best = bestOf(own, exercise)
    if (best && isNewBest(best.set, before, exercise)) marks.set(best.set.id, 'best')
    own.forEach(({ set }, index) => {
      if (!marks.has(set.id) && isBestAtLoad(set, [...before, ...own.slice(0, index)], exercise)) marks.set(set.id, 'bestAtLoad')
    })
  }
  return marks
}

// The chart

export type Metric = 'weight' | 'assist' | 'reps' | 'distance' | 'time'

/** What can be drawn for an exercise: what its sets really contain, the load first. */
export function metricsOf(done: Done[]): Metric[] {
  const has = (field: 'weight' | 'assist' | 'reps' | 'meters' | 'seconds') =>
    done.some(({ set }) => set.parts[0][field] !== undefined)
  const metrics: Metric[] = []
  if (has('weight')) metrics.push('weight')
  if (has('assist')) metrics.push('assist')
  if (has('reps')) metrics.push('reps')
  if (has('meters')) metrics.push('distance')
  if (has('seconds')) metrics.push('time')
  return metrics
}

/** The most useful one to open first. Once the last session needed no assistance, its line would stay at 0. */
export function firstMetric(done: Done[], exercise: Exercise): Metric | undefined {
  const metrics = metricsOf(done)
  if (metrics[0] !== 'assist') return metrics[0]
  const last = done.at(-1)!.session
  const best = bestOf(done.filter(({ session }) => session === last), exercise)!
  return best.set.parts[0].assist ? 'assist' : (metrics[1] ?? 'assist')
}

/** The load of most recent sessions, to open the chart of reps with. */
export function usualLoad(done: Done[], records: LoadRecord[], exercise: Exercise, recent = 15): LoadRecord | undefined {
  const sessions = new Set([...new Set(done.map(({ session }) => session.id))].slice(-recent))
  const count = (record: LoadRecord) =>
    new Set(
      done
        .filter(({ session, set }) => sessions.has(session.id) && compareLoad(set, record.set, exercise).order === 0)
        .map(({ session }) => session.id),
    ).size
  return records.reduce<LoadRecord | undefined>((best, record) => (!best || count(record) > count(best) ? record : best), undefined)
}

export interface Point extends Done {
  value: number
}

export interface Series {
  points: Point[]
  /** Of the values, when they are weights. The sets themselves stay as entered. */
  unit: Unit
  /** The values are the plates and the bar together. */
  withBar: boolean
  /** Sessions that have no such value, for example because of a band. */
  left: number
}

/** Epley estimate for the opening load of each set, before any drops. */
export function strengthSeries(done: Done[], exercise: Exercise, bodyWeightAt: BodyWeightAt): Series {
  const unit = mainUnit(done, exercise)
  const onBody = liftsBody(exercise)
  const withBar = exercise.weightMode === 'perSide' && done.every(({ set }) => barIsKnown(set))
  const points: Point[] = []
  let left = 0
  for (const [session, sets] of Map.groupBy(done, ({ session }) => session)) {
    const body = onBody ? bodyWeightAt(session.startedAt) : undefined
    let top: Point | undefined
    for (const { set } of sets) {
      const { reps, band, assist, unit: own } = set.parts[0]
      if (!reps || reps < 0 || band || (onBody && !body) || (!onBody && assist)) continue
      const added = convertExact(recordedLoad(set, withBar) ?? 0, own, unit)
      const load = body ? convertExact(body.weight, body.unit, unit) + added - convertExact(assist ?? 0, own, unit) : added
      if (load <= 0) continue
      const value = load * (1 + reps / 30)
      if (!top || value > top.value) top = { session, set, value }
    }
    if (top) points.push({ ...top, value: Math.round(top.value * 10) / 10 })
    else left++
  }
  return { points, unit, withBar, left }
}

/** One point per session: its best set for this metric. `load` limits reps, time and distance to one weight. */
export function seriesOf(done: Done[], exercise: Exercise, metric: Metric, load?: SetRecord): Series {
  const isLoad = metric === 'weight' || metric === 'assist'
  const unit = mainUnit(done, exercise)
  const withBar = exercise.weightMode === 'perSide' && done.every(({ set }) => barIsKnown(set))
  const bySession = Map.groupBy(done, ({ session }) => session)
  const points: Point[] = []
  let left = 0
  for (const [session, all] of bySession) {
    const fitting = all.filter(({ set }) => {
      const [part] = set.parts
      if (isLoad) return metric === 'weight' ? part.weight !== undefined : !part.band
      return valueOf(set, metric, unit, withBar) !== undefined && (!load || compareLoad(set, load, exercise).order === 0)
    })
    const best = bestOf(fitting, exercise)
    if (best) points.push({ session, set: best.set, value: valueOf(best.set, metric, unit, withBar)! })
    else if (!load) left++
  }
  return { points, unit, withBar, left }
}

function valueOf(set: SetRecord, metric: Metric, unit: Unit, withBar: boolean): number | undefined {
  const [part] = set.parts
  if (metric === 'reps') return part.reps
  if (metric === 'time') return part.seconds
  if (metric === 'distance') return part.meters
  if (metric === 'assist') return convert(part.assist ?? 0, part.unit, unit)
  const load = recordedLoad(set, withBar)
  return load === undefined ? undefined : convert(load, part.unit, unit)
}

function recordedLoad({ parts: [{ weight, unit = 'kg' }], bar }: SetRecord, withBar: boolean) {
  return weight !== undefined && withBar && bar ? totalLoad(weight, unit, bar) : weight
}

function convertExact(value: number, from: Unit = 'kg', to: Unit) {
  if (from === to) return value
  return from === 'lb' ? value * KG_PER_LB : value / KG_PER_LB
}

/** Rounded to 0.1 when the unit changes. Only for charts: what was entered is never converted. */
export const convert = (value: number, from: Unit = 'kg', to: Unit) => {
  if (from === to) return value
  return Math.round(convertExact(value, from, to) * 10) / 10
}

/** The unit used most. */
export function mainUnit(done: Done[], exercise: Exercise): Unit {
  const units = done.flatMap(({ set }) => set.parts[0].unit ?? [])
  const kg = units.filter((unit) => unit === 'kg').length
  return !units.length ? exercise.unit : kg * 2 > units.length ? 'kg' : kg * 2 < units.length ? 'lb' : exercise.unit
}

/** Round values for an axis that covers the given range, at most `count` steps. */
export function axisTicks(min: number, max: number, metric: Metric, count = 4): number[] {
  const steps = metric === 'time' ? TIME_STEPS : metric === 'reps' ? WHOLE_STEPS : NUMBER_STEPS
  const wanted = Math.max(max - min, metric === 'reps' ? 2 : metric === 'time' ? 15 : 1) / count
  const unit = metric === 'time' ? 1 : 10 ** Math.floor(Math.log10(wanted))
  const step = (steps.find((candidate) => candidate * unit >= wanted) ?? Math.ceil(wanted / 3600) * 3600) * unit
  const whole = metric === 'reps' ? Math.max(1, step) : step
  const first = Math.max(0, Math.floor(min / whole))
  const last = Math.max(first + 1, Math.ceil(max / whole))
  return Array.from({ length: last - first + 1 }, (_, index) => Math.round((first + index) * whole * 1000) / 1000)
}

const NUMBER_STEPS = [1, 2, 2.5, 5, 10]
const WHOLE_STEPS = [1, 2, 5, 10]
const TIME_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]
