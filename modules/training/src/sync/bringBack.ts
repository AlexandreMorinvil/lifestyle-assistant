import type { TrackerDb } from '../db/db'
import { recordChange } from './outbox'
import { sameContent, type Replaced } from './protocol'

/**
 * Puts a replaced version back as a new change. The version it replaces is kept in turn, so
 * this is never final. The returned function undoes it.
 */
export function bringBack(db: TrackerDb, { kind, record }: Pick<Replaced, 'kind' | 'record'>): Promise<() => Promise<void>> {
  const table = db.table(kind)
  return db.transaction('rw', table, db.outbox, async () => {
    const before = await table.get(record.id)
    await table.put(record)
    await recordChange(db, kind, record.id, 'replace')
    return () =>
      db.transaction('rw', table, db.outbox, async () => {
        if (before) await table.put(before)
        else await table.delete(record.id)
        await recordChange(db, kind, record.id)
      })
  })
}

/** What is already in the app, or listed a second time, is of no use. */
export function usefulVersions(list: Replaced[], current: (replaced: Replaced) => Replaced['record'] | undefined): Replaced[] {
  const shown: Replaced[] = []
  for (const replaced of list) {
    const now = current(replaced)
    if (now && sameContent(now, replaced.record)) continue
    if (shown.some(({ kind, record }) => kind === replaced.kind && sameContent(record, replaced.record) && record.id === replaced.record.id)) continue
    shown.push(replaced)
  }
  return shown
}
