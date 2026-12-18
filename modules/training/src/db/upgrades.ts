import type { Bar, Exercise, Session } from './types'

const SQUAT = 'exercise-squat'
export const SQUAT_BAR: Bar = { weight: 20, unit: 'kg' }

/**
 * Before database version 2 and backup format 2, squat sets held only the plates on each side.
 * The bar was always 20 kg. Used for the database and for older files,
 * so restoring an old backup does not bring the gap back.
 */
export function addSquatBar<T extends { exercises: Exercise[]; sessions: Session[] }>(data: T): T {
  return addUsualBar(data, SQUAT, SQUAT_BAR)
}

/** The bars of the other exercises with plates on each side. */
export const CONFIRMED_BARS: Readonly<Record<string, Bar>> = {
  'exercise-barbell-bent-over-row': { weight: 20, unit: 'kg' },
  'exercise-barbell-curl': { weight: 10, unit: 'kg' },
  'exercise-inclined-bench-press': { weight: 20, unit: 'kg' },
}

/** The same for database version 4 and backup format 3. What did not change stays the same object. */
export function addConfirmedBars<T extends { exercises: Exercise[]; sessions: Session[] }>(data: T): T {
  return Object.entries(CONFIRMED_BARS).reduce((before, [id, bar]) => addUsualBar(before, id, bar), data)
}

/** Gives an exercise its usual bar, unless it has one, and its past sets too. */
function addUsualBar<T extends { exercises: Exercise[]; sessions: Session[] }>(data: T, id: string, bar: Bar): T {
  const exercise = data.exercises.find((candidate) => candidate.id === id)
  // Counted another way, the numbers may already include the bar.
  if (exercise && exercise.weightMode !== 'perSide') return data
  return {
    ...data,
    exercises: data.exercises.map((other) => (other === exercise && !other.bar ? { ...other, bar } : other)),
    sessions: data.sessions.map((session) => addBar(session, id, bar)),
  }
}

/** Adds the bar to the sets of an exercise that have a weight but no bar. Returns the same session when there are none. */
export function addBar(session: Session, exerciseId: string, bar: Bar): Session {
  if (!session.entries.some((entry) => entry.exerciseId === exerciseId && entry.sets.some(lacksBar))) return session
  return {
    ...session,
    entries: session.entries.map((entry) =>
      entry.exerciseId === exerciseId
        ? { ...entry, sets: entry.sets.map((set) => (lacksBar(set) ? { ...set, bar } : set)) }
        : entry,
    ),
  }
}

export const lacksBar = (set: Session['entries'][number]['sets'][number]) =>
  !set.bar && set.parts.some((part) => part.weight !== undefined)
