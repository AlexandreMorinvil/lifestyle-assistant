import { expect, it } from 'vitest'
import type { Routine, RoutineItem } from '../db/types'
import { appendItems, suggestName, toEntries, toItems, usableItems } from './routines'
import { makeEntry, makeExercise, makeRoutine, makeSet } from './testData'

const item = (exerciseId: string, supersetId: string | null = null): RoutineItem => ({ id: `item-${exerciseId}`, exerciseId, supersetId })
const shape = (items: RoutineItem[]) => items.map(({ exerciseId, supersetId }) => [exerciseId, supersetId])

it('a routine made from a session keeps the order and the supersets, with ids of its own', () => {
  const entries = [
    makeEntry('a', [makeSet({ reps: 5 })], { note: 'today only' }),
    makeEntry('b', [], { supersetId: 's' }),
    makeEntry('c', [], { supersetId: 's' }),
    makeEntry('a'), // an imported session can hold one twice
    makeEntry('d', [], { supersetId: 'alone' }),
  ]
  const items = toItems(entries)
  const linked = items[1].supersetId
  expect(shape(items)).toEqual([['a', null], ['b', linked], ['c', linked], ['d', null]])
  expect(linked).not.toBe('s')
  expect(Object.keys(items[0]).sort()).toEqual(['exerciseId', 'id', 'supersetId'])

  const [first, second] = [toEntries(items), toEntries(items)]
  expect(first.map((entry) => [entry.exerciseId, entry.sets, entry.note])).toEqual([['a', [], ''], ['b', [], ''], ['c', [], ''], ['d', [], '']])
  expect(first[1].supersetId).toBe(first[2].supersetId)
  expect(first[1].supersetId).not.toBe(second[1].supersetId)
  expect(new Set([...items, ...first, ...second].map(({ id }) => id)).size).toBe(12)
})

it('archived, unknown and repeated exercises are left out when starting', () => {
  const known = new Map([makeExercise({ id: 'a' }), makeExercise({ id: 'b', archived: true }), makeExercise({ id: 'c' })].map((e) => [e.id, e]))
  const routine: Routine = makeRoutine([item('a', 's'), item('b', 's'), item('gone'), item('c'), item('a')])
  expect(shape(usableItems(routine, known))).toEqual([['a', null], ['c', null]])
  expect(routine.items).toHaveLength(5)
})

it('a suggested name is never taken', () => {
  const named = (name: string) => makeRoutine([], { name })
  expect(suggestName('Legs', [])).toBe('Legs')
  expect(suggestName('Legs', [named('legs'), named('Abs')])).toBe('Legs 2')
  expect(suggestName('Legs', [named('Legs'), named('Legs 2')])).toBe('Legs 3')
})

it('adding a routine to a list skips what is already there, and leaves no superset of one', () => {
  const item = (exerciseId: string, supersetId: string | null = null) => ({ id: exerciseId, exerciseId, supersetId })
  const added = [item('a', 's'), item('b', 's'), item('c', 's2'), item('d', 's2')]
  const list = appendItems([item('a')], added)
  expect(list.map(({ exerciseId }) => exerciseId)).toEqual(['a', 'b', 'c', 'd'])
  expect(list[1].supersetId).toBeNull()
  expect(list[2].supersetId).toBe(list[3].supersetId)
  expect(list[2].supersetId).not.toBeNull()
  expect(appendItems(list, added)).toEqual(list)
})
