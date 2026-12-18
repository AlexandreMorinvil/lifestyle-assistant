import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, restoreBackup } from '../db/backup'
import { db, TrackerDb } from '../db/db'
import { importSessions } from '../db/importSessions'
import * as library from '../db/library'
import { seedExercises, seedSessionTypes } from '../db/seed'
import * as sessions from '../db/sessions'
import { makeEntry, makeExercise, makeSession, makeSet } from '../domain/testData'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

/** Runs a write, and gives back its result and what it noted for sending. */
async function noted<T>(write: () => Promise<T>): Promise<{ result: T; keys: string[] }> {
  await db.outbox.clear()
  const result = await write()
  return { result, keys: (await db.outbox.toArray()).map(({ key }) => key) }
}

/** The same, for a write that can be undone: both must be noted. */
async function expectBothNoted(write: () => Promise<() => Promise<unknown>>, keys: string[]) {
  const done = await noted(write)
  expect(done.keys).toEqual(keys)
  expect((await noted(done.result)).keys).toEqual(keys)
}

describe('every write is noted for sending', () => {
  it('for sessions', async () => {
    const { result: id, keys } = await noted(() => sessions.startSession('type-legs', ''))
    const key = [`sessions/${id}`]
    expect(keys).toEqual(key)
    const draft = { parts: [{ reps: 5, weight: 20 }], failed: false, note: '' }
    const entry = await sessions.addEntry(id, 'exercise-squat')
    const set = await sessions.logSet(id, entry, draft, true)
    const { startedAt } = (await db.sessions.get(id))!
    const writes: (() => Promise<unknown>)[] = [
      () => sessions.addEntry(id, 'exercise-plank'),
      () => sessions.setEntries(id, (entries) => entries),
      () => sessions.setEntryNote(id, entry, 'note'),
      () => sessions.logSet(id, entry, draft, true),
      () => sessions.editSet(id, entry, set, draft),
      () => sessions.endSession(id, { startedAt, endedAt: startedAt }, ''),
      () => sessions.reopenSession(id),
    ]
    for (const write of writes) expect((await noted(write)).keys, String(write)).toEqual(key)
    await expectBothNoted(() => sessions.removeSet(id, entry, set), key)
    await expectBothNoted(() => sessions.removeEntry(id, entry), key)
    await expectBothNoted(() => sessions.markReviewed(id), key)
    await expectBothNoted(() => sessions.deleteSession(id), key)
  })

  it('for exercises and session types', async () => {
    const exercise = await noted(() => library.createExercise(makeExercise({ name: 'New' })))
    expect(exercise.keys).toEqual([`exercises/${exercise.result}`])
    expect((await noted(() => library.updateExercise('exercise-squat', { note: 'x' }))).keys).toEqual(['exercises/exercise-squat'])
    await expectBothNoted(() => library.deleteExercise('exercise-squat'), ['exercises/exercise-squat'])

    const type = await noted(() => library.createSessionType({ name: 'Run', color: 'red', order: 9, archived: false }))
    const typeKey = `sessionTypes/${type.result}`
    expect(type.keys).toEqual([typeKey])
    expect((await noted(() => library.updateSessionType(type.result, { name: 'Running' }))).keys).toEqual([typeKey])
    const ordered = await noted(() => library.orderSessionTypes([type.result, 'type-abs']))
    expect(ordered.keys.sort()).toEqual([typeKey, 'sessionTypes/type-abs'].sort())
    await expectBothNoted(() => library.deleteSessionType(type.result), [typeKey])

    const entry = makeEntry('exercise-squat', [makeSet({ reps: 5, weight: 40 })])
    await db.sessions.add(makeSession('2026-01-01T12:00:00.000Z', [entry], { id: 's' }))
    await expectBothNoted(() => library.addBarToPastSets('exercise-squat', { weight: 20, unit: 'kg' }), ['sessions/s'])
  })

  it('for routines and settings', async () => {
    const fields = { name: 'Legs', typeId: 'type-legs', items: [{ id: 'i', exerciseId: 'exercise-squat', supersetId: null }] }
    const first = await noted(() => library.createRoutine(fields))
    const key = `routines/${first.result}`
    expect(first.keys).toEqual([key])
    expect((await noted(() => library.updateRoutine(first.result, { name: 'Legs A' }))).keys).toEqual([key])
    const second = await library.createRoutine({ ...fields, name: 'Legs B' })
    expect((await db.routines.get(second))?.order).toBe(1)
    const ordered = await noted(() => library.orderRoutines([second, first.result]))
    expect(ordered.keys.sort()).toEqual([key, `routines/${second}`].sort())
    await expectBothNoted(() => library.deleteRoutine(first.result), [key])
    for (let i = 0; i < 2; i++) expect((await noted(() => library.updateSettings({ rest: 60 + i }))).keys).toEqual(['settings/settings'])
    expect(await db.settings.toArray()).toMatchObject([{ id: 'settings', rest: 61 }])
  })

  it('for body weights', async () => {
    const added = await noted(() => library.addBodyWeight({ at: '2026-12-01T12:00:00.000Z', weight: 76, unit: 'kg' }))
    const key = `bodyWeights/${added.result}`
    expect(added.keys).toEqual([key])
    expect((await noted(() => library.updateBodyWeight(added.result, { weight: 75.5 }))).keys).toEqual([key])
    await expectBothNoted(() => library.deleteBodyWeight(added.result), [key])
    expect(await db.bodyWeights.toArray()).toMatchObject([{ weight: 75.5, unit: 'kg' }])
  })

  it('for plans, and the session that carries one out', async () => {
    const added = await noted(() => library.createPlan({ day: '2026-12-20', typeId: 'type-legs', items: [], note: '' }))
    const key = `plans/${added.result}`
    expect(added.keys).toEqual([key])
    expect((await noted(() => library.updatePlan(added.result, { day: '2026-12-21' }))).keys).toEqual([key])
    await expectBothNoted(() => library.deletePlan(added.result), [key])
    expect(await db.plans.toArray()).toMatchObject([{ day: '2026-12-21', sessionId: null }])
    const started = await noted(() => sessions.startSession('type-legs', '', [], added.result))
    expect(started.keys.sort()).toEqual([key, `sessions/${started.result}`].sort())
  })

  it('for files', async () => {
    const backup = await createBackup(db)
    const exercises = [...backup.data.exercises, makeExercise({ id: 'row', name: 'Seated row' })]
    const old = makeSession('2026-01-01T12:00:00.000Z', [makeEntry('row')], { id: 'old' })
    const file = { ...backup, data: { ...backup.data, exercises, sessions: [old] } }
    await expectBothNoted(async () => (await importSessions(db, file)).undo, ['exercises/row', 'sessions/old'])

    await db.sessions.add(makeSession('2026-01-01T12:00:00.000Z', [], { id: 'gone' }))
    const { keys } = await noted(() => restoreBackup(db, backup))
    expect(keys).toContain('sessions/gone')
    expect(keys).toHaveLength(backup.data.exercises.length + backup.data.sessionTypes.length + 1)
  })

  it('together with the change, or not at all', async () => {
    const id = await sessions.startSession('type-legs', '')
    await db.outbox.clear()
    const failing = sessions.updateSession(id, () => {
      throw new Error('stop')
    })
    await expect(failing).rejects.toThrow('stop')
    expect(await db.outbox.count()).toBe(0)
  })
})

it('a database of version 2 opens with the same data', async () => {
  const entry = makeEntry('exercise-squat', [makeSet({ reps: 5, weight: 40, unit: 'kg' })])
  const old = new Dexie('version-2')
  old.version(2).stores({ sessionTypes: 'id', exercises: 'id', sessions: 'id, startedAt' })
  await old.table('sessionTypes').bulkAdd(seedSessionTypes())
  await old.table('exercises').bulkAdd(seedExercises())
  await old.table('sessions').add(makeSession('2026-10-07T04:00:00.000Z', [entry]))
  const before = {
    sessionTypes: await old.table('sessionTypes').toArray(),
    exercises: await old.table('exercises').toArray(),
    sessions: await old.table('sessions').toArray(),
  }
  old.close()
  const opened = new TrackerDb('version-2')
  expect((await createBackup(opened)).data).toEqual({ ...before, routines: [], settings: [], bodyWeights: [], plans: [] })
  expect(await opened.outbox.count()).toBe(0)
  await opened.delete()
})

it('a database of version 5 opens with the same data, and a place for body weights and plans', async () => {
  const old = new Dexie('version-5')
  const tables = { sessionTypes: 'id', exercises: 'id', sessions: 'id, startedAt', routines: 'id', settings: 'id' }
  old.version(5).stores({ ...tables, outbox: 'key', synced: 'key', syncState: 'key' })
  const stamps = { createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z' }
  const pending = { key: 'sessions/s', kind: 'sessions', id: 's', changedAt: stamps.updatedAt, mode: 'edit', rev: 1 }
  await old.table('sessionTypes').bulkAdd(seedSessionTypes())
  await old.table('exercises').bulkAdd(seedExercises())
  await old.table('sessions').add(makeSession('2026-10-07T04:00:00.000Z', [makeEntry('exercise-squat', [makeSet({ reps: 5, weight: 40 })])], { id: 's' }))
  await old.table('settings').add({ id: 'settings', rest: 75, ...stamps })
  await old.table('outbox').add(pending)
  const before: Record<string, unknown[]> = { bodyWeights: [], plans: [] }
  for (const name of Object.keys(tables)) before[name] = await old.table(name).toArray()
  old.close()
  const opened = new TrackerDb('version-5')
  expect((await createBackup(opened)).data).toEqual(before)
  // What was waiting to be sent still is, and nothing else.
  expect(await opened.outbox.toArray()).toEqual([pending])
  await opened.delete()
})

it('a database of version 6 opens with the same data, and a place for plans', async () => {
  const old = new Dexie('version-6')
  const tables = { sessionTypes: 'id', exercises: 'id', sessions: 'id, startedAt', routines: 'id', settings: 'id', bodyWeights: 'id' }
  old.version(6).stores({ ...tables, outbox: 'key', synced: 'key', syncState: 'key' })
  const stamps = { createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z' }
  await old.table('sessionTypes').bulkAdd(seedSessionTypes())
  await old.table('exercises').bulkAdd(seedExercises())
  await old.table('sessions').add(makeSession('2026-10-07T04:00:00.000Z', [makeEntry('exercise-squat', [makeSet({ reps: 5, weight: 40 })])]))
  await old.table('bodyWeights').add({ id: 'w', at: stamps.createdAt, weight: 76, unit: 'kg', ...stamps })
  const before: Record<string, unknown[]> = { plans: [] }
  for (const name of Object.keys(tables)) before[name] = await old.table(name).toArray()
  old.close()
  const opened = new TrackerDb('version-6')
  expect((await createBackup(opened)).data).toEqual(before)
  expect(await opened.outbox.count()).toBe(0)
  await opened.delete()
})
