import type { Exercise, Session, SessionType } from '../db/types'
import { durationMs } from './time'

export type PeriodKind = 'week' | 'month'

export interface Period {
  start: Date
  end: Date // not included
}

/** Weeks start on Monday. All in local time. */
function startOf(date: Date, kind: PeriodKind): Date {
  if (kind === 'month') return new Date(date.getFullYear(), date.getMonth(), 1)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7))
}

/** Through the calendar, because a day is not always 24 hours long. */
const shift = (start: Date, kind: PeriodKind, count: number) =>
  kind === 'month'
    ? new Date(start.getFullYear(), start.getMonth() + count, 1)
    : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * count)

/** `count` weeks or months in a row, oldest first. The last one contains `now`, or is `back` earlier. */
export function periodsUntil(now: Date, kind: PeriodKind, count: number, back = 0): Period[] {
  const current = startOf(now, kind)
  return Array.from({ length: count }, (_, index) => {
    const start = shift(current, kind, index - count + 1 - back)
    return { start, end: shift(start, kind, 1) }
  })
}

export interface TrainingRow {
  type: SessionType
  /** Finished sessions in each period. */
  sessions: number[]
  /** Their recorded time, in milliseconds. */
  time: number[]
  /** How many sessions have a recorded time. Imported ones have none, so averages leave them out. */
  timed: number
  /** New bests in each period. */
  bests: number[]
}

/** Frequency, duration and new bests by session type, for every type that was ever used. */
export function trainingByType(
  sessions: Session[],
  types: SessionType[],
  periods: Period[],
  bests: { session: Session }[] = [],
): TrainingRow[] {
  const rows = new Map<string, TrainingRow>()
  const used = new Set(sessions.map((session) => session.typeId))
  for (const type of types)
    if (used.has(type.id))
      rows.set(type.id, { type, sessions: periods.map(() => 0), time: periods.map(() => 0), timed: 0, bests: periods.map(() => 0) })
  for (const session of sessions) {
    if (session.endedAt === null) continue
    const index = periodOf(session, periods)
    const row = rows.get(session.typeId)
    if (index < 0 || !row) continue
    row.sessions[index]++
    if (!session.timeKnown) continue
    row.time[index] += durationMs(session.startedAt, session.endedAt)
    row.timed++
  }
  for (const { session } of bests) {
    const index = periodOf(session, periods)
    const row = rows.get(session.typeId)
    if (index >= 0 && row) row.bests[index]++
  }
  return [...rows.values()]
}

function periodOf({ startedAt }: Session, periods: Period[]): number {
  const at = new Date(startedAt)
  return periods.findIndex(({ start, end }) => at >= start && at < end)
}

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

export const NEGLECTED_AFTER_DAYS = 28
const REGULAR_FROM = 3

export interface Neglected {
  exercise: Exercise
  last: string
  sessions: number
}

/** Exercises that were done regularly, but not in the last four weeks. The most recently dropped come first. */
export function neglectedExercises(exercises: Exercise[], sessions: Session[], now: Date): Neglected[] {
  const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() - NEGLECTED_AFTER_DAYS).toISOString()
  const done = new Map<string, { last: string; sessions: number }>()
  for (const session of sessions)
    for (const id of new Set(session.entries.filter((entry) => entry.sets.length).map((entry) => entry.exerciseId))) {
      const known = done.get(id)
      if (!known) done.set(id, { last: session.startedAt, sessions: 1 })
      else {
        known.sessions++
        if (session.startedAt > known.last) known.last = session.startedAt
      }
    }
  return exercises
    .filter((exercise) => !exercise.archived)
    .flatMap((exercise) => {
      const known = done.get(exercise.id)
      return known && known.sessions >= REGULAR_FROM && known.last < limit ? [{ exercise, ...known }] : []
    })
    .sort((a, b) => b.last.localeCompare(a.last))
}
