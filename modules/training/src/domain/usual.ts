import type { Exercise, Session } from '../db/types'

const RECENT_SESSIONS = 12

/**
 * Exercises to suggest for a session type, best first: those done in its recent
 * sessions (most frequent, then most recent), then the ones marked as usual for it.
 * `sessions` must be sorted from newest to oldest.
 */
export function usualExercises(exercises: Exercise[], sessions: Session[], typeId: string): Exercise[] {
  const count = new Map<string, number>()
  const recency = new Map<string, number>()
  sessions
    .filter((session) => session.typeId === typeId && session.endedAt !== null)
    .slice(0, RECENT_SESSIONS)
    .forEach((session, age) => {
      for (const id of new Set(session.entries.filter((e) => e.sets.length > 0).map((e) => e.exerciseId))) {
        count.set(id, (count.get(id) ?? 0) + 1)
        if (!recency.has(id)) recency.set(id, age)
      }
    })

  return exercises
    .filter((exercise) => !exercise.archived && (count.has(exercise.id) || exercise.usualFor.includes(typeId)))
    .map((exercise, position) => ({ exercise, position }))
    .sort(
      (a, b) =>
        (count.get(b.exercise.id) ?? 0) - (count.get(a.exercise.id) ?? 0) ||
        (recency.get(a.exercise.id) ?? Infinity) - (recency.get(b.exercise.id) ?? Infinity) ||
        a.position - b.position,
    )
    .map(({ exercise }) => exercise)
}
