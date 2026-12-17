import type { Entry } from '../db/types'

/** An exercise of a session or of a routine. */
export type Linked = Pick<Entry, 'id' | 'supersetId'>

/** Splits the list into blocks: a superset is one block, any other exercise is its own. */
export function toBlocks<T extends Linked>(entries: T[]): T[][] {
  const blocks: T[][] = []
  for (const entry of entries) {
    const block = blocks.at(-1)
    if (block && entry.supersetId && block[0].supersetId === entry.supersetId) block.push(entry)
    else blocks.push([entry])
  }
  return blocks
}

/**
 * Moves an exercise one place. Inside a superset it swaps with its neighbour; at the
 * edge of the superset, the whole superset moves, so a superset is never split.
 */
export function moveEntry<T extends Linked>(entries: T[], id: string, direction: -1 | 1): T[] {
  const blocks = toBlocks(entries)
  const blockIndex = blocks.findIndex((block) => block.some((entry) => entry.id === id))
  if (blockIndex < 0) return entries
  const block = blocks[blockIndex]
  const index = block.findIndex((entry) => entry.id === id)
  if (block[index + direction]) swap(block, index, index + direction)
  else if (blocks[blockIndex + direction]) swap(blocks, blockIndex, blockIndex + direction)
  return blocks.flat()
}

function swap<T>(list: T[], a: number, b: number) {
  ;[list[a], list[b]] = [list[b], list[a]]
}

/** Links the given exercises to `id` and places them right after it. Members not listed leave the group. */
export function setSuperset(entries: Entry[], id: string, otherIds: string[], newSupersetId: string): Entry[] {
  const anchor = entries.find((entry) => entry.id === id)
  if (!anchor) return entries
  const previousGroup = anchor.supersetId
  const members = new Set(otherIds.length ? [id, ...otherIds] : [])
  const supersetId = previousGroup ?? newSupersetId

  const updated = entries.map((entry) => {
    if (members.has(entry.id)) return { ...entry, supersetId }
    if (previousGroup && entry.supersetId === previousGroup) return { ...entry, supersetId: null }
    return entry
  })
  if (!members.size) return updated

  const first = updated.findIndex((entry) => members.has(entry.id))
  const group = updated.filter((entry) => members.has(entry.id))
  const before = updated.slice(0, first)
  const after = updated.slice(first).filter((entry) => !members.has(entry.id))
  return tidySupersets([...before, ...group, ...after])
}

/** A superset needs at least two exercises. */
export function tidySupersets<T extends Linked>(entries: T[]): T[] {
  const size = new Map<string, number>()
  for (const { supersetId } of entries) if (supersetId) size.set(supersetId, (size.get(supersetId) ?? 0) + 1)
  return entries.map((entry) =>
    entry.supersetId && size.get(entry.supersetId) === 1 ? { ...entry, supersetId: null } : entry,
  )
}

/** The exercise to do after logging a set: the next in the superset, or the same one. */
export function nextInSuperset(entries: Entry[], id: string): string {
  const current = entries.find((entry) => entry.id === id)
  if (!current?.supersetId) return id
  const group = entries.filter((entry) => entry.supersetId === current.supersetId)
  return group[(group.indexOf(current) + 1) % group.length].id
}
