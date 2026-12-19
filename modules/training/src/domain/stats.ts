import type { Exercise, Session, SetRecord, Unit } from '../db/types'
import { KG_PER_LB, totalLoad } from './bar'
import { liftsBody, type BodyWeightAt } from './bodyWeight'
import { compareSets, isResult, type Comparison, type Fact } from './compare'
import { beats, bestOf, mainUnit, type Done } from './progress'

// The period

/** Shortest first. */
export const PERIODS = ['week', 'month', 'quarter', 'half', 'year', 'all'] as const
export type PeriodChoice = (typeof PERIODS)[number]

const MONTHS: Record<Exclude<PeriodChoice, 'all' | 'week'>, number> = { month: 1, quarter: 3, half: 6, year: 12 }

/** The first moment of the period, as text to compare with `startedAt`. Everything is after ''. */
export function sinceOf(period: PeriodChoice, now: Date): string {
  if (period === 'all') return ''
  // Today and the six days before it.
  if (period === 'week') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString()
  const month = now.getMonth() - MONTHS[period]
  // On the 31st, a month back is the last day of a shorter month, not a day of the month after it.
  const last = new Date(now.getFullYear(), month + 1, 0).getDate()
  return new Date(now.getFullYear(), month, Math.min(now.getDate(), last)).toISOString()
}

/** Finished sessions from that moment on, newest first like `sessions`. */
export const finishedSince = (sessions: Session[], since: string) =>
  sessions.filter((session) => session.endedAt !== null && session.startedAt >= since)

/** Every result of every exercise, oldest first. The same as `resultsOf` for each, in one pass. */
export function resultsByExercise(sessions: Session[]): Map<string, Done[]> {
  const results = new Map<string, Done[]>()
  for (const session of sessions.toReversed())
    for (const { exerciseId, sets } of session.entries)
      for (const set of sets.filter(isResult)) {
        const done = results.get(exerciseId)
        if (done) done.push({ session, set })
        else results.set(exerciseId, [{ session, set }])
      }
  return results
}

// How an exercise changed over a period

export type Verdict = 'better' | 'same' | 'lower' | 'unknown' | 'once'

export interface Trend {
  exercise: Exercise
  done: Done[]
  sessions: number
  verdict: Verdict
  /** The best sets at the beginning and at the end. With a single session, both are its best. */
  first: SetRecord
  last: SetRecord
  comparison: Comparison
}

/** A single bad day must not decide, so several sessions on each side do. */
const SIDE = 3

/** Pauses and drops are told, but too small to call months of training better or lower. */
const MINOR: ReadonlySet<Fact['kind']> = new Set(['pauses', 'firstPause', 'drops'])

/** Compares the best set of the first sessions with the best set of the last ones. `done` must not be empty. */
export function trendOf(done: Done[], exercise: Exercise): Trend {
  const sessions = [...new Set(done.map(({ session }) => session))]
  const side = Math.max(1, Math.min(SIDE, Math.floor(sessions.length / 2)))
  const bestIn = (part: Session[]) => bestOf(done.filter(({ session }) => part.includes(session)), exercise)!.set
  const first = bestIn(sessions.slice(0, side))
  const last = bestIn(sessions.slice(-side))
  const comparison = compareSets(last, first, exercise)
  return { exercise, done, sessions: sessions.length, first, last, comparison, verdict: verdictOf(comparison, sessions.length) }
}

function verdictOf({ order, facts }: Comparison, sessions: number): Verdict {
  if (sessions === 1) return 'once'
  if (order === null) return 'unknown'
  if (!facts.some(({ kind }) => !MINOR.has(kind))) return 'same'
  return order > 0 ? 'better' : 'lower'
}

/** One trend per exercise, the most practiced first, then the most recent. */
export function trendsOf(sessions: Session[], exerciseById: Map<string, Exercise>): Trend[] {
  const trends: Trend[] = []
  for (const [id, done] of resultsByExercise(sessions)) {
    const exercise = exerciseById.get(id)
    if (exercise) trends.push(trendOf(done, exercise))
  }
  const lastDay = ({ done }: Trend) => done.at(-1)!.session.startedAt
  return trends.sort((a, b) => b.sessions - a.sessions || lastDay(b).localeCompare(lastDay(a)))
}

export const countVerdict = (trends: Trend[], verdict: Verdict) => trends.filter((trend) => trend.verdict === verdict).length

// New bests

export interface NewBest extends Done {
  exercise: Exercise
}

/**
 * Every "New best" since the beginning, newest first. The same as the badges of `marksOf`, but
 * following each exercise once instead of going back through its history for every session.
 */
export function newBests(sessions: Session[], exerciseById: Map<string, Exercise>): NewBest[] {
  const found: NewBest[] = []
  for (const [id, done] of resultsByExercise(sessions)) {
    const exercise = exerciseById.get(id)
    if (!exercise) continue
    let best: Done | undefined
    // Sessions of the same moment, such as two imported on one day, are not before each other.
    for (const moment of Map.groupBy(done, ({ session }) => session.startedAt).values()) {
      for (const own of Map.groupBy(moment, ({ session }) => session).values()) {
        const top = bestOf(own, exercise)!
        if (best && beats(top.set, best.set, exercise)) found.push({ ...top, exercise })
      }
      best = bestOf(best ? [best, ...moment] : moment, exercise)
    }
  }
  return found.sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt))
}

// The amount of work

export type WorkMetric = 'sets' | 'reps' | 'moved'

export interface WorkPoint {
  session: Session
  value: number
}

export interface Work {
  points: WorkPoint[] // oldest first
  unit: Unit // of the weight moved
  /** Sets that could not be counted: without reps or a weight, or with a band. */
  leftSets: number
  /** Sessions from before the first body weight. */
  leftSessions: number
  /** Sets with plates on each side but no bar, where others have one: only their plates are counted. */
  withoutBar: number
}

const setsIn = (session: Session, exerciseId?: string) =>
  session.entries.filter((entry) => exerciseId === undefined || entry.exerciseId === exerciseId)

/** All reps of a set with its drops, both sides together. undefined when some were not recorded. */
function repsIn(set: SetRecord, { repsPerSide }: Pick<Exercise, 'repsPerSide'>): number | undefined {
  let reps = 0
  for (const part of set.parts) {
    if (part.reps === undefined) return undefined
    reps += part.reps * (repsPerSide ? 2 : 1)
  }
  return reps
}

const toKg = (value: number, unit: Unit = 'kg') => (unit === 'lb' ? value * KG_PER_LB : value)

/** Reps × weight in kg, over the whole set. undefined when a part of it is not known. */
export function movedIn(set: SetRecord, exercise: Exercise, body: ReturnType<BodyWeightAt>): number | undefined {
  const onBody = liftsBody(exercise)
  let moved = 0
  for (const { reps, weight, assist, unit = 'kg', band } of set.parts) {
    if (reps === undefined || band) return undefined
    let load: number
    if (weight === undefined) {
      if (!onBody) return undefined
      load = 0
    } else if (exercise.weightMode === 'perSide') load = toKg(set.bar ? totalLoad(weight, unit, set.bar) : 2 * weight, unit)
    else load = toKg(exercise.weightMode === 'perArm' ? 2 * weight : weight, unit)
    if (onBody) {
      if (!body) return undefined
      load = Math.max(0, load + toKg(body.weight, body.unit) - toKg(assist ?? 0, unit))
    }
    moved += reps * (exercise.repsPerSide ? 2 : 1) * load
  }
  return moved
}

/** What can be drawn about whole sessions for an exercise. */
export function workMetricsOf(done: Done[], exercise: Exercise): WorkMetric[] {
  const hasReps = done.some(({ set }) => set.parts[0].reps !== undefined)
  const hasLoad = liftsBody(exercise) || done.some(({ set }) => set.parts[0].weight !== undefined)
  return ['sets', ...(hasReps ? (['reps', ...(hasLoad ? (['moved'] as const) : [])] as const) : [])]
}

/** One point per finished session, optionally including the open workout. `sessions` is sorted newest first. */
export function workOf(sessions: Session[], exercise: Exercise, metric: WorkMetric, bodyWeightAt: BodyWeightAt, openId?: string): Work {
  const own = sessions
    .filter((session) => session.endedAt !== null || session.id === openId)
    .map((session) => ({ session, sets: setsIn(session, exercise.id).flatMap((entry) => entry.sets) }))
    .filter(({ sets }) => sets.length)
    .toReversed()
  const unit = mainUnit(own.flatMap(({ session, sets }) => sets.map((set) => ({ session, set }))), exercise)
  const work: Work = { points: [], unit, leftSets: 0, leftSessions: 0, withoutBar: 0 }
  const lacksBar = (set: SetRecord) => exercise.weightMode === 'perSide' && !set.bar && set.parts[0].weight !== undefined
  const someBars = own.some(({ sets }) => sets.some((set) => set.bar))
  for (const { session, sets } of own) {
    const body = metric === 'moved' && liftsBody(exercise) ? bodyWeightAt(session.startedAt) : undefined
    if (metric === 'moved' && liftsBody(exercise) && !body) {
      work.leftSessions++
      continue
    }
    const values = sets.map((set) => (metric === 'sets' ? 1 : metric === 'reps' ? repsIn(set, exercise) : movedIn(set, exercise, body)))
    const known = values.filter((value) => value !== undefined)
    work.leftSets += values.length - known.length
    if (!known.length) continue
    if (metric === 'moved' && someBars) work.withoutBar += sets.filter((set, index) => values[index] !== undefined && lacksBar(set)).length
    const total = known.reduce((sum, value) => sum + value, 0)
    const shown = metric === 'moved' ? Math.round(unit === 'lb' ? total / KG_PER_LB : total) : Math.round(total * 10) / 10
    work.points.push({ session, value: shown })
  }
  return work
}

/** Sets or reps of whole sessions, over all their exercises. Weight is not added up: one machine would decide. */
export function sessionWork(sessions: Session[], exerciseById: Map<string, Exercise>, metric: 'sets' | 'reps') {
  const points: WorkPoint[] = []
  let leftSets = 0
  for (const session of sessions.toReversed()) {
    const values = session.entries.flatMap((entry) =>
      entry.sets.flatMap((set) => {
        if (metric === 'sets') return [1]
        // A plank has no reps by nature: nothing is missing.
        if (set.parts[0].reps === undefined && (set.parts[0].seconds !== undefined || set.parts[0].meters !== undefined)) return []
        const exercise = exerciseById.get(entry.exerciseId)
        return [repsIn(set, exercise ?? { repsPerSide: false })]
      }),
    )
    const known = values.filter((value) => value !== undefined)
    leftSets += values.length - known.length
    if (known.length) points.push({ session, value: Math.round(known.reduce((sum, value) => sum + value, 0) * 10) / 10 })
  }
  return { points, leftSets }
}
