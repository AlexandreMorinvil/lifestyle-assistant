import type { Exercise } from '../db/types'

/** Ignores case, accents, hyphens and repeated spaces. */
export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const names = (exercise: Exercise) => [exercise.name, ...exercise.aliases]

export function matchesSearch(exercise: Exercise, query: string): boolean {
  const wanted = normalize(query)
  if (!wanted) return true
  return names(exercise).some((name) => {
    const candidate = normalize(name)
    // The second test finds "Pull-up" when "pullup" is typed.
    return (
      wanted.split(' ').every((word) => candidate.includes(word)) ||
      candidate.replaceAll(' ', '').includes(wanted.replaceAll(' ', ''))
    )
  })
}

/** Finds an exercise already using one of these names, so one movement keeps one history. */
export function findNameConflict(exercises: Exercise[], wanted: string[], ownId?: string): Exercise | undefined {
  const keys = new Set(wanted.map(normalize).filter(Boolean))
  return exercises.find((exercise) => exercise.id !== ownId && names(exercise).some((name) => keys.has(normalize(name))))
}

export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
