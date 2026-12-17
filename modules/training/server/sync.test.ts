import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backupToText, createBackup, parseBackup, restoreBackup } from '../src/db/backup'
import { TrackerDb } from '../src/db/db'
import { SEEDED_AT } from '../src/db/seed'
import type { Session } from '../src/db/types'
import { makeEntry, makeExercise, makePlan, makeRoutine, makeSession, makeSet } from '../src/domain/testData'
import { bringBack } from '../src/sync/bringBack'
import { syncOnce } from '../src/sync/engine'
import { recordChange } from '../src/sync/outbox'
import type { AnyRecord, Kind, SyncAnswer, SyncRequest } from '../src/sync/protocol'
import type { Remote } from '../src/sync/remote'
import { SyncStore, createSchema } from './store'

/** Several devices and a real server, without a browser or a network. */
let database: DatabaseSync
let store: SyncStore
let devices: TrackerDb[]
let clock = Date.parse('2026-12-12T08:00:00.000Z')

beforeEach(() => {
  database = new DatabaseSync(':memory:')
  createSchema(database)
  store = new SyncStore(database)
  devices = []
})
afterEach(async () => {
  for (const device of devices) await device.delete()
  database.close()
})

const device = (name: string) => {
  const db = new TrackerDb(`${name}-${Math.random()}`)
  devices.push(db)
  return db
}
/** As over the network: only what JSON can carry. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const remoteOf = (target: () => SyncStore): Remote => ({
  exchange: async (request) => copy(target().sync(copy(request))),
  replaced: async () => target().replaced(),
})
const remote = remoteOf(() => store)
const syncAll = async (...dbs: TrackerDb[]) => {
  for (const db of dbs) await syncOnce(db, remote)
}

/** A change at a known, later moment, noted as the app's own writes are. */
async function write(db: TrackerDb, kind: Kind, record: AnyRecord) {
  const at = new Date((clock += 60_000)).toISOString()
  await db.transaction('rw', db.table(kind), db.outbox, async () => {
    await db.table(kind).put({ ...record, updatedAt: at })
    await recordChange(db, kind, record.id, 'edit', at)
  })
}
async function remove(db: TrackerDb, kind: Kind, id: string) {
  const at = new Date((clock += 60_000)).toISOString()
  await db.transaction('rw', db.table(kind), db.outbox, async () => {
    await db.table(kind).delete(id)
    await recordChange(db, kind, id, 'edit', at)
  })
}

const sortById = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1))
async function content(db: TrackerDb) {
  const { data } = await createBackup(db)
  return {
    sessionTypes: sortById(data.sessionTypes),
    exercises: sortById(data.exercises),
    sessions: sortById(data.sessions),
    routines: sortById(data.routines!),
    settings: data.settings!,
    bodyWeights: sortById(data.bodyWeights!),
    plans: sortById(data.plans!),
  }
}
async function expectSame(...dbs: TrackerDb[]) {
  const [first, ...rest] = await Promise.all(dbs.map(content))
  for (const other of rest) expect(other).toEqual(first)
  for (const db of dbs) expect(await db.outbox.count()).toBe(0)
}
const day = '2026-12-12T07:00:00.000Z'
const squats = (id: string, reps = 5, fields: Partial<Session> = {}) =>
  makeSession(day, [makeEntry('exercise-squat', [makeSet({ reps, weight: 40, unit: 'kg' })])], { id, ...fields })
const note = async (db: TrackerDb, id: string) => (await db.sessions.get(id))?.note

/** Two devices that already share one session. */
async function pair() {
  const a = device('a')
  const b = device('b')
  await write(a, 'sessions', squats('s1'))
  await syncAll(a, b)
  await expectSame(a, b)
  return { a, b }
}

describe('two devices', () => {
  it('pass on a change, a deletion and an undone deletion, both ways', async () => {
    const { a, b } = await pair()
    for (const [from, to] of [[a, b], [b, a]]) {
      const session = (await from.sessions.get('s1'))!
      await write(from, 'sessions', { ...session, note: `${session.note}+` })
      await syncAll(from, to)
      await expectSame(a, b)
      expect(await note(to, 's1')).toBe(`${session.note}+`)

      const before = (await from.sessions.get('s1'))!
      await remove(from, 'sessions', 's1')
      await syncAll(from, to)
      expect(await to.sessions.get('s1')).toBeUndefined()

      // Undo puts the record back as it was, with its old date.
      await from.sessions.put(before)
      await recordChange(from, 'sessions', 's1')
      await syncAll(from, to)
      expect(await to.sessions.get('s1')).toEqual(before)
    }
    expect(store.replaced()).toEqual([])
  })

  it.each([['a'], ['b']])('keep the latest change and the other version, when %s syncs first', async (first) => {
    const { a, b } = await pair()
    const session = (await a.sessions.get('s1'))!
    await write(a, 'sessions', { ...session, note: 'older' })
    await write(b, 'sessions', { ...session, note: 'newer' })
    await syncAll(...(first === 'a' ? [a, b, a] : [b, a, b]))
    await expectSame(a, b)
    expect(await note(a, 's1')).toBe('newer')

    const [replaced] = store.replaced()
    expect((replaced.record as Session).note).toBe('older')
    const undo = await bringBack(a, replaced)
    await syncAll(a, b)
    await expectSame(a, b)
    expect(await note(b, 's1')).toBe('older')
    // What it replaced is kept in turn.
    expect((store.replaced()[0].record as Session).note).toBe('newer')
    await undo()
    await syncAll(a, b)
    expect(await note(b, 's1')).toBe('newer')
  })

  it('settle a deletion against a change by time, without losing the change', async () => {
    const { a, b } = await pair()
    await write(a, 'sessions', { ...(await a.sessions.get('s1'))!, note: 'changed' })
    await remove(b, 'sessions', 's1')
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await a.sessions.get('s1')).toBeUndefined()
    expect((store.replaced()[0].record as Session).note).toBe('changed')

    await write(a, 'sessions', squats('s2'))
    await syncAll(a, b)
    await remove(b, 'sessions', 's2')
    await write(a, 'sessions', { ...(await a.sessions.get('s2'))!, note: 'later' })
    await syncAll(b, a, b)
    await expectSame(a, b)
    expect(await note(b, 's2')).toBe('later')
  })

  it.each([['the deletion'], ['the session']])('never delete what a session uses, when %s arrives first', async (first) => {
    const { a, b } = await pair()
    await remove(a, 'exercises', 'exercise-plank')
    await remove(a, 'sessionTypes', 'type-abs')
    await write(b, 'sessions', makeSession(day, [makeEntry('exercise-plank', [makeSet({ seconds: 60 })])], { typeId: 'type-abs' }))
    await syncAll(...(first === 'the deletion' ? [a, b, a] : [b, a, b]))
    await expectSame(a, b)
    expect((await a.exercises.get('exercise-plank'))?.name).toBe('Plank')
    expect((await a.sessionTypes.get('type-abs'))?.name).toBe('Abs')
  })

  it('keep both sessions when each started one without a connection', async () => {
    const { a, b } = await pair()
    await write(a, 'sessions', squats('active-a', 5, { endedAt: null }))
    await write(b, 'sessions', squats('active-b', 5, { endedAt: null }))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect((await a.sessions.toArray()).filter((session) => session.endedAt === null)).toHaveLength(2)
  })

  it('end up with one exercise when each created it under the same name', async () => {
    const { a, b } = await pair()
    const onB = makeExercise({ id: 'flag-b', name: 'dragon-flag', note: 'bench 3' })
    const flags = (id: string, exerciseId: string) => makeSession(day, [makeEntry(exerciseId, [makeSet({ reps: 4 })])], { id })
    await write(a, 'exercises', makeExercise({ id: 'flag-a', name: 'Dragon flag' }))
    await write(a, 'sessions', flags('with-a', 'flag-a'))
    await write(b, 'exercises', onB)
    await write(b, 'sessions', flags('with-b', 'flag-b'))
    await syncAll(a, b, a)
    await expectSame(a, b)
    const found = (await b.exercises.toArray()).filter((exercise) => /dragon/i.test(exercise.name))
    expect(found).toMatchObject([{ id: 'flag-a', note: 'bench 3' }])
    expect((await a.sessions.get('with-b'))?.entries[0].exerciseId).toBe('flag-a')

    // A late change to the copy that no longer exists reaches the one that does.
    await write(b, 'exercises', { ...onB, note: 'bench 4' })
    await syncAll(b, a)
    await expectSame(a, b)
    expect((await a.exercises.get('flag-a'))?.note).toBe('bench 4')
  })
})

describe('plans', () => {
  const items = (exerciseId: string) => [{ id: 'i', exerciseId, supersetId: null }]

  it('are shared, moved and deleted like the rest, with the session that carries them out', async () => {
    const { a, b } = await pair()
    await write(a, 'plans', makePlan('2026-12-20', { id: 'p', items: items('exercise-squat') }))
    await syncAll(a, b)
    await write(b, 'plans', { ...(await b.plans.get('p'))!, day: '2026-12-21', sessionId: 's2' })
    await write(b, 'sessions', squats('s2'))
    await syncAll(b, a)
    await expectSame(a, b)
    expect(await a.plans.get('p')).toMatchObject({ day: '2026-12-21', sessionId: 's2' })
    await remove(a, 'plans', 'p')
    await syncAll(a, b)
    expect(await b.plans.count()).toBe(0)
  })

  it('follow an exercise and a type that were merged into others', async () => {
    const { a, b } = await pair()
    const type = { name: 'Run', color: 'red', order: 9, archived: false, createdAt: day, updatedAt: day }
    await write(a, 'exercises', makeExercise({ id: 'flag-a', name: 'Dragon flag' }))
    await write(a, 'sessionTypes', { ...type, id: 'run-a' })
    await write(b, 'exercises', makeExercise({ id: 'flag-b', name: 'Dragon flag' }))
    await write(b, 'sessionTypes', { ...type, id: 'run-b' })
    await write(b, 'plans', makePlan('2026-12-20', { id: 'p', typeId: 'run-b', items: items('flag-b') }))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await b.plans.get('p')).toMatchObject({ typeId: 'run-a', items: items('flag-a') })
  })

  it.each([['the deletion'], ['the plan']])('never lose an exercise or a type they use, when %s arrives first', async (first) => {
    const { a, b } = await pair()
    await remove(a, 'exercises', 'exercise-plank')
    await remove(a, 'sessionTypes', 'type-abs')
    await write(b, 'plans', makePlan('2026-12-20', { typeId: 'type-abs', items: items('exercise-plank') }))
    await syncAll(...(first === 'the deletion' ? [a, b, a] : [b, a, b]))
    await expectSame(a, b)
    expect(await a.exercises.get('exercise-plank')).toBeDefined()
    expect(await a.sessionTypes.get('type-abs')).toBeDefined()
  })
})

describe('routines and settings', () => {
  const items = (...exerciseIds: string[]) => exerciseIds.map((exerciseId) => ({ id: `item-${exerciseId}`, exerciseId, supersetId: null }))
  const settings = (rest: number) => ({ id: 'settings', rest, createdAt: day, updatedAt: day })

  it('are shared, changed and deleted like the rest', async () => {
    const { a, b } = await pair()
    await write(a, 'routines', makeRoutine(items('exercise-squat'), { id: 'r', name: 'Legs A' }))
    await write(a, 'settings', settings(75))
    await syncAll(a, b)
    await expectSame(a, b)
    expect((await b.routines.get('r'))?.name).toBe('Legs A')
    // Each device had made its own setting: the latest counts.
    await write(a, 'settings', settings(60))
    await write(b, 'settings', settings(120))
    await syncAll(b, a, b)
    await expectSame(a, b)
    expect((await a.settings.toArray()).map(({ rest }) => rest)).toEqual([120])
    await remove(b, 'routines', 'r')
    await syncAll(b, a)
    expect(await a.routines.count()).toBe(0)
  })

  it('two routines with the same name both stay', async () => {
    const { a, b } = await pair()
    await write(a, 'routines', makeRoutine(items('exercise-squat'), { name: 'Legs' }))
    await write(b, 'routines', makeRoutine(items('exercise-dips'), { name: 'Legs' }))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await a.routines.count()).toBe(2)
  })

  it('follow an exercise that was merged into another', async () => {
    const { a, b } = await pair()
    await write(a, 'exercises', makeExercise({ id: 'flag-a', name: 'Dragon flag' }))
    await write(b, 'exercises', makeExercise({ id: 'flag-b', name: 'Dragon flag' }))
    await write(b, 'routines', makeRoutine(items('flag-b'), { id: 'r' }))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect((await b.routines.get('r'))?.items.map((item) => item.exerciseId)).toEqual(['flag-a'])
  })

  it.each([['the deletion'], ['the routine']])('never lose an exercise or a type they use, when %s arrives first', async (first) => {
    const { a, b } = await pair()
    await remove(a, 'exercises', 'exercise-plank')
    await remove(a, 'sessionTypes', 'type-abs')
    await write(b, 'routines', makeRoutine(items('exercise-plank'), { typeId: 'type-abs' }))
    await syncAll(...(first === 'the deletion' ? [a, b, a] : [b, a, b]))
    await expectSame(a, b)
    expect((await a.exercises.get('exercise-plank'))?.name).toBe('Plank')
    expect((await a.sessionTypes.get('type-abs'))?.name).toBe('Abs')
  })

  it('reach a device that connects for the first time, with the exercises they use', async () => {
    const a = device('a')
    const b = device('b')
    await a.routines.add(makeRoutine(items('exercise-plank'), { id: 'r' }))
    await b.exercises.delete('exercise-plank')
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await b.routines.count()).toBe(1)
    expect(await b.exercises.get('exercise-plank')).toBeDefined()
  })
})

describe('body weights', () => {
  const weighing = (id: string, weight: number) => ({ id, at: day, weight, unit: 'kg' as const, createdAt: day, updatedAt: day })

  it('are shared, changed, deleted, and settled by the latest change', async () => {
    const { a, b } = await pair()
    await write(a, 'bodyWeights', weighing('w1', 76))
    await write(b, 'bodyWeights', weighing('w2', 75))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await a.bodyWeights.count()).toBe(2)
    await write(a, 'bodyWeights', weighing('w1', 76.5))
    await write(b, 'bodyWeights', weighing('w1', 77))
    await syncAll(b, a, b)
    await expectSame(a, b)
    expect((await a.bodyWeights.get('w1'))?.weight).toBe(77)
    expect(store.replaced()[0].record).toMatchObject({ weight: 76.5 })
    await remove(a, 'bodyWeights', 'w2')
    await syncAll(a, b)
    expect(await b.bodyWeights.count()).toBe(1)
  })
})

describe('the first connection', () => {
  it('combines two devices that already have different data', async () => {
    const a = device('a')
    const b = device('b')
    // From before sync existed: nothing was noted for sending.
    await a.sessions.bulkAdd([squats('only-a'), squats('both', 5, { updatedAt: '2026-06-02T00:00:00.000Z', note: 'corrected' })])
    await b.sessions.bulkAdd([
      makeSession(day, [makeEntry('row-b', [makeSet({ reps: 8 })])], { id: 'only-b' }),
      squats('both', 5, { updatedAt: '2026-06-01T00:00:00.000Z' }),
    ])
    await a.exercises.add(makeExercise({ id: 'row-a', name: 'Seated row' }))
    await b.exercises.add(makeExercise({ id: 'row-b', name: 'Seated Row', updatedAt: '2025-01-01T00:00:00.000Z' }))
    const exercises = await a.exercises.count()
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect((await content(b)).sessions.map((session) => session.id)).toEqual(['both', 'only-a', 'only-b'])
    expect(await note(b, 'both')).toBe('corrected')
    expect((await a.sessions.get('only-b'))?.entries[0].exerciseId).toBe('row-a')
    expect(await a.exercises.count()).toBe(exercises)
  })

  it.each([['full'], ['empty']])('fills an empty device, when the %s one connects first', async (first) => {
    const full = device('full')
    await full.exercises.delete('exercise-treadmill') // before sync existed
    await full.exercises.update('exercise-squat', { note: 'Test settings', updatedAt: '2026-12-11T10:00:00.000Z' })
    await full.sessions.add(squats('s1'))
    const empty = device('empty')
    await syncAll(...(first === 'full' ? [full, empty] : [empty, full, empty]))
    await expectSame(full, empty)
    expect(await empty.sessions.count()).toBe(1)
    expect(await empty.exercises.get('exercise-treadmill')).toBeUndefined()
    expect((await empty.exercises.get('exercise-squat'))?.note).toBe('Test settings')
    expect(store.replaced()).toEqual([])
  })

  it('works in small pieces, and again after the server lost its data', async () => {
    const other = new DatabaseSync(':memory:')
    createSchema(other)
    const small = new SyncStore(other, 7)
    const a = device('a')
    const b = device('b')
    for (let i = 0; i < 20; i++) await a.sessions.add(squats(`s${i}`, i))
    for (const db of [a, b]) await syncOnce(db, remoteOf(() => small), 9)
    await expectSame(a, b)
    expect(await b.sessions.count()).toBe(20)

    // Another, empty server takes its place, while one device has something new.
    await write(b, 'sessions', squats('new'))
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await a.sessions.count()).toBe(21)
    expect(store.replaced()).toEqual([])
    other.close()
  })

  it('keeps a correction when the other device adds the same file', async () => {
    const a = device('a')
    const b = device('b')
    await a.sessions.add(squats('old', 5, { note: 'corrected', updatedAt: '2026-12-11T10:00:00.000Z' }))
    await b.sessions.add(squats('old', 5, { updatedAt: SEEDED_AT }))
    await recordChange(b, 'sessions', 'old', 'add')
    await syncAll(a, b, a)
    await expectSame(a, b)
    expect(await note(b, 'old')).toBe('corrected')
  })
})

it('restoring a backup reaches the other device, keeps what it replaced, and can be undone', async () => {
  const { a, b } = await pair()
  const old = parseBackup(backupToText(await createBackup(a)))
  await write(b, 'sessions', squats('s2'))
  await write(b, 'sessions', { ...(await b.sessions.get('s1'))!, note: 'later' })
  await syncAll(b, a)
  const before = await createBackup(a)

  await restoreBackup(a, old)
  await syncAll(a, b)
  await expectSame(a, b)
  expect((await content(b)).sessions).toEqual(sortById(old.data.sessions))
  expect(store.replaced().map(({ record }) => record.id).sort()).toEqual(['s1', 's2'])

  await restoreBackup(a, before)
  await syncAll(a, b)
  await expectSame(a, b)
  expect((await content(b)).sessions).toEqual(sortById(before.data.sessions))
})

describe('an interrupted sync', () => {
  it('loses and duplicates nothing when the answer never arrives', async () => {
    const { a, b } = await pair()
    const cut: Remote = {
      ...remote,
      exchange: async (request) => {
        store.sync(copy(request))
        throw new Error('connection lost')
      },
    }
    await write(a, 'sessions', squats('s2', 3))
    await expect(syncOnce(a, cut)).rejects.toThrow('connection lost')
    expect(await a.outbox.count()).toBe(1)
    // Changed again before the next try: its own earlier version is not a conflict.
    await write(a, 'sessions', { ...(await a.sessions.get('s2'))!, note: 'again' })
    await syncAll(a, b)
    await expectSame(a, b)
    expect(await note(b, 's2')).toBe('again')
    expect(store.replaced()).toEqual([])
  })

  it('changes nothing on the server when it fails halfway', async () => {
    await pair()
    const read = () => store.sync({ api: 1, device: 'x', server: null, since: 0, changes: [] })
    const before = read()
    const good = { kind: 'sessions' as const, id: 'ok', base: 0, changedAt: SEEDED_AT, mode: 'edit' as const, record: squats('ok') }
    const bad = { ...good, id: 'bad', record: { ...squats('bad'), entries: null } as unknown as Session }
    expect(() => store.sync({ api: 1, device: 'x', server: null, since: 0, changes: [good, bad] })).toThrow()
    expect(read()).toEqual(before)
  })

  it('keeps a change made while another was being sent', async () => {
    const { a, b } = await pair()
    const session = (await a.sessions.get('s1'))!
    await write(a, 'sessions', { ...session, note: 'first' })
    let interrupt = true
    const slow: Remote = {
      ...remote,
      exchange: async (request: SyncRequest): Promise<SyncAnswer> => {
        const answer = copy(store.sync(copy(request)))
        if (interrupt) await write(a, 'sessions', { ...session, note: 'second' })
        interrupt = false
        return answer
      },
    }
    await syncOnce(a, slow)
    await syncAll(b)
    await expectSame(a, b)
    expect(await note(b, 's1')).toBe('second')
    expect(store.replaced()).toEqual([])
  })

  it('never overwrites a change made here while another version was arriving', async () => {
    const { a, b } = await pair()
    const session = (await a.sessions.get('s1'))!
    await write(b, 'sessions', { ...session, note: 'from b' })
    await syncAll(b)
    let interrupt = true
    const slow: Remote = {
      ...remote,
      exchange: async (request) => {
        const answer = copy(store.sync(copy(request)))
        if (interrupt) await write(a, 'sessions', { ...session, note: 'from a' })
        interrupt = false
        return answer
      },
    }
    await syncOnce(a, slow)
    await syncAll(b)
    await expectSame(a, b)
    expect(await note(b, 's1')).toBe('from a')
    expect((store.replaced()[0].record as Session).note).toBe('from b')
  })
})
