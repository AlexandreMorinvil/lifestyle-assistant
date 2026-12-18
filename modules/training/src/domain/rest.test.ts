import { describe, expect, it } from 'vitest'
import type { Exercise, Session } from '../db/types'
import { followsButton, restAfterLastSet, type ManualRest } from './rest'
import { makeEntry, makeExercise, makeSession, makeSet } from './testData'
import { formatCountdown } from './time'

const at = (minute: number) => `2026-12-12T08:${String(minute).padStart(2, '0')}:00.000Z`
const set = (minute: number | null) => makeSet({ reps: 5 }, { id: `set-${minute}`, loggedAt: minute === null ? null : at(minute) })
const exercises = new Map<string, Exercise>(
  [makeExercise({ id: 'squat', rest: 105 }), makeExercise({ id: 'row' }), makeExercise({ id: 'run', rest: 0 })].map((e) => [e.id, e]),
)
const rest = (entries: Session['entries'], usual = 90) =>
  restAfterLastSet(makeSession(at(0), entries, { endedAt: null }), exercises, usual)

describe('the rest after a set', () => {
  it('follows the last set that was logged, wherever it is in the list', () => {
    const entries = [makeEntry('row', [set(1), set(9)]), makeEntry('squat', [set(4)])]
    expect(rest(entries)).toEqual({ setId: 'set-9', startedAt: at(9), seconds: 90 })
    // Undoing that set goes back to the rest before it.
    expect(rest([makeEntry('row', [set(1)]), entries[1]])).toEqual({ setId: 'set-4', startedAt: at(4), seconds: 105 })
  })

  it('is absent without a logged set, and when the timer is off', () => {
    expect(rest([])).toBeNull()
    expect(rest([makeEntry('row'), makeEntry('squat', [set(null)])])).toBeNull()
    expect(rest([makeEntry('run', [set(1)])])).toBeNull()
    expect(rest([makeEntry('row', [set(1)])], 0)).toBeNull()
    expect(rest([makeEntry('squat', [set(1)])], 0)?.seconds).toBe(105)
  })

  it('comes at the end of each round of a superset', () => {
    const pair = (a: number[], b: number[]) => [
      makeEntry('row', a.map(set), { supersetId: 's' }),
      makeEntry('squat', b.map(set), { supersetId: 's' }),
      makeEntry('run'),
    ]
    expect(rest(pair([1], []))).toBeNull()
    expect(rest(pair([1], [2]))?.setId).toBe('set-2')
    expect(rest(pair([1, 3], [2]))).toBeNull()
    expect(rest(pair([1, 3], [2, 4]))?.setId).toBe('set-4')
    // Started with the other one.
    expect(rest(pair([], [1]))).toBeNull()
    expect(rest(pair([2], [1]))?.setId).toBe('set-2')
  })
})

describe('a rest started with the button', () => {
  const session = (...minutes: number[]) => makeSession(at(0), [makeEntry('row', minutes.map(set))], { id: 's', endedAt: null })
  const manual: ManualRest = { sessionId: 's', startedAt: at(5), seconds: 120 }

  it('needs no set, and belongs to one session', () => {
    expect(followsButton(session(), manual, 'manual')).toBe(true)
    expect(followsButton(session(1), manual, 'both')).toBe(true)
    expect(followsButton(session(), manual, 'auto')).toBe(false)
    expect(followsButton(session(), { ...manual, sessionId: 'other' }, 'both')).toBe(false)
    expect(followsButton(session(), undefined, 'both')).toBe(false)
  })

  it('goes on when its set is logged late, but not after the next set', () => {
    expect(followsButton(session(1, 6), manual, 'both')).toBe(true)
    expect(followsButton(session(1, 8), manual, 'both')).toBe(false)
    expect(followsButton(session(1, 8), manual, 'manual')).toBe(false)
    const long = { ...manual, seconds: 600 }
    expect(followsButton(session(6, 8), long, 'both')).toBe(false)
    expect(followsButton(session(6, 8), long, 'manual')).toBe(true)
  })

  it('leaves its place to the next set once skipped', () => {
    const skipped = { ...manual, closedAt: at(6) }
    expect(followsButton(session(7), { ...skipped, seconds: 600 }, 'both')).toBe(false)
    expect(followsButton(session(), skipped, 'both')).toBe(true)
  })
})

it('a countdown shows the whole rest first, and 0:00 only at the end', () => {
  expect([90_000, 89_999, 89_000, 1, 0].map(formatCountdown)).toEqual(['1:30', '1:30', '1:29', '0:01', '0:00'])
})
