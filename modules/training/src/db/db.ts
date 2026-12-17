import Dexie, { type EntityTable } from 'dexie'
import { keyOf, type Pending } from '../sync/outbox'
import { KINDS } from '../sync/protocol'
import type { KnownVersion, SyncState } from '../sync/state'
import { seedExercises, seedSessionTypes } from './seed'
import type { BodyWeight, Exercise, Plan, Routine, Session, SessionType, Settings } from './types'
import { addConfirmedBars, addSquatBar } from './upgrades'

/**
 * Never edit a published version below: add the next number with an upgrade function,
 * so existing data is migrated and never reset.
 */
export class TrackerDb extends Dexie {
  sessionTypes!: EntityTable<SessionType, 'id'>
  exercises!: EntityTable<Exercise, 'id'>
  sessions!: EntityTable<Session, 'id'>
  routines!: EntityTable<Routine, 'id'>
  settings!: EntityTable<Settings, 'id'>
  bodyWeights!: EntityTable<BodyWeight, 'id'>
  plans!: EntityTable<Plan, 'id'>
  // About sync, on this device only. Never part of a record or a backup.
  outbox!: EntityTable<Pending, 'key'>
  synced!: EntityTable<KnownVersion, 'key'>
  syncState!: EntityTable<SyncState, 'key'>

  constructor(name = 'lifestyle-training') {
    super(name)
    this.version(1).stores({
      sessionTypes: 'id',
      exercises: 'id',
      sessions: 'id, startedAt',
    })
    this.version(2).upgrade(async (tx) => {
      const exercises = tx.table<Exercise>('exercises')
      const sessions = tx.table<Session>('sessions')
      const data = addSquatBar({ exercises: await exercises.toArray(), sessions: await sessions.toArray() })
      await exercises.bulkPut(data.exercises)
      await sessions.bulkPut(data.sessions)
    })
    // Only adds tables: the training data is not touched.
    this.version(3).stores({ outbox: 'key', synced: 'key', syncState: 'key' })
    this.version(4).upgrade(async (tx) => {
      const exercises = await tx.table<Exercise>('exercises').toArray()
      const sessions = await tx.table<Session>('sessions').toArray()
      const data = addConfirmedBars({ exercises, sessions })
      const outbox = tx.table<Pending>('outbox')
      const save = async (kind: 'exercises' | 'sessions', before: (Exercise | Session)[], after: (Exercise | Session)[]) => {
        const changed = after.filter((record, index) => record !== before[index])
        await tx.table(kind).bulkPut(changed)
        for (const { id, updatedAt } of changed) {
          const key = keyOf(kind, id)
          if (await outbox.get(key)) continue // already waiting, and sent with the bar
          // Just after the last real change, so that it never wins over one made on another device.
          const changedAt = new Date(Date.parse(updatedAt) + 1).toISOString()
          await outbox.put({ key, kind, id, changedAt, mode: 'edit', rev: 1 })
        }
      }
      await save('exercises', exercises, data.exercises)
      await save('sessions', sessions, data.sessions)
    })
    // Only adds tables: the training data is not touched.
    this.version(5).stores({ routines: 'id', settings: 'id' })
    // Only adds a table again.
    this.version(6).stores({ bodyWeights: 'id' })
    // And again.
    this.version(7).stores({ plans: 'id' })
    // Runs once, when the database is created.
    this.on('populate', (tx) => {
      tx.table('sessionTypes').bulkAdd(seedSessionTypes())
      tx.table('exercises').bulkAdd(seedExercises())
    })
  }
}

/** Every table that is synced and saved in a backup. */
export const recordTables = (db: TrackerDb) => KINDS.map((kind) => db.table(kind))

export const db = new TrackerDb()
