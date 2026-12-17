import type { TrackerDb } from '../db/db'
import type { Kind, Mode } from './protocol'

/** A record that changed on this device since it was last sent. A missing record means it was deleted. */
export interface Pending {
  key: string
  kind: Kind
  id: string
  /** When it was changed here. Apart from `updatedAt`, which undoing a deletion or restoring a backup keeps. */
  changedAt: string
  mode: Mode
  /** Counts the changes, to notice one made while the previous was being sent. */
  rev: number
}

export const keyOf = (kind: Kind, id: string) => `${kind}/${id}`

/**
 * Every write must call this, inside its own transaction, so a change and the note to send it
 * are saved together or not at all. The transaction has to include `db.outbox`.
 */
export async function recordChange(
  db: TrackerDb,
  kind: Kind,
  ids: string | string[],
  mode: Mode = 'edit',
  changedAt = new Date().toISOString(),
): Promise<void> {
  for (const id of [ids].flat()) {
    const key = keyOf(kind, id)
    const before = await db.outbox.get(key)
    await db.outbox.put({
      key,
      kind,
      id,
      changedAt,
      // What a restore replaces must be kept, even if the record is edited before it is sent.
      mode: before?.mode === 'replace' && mode === 'edit' ? 'replace' : mode,
      rev: (before?.rev ?? 0) + 1,
    })
  }
}
