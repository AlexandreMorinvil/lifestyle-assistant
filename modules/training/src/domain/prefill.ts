import type { Exercise, Part, Session, SetDraft, SetRecord } from '../db/types'
import { emptyDraft, fieldOf } from './setRules'

export interface LastTime {
  session: Session
  sets: SetRecord[]
}

/** The most recent earlier session containing this exercise. `sessions` must be sorted newest first. */
export function findLastTime(sessions: Session[], exerciseId: string, current: Session): LastTime | undefined {
  for (const session of sessions) {
    if (session.id === current.id || session.startedAt >= current.startedAt) continue
    const sets = session.entries.filter((entry) => entry.exerciseId === exerciseId).flatMap((entry) => entry.sets)
    if (sets.length) return { session, sets }
  }
  return undefined
}

/**
 * Values for the next set: the same set last time, or the previous set today when
 * last time had fewer sets. Pauses, failure and notes describe how a set went, so
 * they are never copied. The bar is the one used today, or else the exercise's usual one:
 * another bar last time was an exception.
 */
export function prefillSet(exercise: Exercise, lastTime: SetRecord[], today: SetRecord[]): SetDraft {
  const source = lastTime[today.length] ?? today.at(-1)
  if (!source) return emptyDraft(exercise)
  return {
    parts: source.parts.map((part) => copyValues(part, exercise)),
    bar: today.at(-1)?.bar ?? exercise.bar ?? source.bar,
    failed: false,
    note: '',
  }
}

function copyValues(part: Part, exercise: Exercise): Part {
  const copy: Record<string, unknown> = { unit: part.unit ?? exercise.unit }
  for (const measure of exercise.measures) {
    const field = fieldOf(measure)
    if (part[field] !== undefined) copy[field] = part[field]
  }
  return copy as Part
}
