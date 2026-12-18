import type { Entry, Exercise, Routine, RoutineItem } from '../db/types'
import { tidySupersets } from './entries'
import { newId } from './id'
import { normalize } from './search'

/** One entry per exercise, as in a session. Merging two exercises can leave one twice. */
const withoutRepeats = <T extends RoutineItem>(items: T[]): T[] =>
  items.filter((item, index) => items.findIndex((other) => other.exerciseId === item.exerciseId) === index)

/** The exercises a session can start with. Archived ones are no longer done, so they are left out. */
export function usableItems(routine: Pick<Routine, 'items'>, exerciseById: Map<string, Exercise>): RoutineItem[] {
  const usable = routine.items.filter((item) => exerciseById.get(item.exerciseId)?.archived === false)
  return tidySupersets(withoutRepeats(usable))
}

/** Adds exercises to a list. Those it already has stay where they are. */
export const appendItems = (items: RoutineItem[], added: RoutineItem[]): RoutineItem[] =>
  tidySupersets(withoutRepeats([...items, ...withNewIds(added)]))

/** New ids, so that two sessions never share one. */
function withNewIds(items: RoutineItem[]): RoutineItem[] {
  const supersets = new Map<string, string>()
  const newSuperset = (id: string) => supersets.get(id) ?? supersets.set(id, newId()).get(id)!
  return items.map(({ exerciseId, supersetId }) => ({
    id: newId(),
    exerciseId,
    supersetId: supersetId && newSuperset(supersetId),
  }))
}

export const toEntries = (items: RoutineItem[]): Entry[] => withNewIds(items).map((item) => ({ ...item, note: '', sets: [] }))

/** What a session did, as the items of a new routine: the exercises, their order and their supersets. */
export const toItems = (entries: Entry[]): RoutineItem[] => withNewIds(tidySupersets(withoutRepeats(entries)))

/** "Legs", then "Legs 2", "Legs 3". */
export function suggestName(typeName: string, routines: Routine[]): string {
  const taken = new Set(routines.map((routine) => normalize(routine.name)))
  for (let number = 1; ; number++) {
    const name = number === 1 ? typeName : `${typeName} ${number}`
    if (!taken.has(normalize(name))) return name
  }
}
