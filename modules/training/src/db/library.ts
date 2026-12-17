import { newId } from '../domain/id'
import { recordChange } from '../sync/outbox'
import { db } from './db'
import { SETTINGS_ID, withDefaults } from './settings'
import type { Bar, BodyWeight, Exercise, Plan, Routine, SessionType, Settings } from './types'
import { addBar } from './upgrades'

type New<T> = Omit<T, 'id' | 'createdAt' | 'updatedAt'>
const now = () => new Date().toISOString()

const stamp = <T extends object>(record: T) => {
  const at = now()
  return { ...record, id: newId(), createdAt: at, updatedAt: at }
}

export const createExercise = (fields: New<Exercise>): Promise<string> =>
  db.transaction('rw', db.exercises, db.outbox, async () => {
    const id = await db.exercises.add(stamp(fields))
    await recordChange(db, 'exercises', id)
    return id
  })

export const updateExercise = (id: string, fields: Partial<New<Exercise>>): Promise<void> =>
  db.transaction('rw', db.exercises, db.outbox, async () => {
    await db.exercises.update(id, { ...fields, updatedAt: now() })
    await recordChange(db, 'exercises', id)
  })

/** Adds a bar to the past sets that have none. The returned function takes it out again. */
export async function addBarToPastSets(exerciseId: string, bar: Bar): Promise<() => Promise<void>> {
  const changedSets = new Set<string>()
  await db.transaction('rw', db.sessions, db.outbox, async () => {
    for (const session of await db.sessions.toArray()) {
      const changed = addBar(session, exerciseId, bar)
      if (changed === session) continue
      changed.entries.forEach((entry, e) =>
        entry.sets.forEach((set, s) => set !== session.entries[e].sets[s] && changedSets.add(set.id)),
      )
      await db.sessions.put({ ...changed, updatedAt: now() })
      await recordChange(db, 'sessions', session.id)
    }
  })
  return () =>
    db.transaction('rw', db.sessions, db.outbox, async () => {
      for (const session of await db.sessions.toArray()) {
        const sets = session.entries.flatMap((entry) => entry.sets).filter((set) => changedSets.has(set.id))
        if (!sets.length) continue
        for (const set of sets) delete set.bar
        await db.sessions.put({ ...session, updatedAt: now() })
        await recordChange(db, 'sessions', session.id)
      }
    })
}

const has = (id: string) => (list: Pick<Routine, 'items'>) => list.items.some((item) => item.exerciseId === id)

/** Deletes an exercise that was never logged. One with history, in a routine or in a plan can only be archived. */
export function deleteExercise(id: string): Promise<() => Promise<void>> {
  return db.transaction('rw', db.exercises, db.sessions, db.routines, db.plans, db.outbox, async () => {
    const exercise = await db.exercises.get(id)
    const used = await db.sessions.filter((session) => session.entries.some((e) => e.exerciseId === id)).first()
    if (used) throw new Error('This exercise has history')
    if (await db.routines.filter(has(id)).first()) throw new Error('This exercise is in a routine')
    if (await db.plans.filter(has(id)).first()) throw new Error('This exercise is in a plan')
    await db.exercises.delete(id)
    await recordChange(db, 'exercises', id)
    return () =>
      db.transaction('rw', db.exercises, db.outbox, async () => {
        if (!exercise) return
        await db.exercises.put(exercise)
        await recordChange(db, 'exercises', id)
      })
  })
}

export const createSessionType = (fields: New<SessionType>): Promise<string> =>
  db.transaction('rw', db.sessionTypes, db.outbox, async () => {
    const id = await db.sessionTypes.add(stamp(fields))
    await recordChange(db, 'sessionTypes', id)
    return id
  })

export const updateSessionType = (id: string, fields: Partial<New<SessionType>>): Promise<void> =>
  db.transaction('rw', db.sessionTypes, db.outbox, async () => {
    await db.sessionTypes.update(id, { ...fields, updatedAt: now() })
    await recordChange(db, 'sessionTypes', id)
  })

export const orderSessionTypes = (ids: string[]): Promise<void> =>
  db.transaction('rw', db.sessionTypes, db.outbox, async () => {
    const updatedAt = now()
    for (const [order, id] of ids.entries()) await db.sessionTypes.update(id, { order, updatedAt })
    await recordChange(db, 'sessionTypes', ids)
  })

export function deleteSessionType(id: string): Promise<() => Promise<void>> {
  return db.transaction('rw', db.sessionTypes, db.sessions, db.routines, db.plans, db.outbox, async () => {
    const type = await db.sessionTypes.get(id)
    if (await db.sessions.filter((session) => session.typeId === id).first()) throw new Error('This type has sessions')
    if (await db.routines.filter((routine) => routine.typeId === id).first()) throw new Error('This type has routines')
    if (await db.plans.filter((plan) => plan.typeId === id).first()) throw new Error('This type has plans')
    await db.sessionTypes.delete(id)
    await recordChange(db, 'sessionTypes', id)
    return () =>
      db.transaction('rw', db.sessionTypes, db.outbox, async () => {
        if (!type) return
        await db.sessionTypes.put(type)
        await recordChange(db, 'sessionTypes', id)
      })
  })
}

/** A new one goes last. */
export const createRoutine = (fields: Omit<New<Routine>, 'order'>): Promise<string> =>
  db.transaction('rw', db.routines, db.outbox, async () => {
    const order = Math.max(-1, ...(await db.routines.toArray()).map((routine) => routine.order)) + 1
    const id = await db.routines.add(stamp({ ...fields, order }))
    await recordChange(db, 'routines', id)
    return id
  })

export const updateRoutine = (id: string, fields: Partial<New<Routine>>): Promise<void> =>
  db.transaction('rw', db.routines, db.outbox, async () => {
    await db.routines.update(id, { ...fields, updatedAt: now() })
    await recordChange(db, 'routines', id)
  })

export const orderRoutines = (ids: string[]): Promise<void> =>
  db.transaction('rw', db.routines, db.outbox, async () => {
    const updatedAt = now()
    for (const [order, id] of ids.entries()) await db.routines.update(id, { order, updatedAt })
    await recordChange(db, 'routines', ids)
  })

export function deleteRoutine(id: string): Promise<() => Promise<void>> {
  return db.transaction('rw', db.routines, db.outbox, async () => {
    const routine = await db.routines.get(id)
    await db.routines.delete(id)
    await recordChange(db, 'routines', id)
    return () =>
      db.transaction('rw', db.routines, db.outbox, async () => {
        if (!routine) return
        await db.routines.put(routine)
        await recordChange(db, 'routines', id)
      })
  })
}

export const createPlan = (fields: Omit<New<Plan>, 'sessionId'>): Promise<string> =>
  db.transaction('rw', db.plans, db.outbox, async () => {
    const id = await db.plans.add(stamp({ ...fields, sessionId: null }))
    await recordChange(db, 'plans', id)
    return id
  })

export const updatePlan = (id: string, fields: Partial<New<Plan>>): Promise<void> =>
  db.transaction('rw', db.plans, db.outbox, async () => {
    await db.plans.update(id, { ...fields, updatedAt: now() })
    await recordChange(db, 'plans', id)
  })

export function deletePlan(id: string): Promise<() => Promise<void>> {
  return db.transaction('rw', db.plans, db.outbox, async () => {
    const plan = await db.plans.get(id)
    await db.plans.delete(id)
    await recordChange(db, 'plans', id)
    return () =>
      db.transaction('rw', db.plans, db.outbox, async () => {
        if (!plan) return
        await db.plans.put(plan)
        await recordChange(db, 'plans', id)
      })
  })
}

export const addBodyWeight = (fields: New<BodyWeight>): Promise<string> =>
  db.transaction('rw', db.bodyWeights, db.outbox, async () => {
    const id = await db.bodyWeights.add(stamp(fields))
    await recordChange(db, 'bodyWeights', id)
    return id
  })

export const updateBodyWeight = (id: string, fields: Partial<New<BodyWeight>>): Promise<void> =>
  db.transaction('rw', db.bodyWeights, db.outbox, async () => {
    await db.bodyWeights.update(id, { ...fields, updatedAt: now() })
    await recordChange(db, 'bodyWeights', id)
  })

export function deleteBodyWeight(id: string): Promise<() => Promise<void>> {
  return db.transaction('rw', db.bodyWeights, db.outbox, async () => {
    const weighing = await db.bodyWeights.get(id)
    await db.bodyWeights.delete(id)
    await recordChange(db, 'bodyWeights', id)
    return () =>
      db.transaction('rw', db.bodyWeights, db.outbox, async () => {
        if (!weighing) return
        await db.bodyWeights.put(weighing)
        await recordChange(db, 'bodyWeights', id)
      })
  })
}

export const updateSettings = (fields: Partial<New<Settings>>): Promise<void> =>
  db.transaction('rw', db.settings, db.outbox, async () => {
    const at = now()
    const before = await db.settings.get(SETTINGS_ID)
    await db.settings.put({ createdAt: at, ...withDefaults(before), ...fields, id: SETTINGS_ID, updatedAt: at })
    await recordChange(db, 'settings', SETTINGS_ID)
  })
