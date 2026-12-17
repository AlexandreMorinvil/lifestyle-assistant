import { recordChange } from '../sync/outbox'
import { KINDS } from '../sync/protocol'
import { recordTables, type TrackerDb } from './db'
import { APP, FORMAT, type Backup } from './format'
export * from './format'

export function createBackup(db: TrackerDb): Promise<Backup> {
  return db.transaction('r', recordTables(db), async () => ({
    app: APP,
    format: FORMAT,
    exportedAt: new Date().toISOString(),
    data: {
      sessionTypes: await db.sessionTypes.toArray(),
      exercises: await db.exercises.toArray(),
      sessions: await db.sessions.toArray(),
      routines: await db.routines.toArray(),
      settings: await db.settings.toArray(),
      bodyWeights: await db.bodyWeights.toArray(),
      plans: await db.plans.toArray(),
    },
  }))
}

export const backupToText = (backup: Backup) => JSON.stringify(backup, null, 1)

/**
 * Replaces everything in one transaction: it either fully succeeds or changes nothing.
 * It counts as a change made now, so the other devices follow, whatever the dates in the file.
 */
export function restoreBackup(db: TrackerDb, { data }: Backup): Promise<void> {
  return db.transaction('rw', [...recordTables(db), db.outbox], async () => {
    const now = new Date().toISOString()
    for (const kind of KINDS) {
      const records = data[kind]
      if (!records) continue
      const table = db.table(kind)
      const before = (await table.toCollection().primaryKeys()) as string[]
      await table.clear()
      await table.bulkAdd(records)
      const ids = new Set([...before, ...records.map((record) => record.id)])
      await recordChange(db, kind, [...ids], 'replace', now)
    }
  })
}
