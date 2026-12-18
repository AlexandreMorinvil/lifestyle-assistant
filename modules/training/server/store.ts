import type { DatabaseSync } from 'node:sqlite'
import { isUntouchedSeed } from '../src/db/seed'
import type { Exercise, Plan, Routine, Session, SessionType } from '../src/db/types'
import { newId } from '../src/domain/id'
import { findNameConflict, normalize } from '../src/domain/search'
import {
  identical,
  sameContent,
  type AnyRecord,
  type Change,
  type Kind,
  type Replaced,
  type Result,
  type Row,
  type SyncAnswer,
  type SyncRequest,
} from '../src/sync/protocol'

/** How many records go in one answer. */
const PAGE = 500
const REPLACED_SHOWN = 200

/** What is stored for one record. A deleted one keeps its last content, in case it must come back. */
interface Stored {
  record: AnyRecord | null // null only when it was deleted before the server ever saw it
  deleted: boolean
  version: number
  changedAt: string
  device: string // who wrote it, or '' for the server itself
}

const later = (a: string, b: string) => Date.parse(a) > Date.parse(b)

/**
 * The shared copy of the training data, in one SQLite file.
 *
 * Every change gets the next number of a single sequence. A device asks for what came after
 * the last number it saw, so no clock decides what is sent. Clocks only settle conflicts.
 */
export class SyncStore {
  readonly id: string

  constructor(private readonly db: DatabaseSync, private readonly page = PAGE) {
    this.id = (this.db.prepare(`SELECT value FROM training_meta WHERE name = 'id'`).get() as { value: string }).value
  }


  /** One exchange is one transaction: stopped in the middle, it never happened. */
  sync({ device, server, since, changes }: SyncRequest): SyncAnswer {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const answer = this.exchange(device, server, since, changes)
      this.db.exec('COMMIT')
      return answer
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Only session dates and an active flag are needed outside the tracker. */
  summary() {
    const rows = this.db.prepare(`
      SELECT json_extract(record, '$.startedAt') AS startedAt, json_extract(record, '$.endedAt') AS endedAt
      FROM training_records WHERE kind = 'sessions' AND deleted = 0
    `).all()
    return {
      completed: rows.filter(row => row.endedAt !== null).map(row => row.startedAt),
      active: rows.some(row => row.endedAt === null),
    }
  }

  /** The versions that lost, newest first. */
  replaced(): Replaced[] {
    const rows = this.db.prepare('SELECT * FROM training_replaced ORDER BY number DESC LIMIT ?').all(REPLACED_SHOWN)
    return (rows as unknown as (Omit<Replaced, 'record'> & { record: string })[]).map((row) => ({
      ...row,
      record: JSON.parse(row.record) as AnyRecord,
    }))
  }

  private exchange(device: string, server: string | null, since: number, changes: Change[]): SyncAnswer {
    const unknown = (server !== null && server !== this.id) || since > this.lastVersion()
    if (unknown) return { server: this.id, reset: true, results: [], rows: [], next: 0, more: false }

    const results = changes.map((change) => this.apply(change, device))
    const found = this.db
      .prepare('SELECT * FROM training_records WHERE version > ? ORDER BY version LIMIT ?')
      .all(since, this.page + 1) as unknown as RecordRow[]
    const rows = found.slice(0, this.page).map(
      (row): Row => ({
        kind: row.kind,
        id: row.id,
        version: row.version,
        record: row.deleted || !row.record ? null : JSON.parse(row.record),
      }),
    )
    return { server: this.id, results, rows, next: rows.at(-1)?.version ?? since, more: found.length > this.page }
  }

  private apply(change: Change, device: string): Result {
    return change.record ? this.save(change, change.record, device) : this.delete(change, device)
  }

  private save(change: Change, received: AnyRecord, device: string): Result {
    const { kind, mode, changedAt } = change
    const id = this.mergedId(kind, change.id) ?? this.mergeByName(kind, received) ?? change.id
    const stored = this.read(kind, id)
    let record = this.withCurrentIds(kind, received)
    if (id !== change.id) record = { ...record, id, createdAt: stored?.record?.createdAt ?? record.createdAt }

    const answer = (accepted: boolean, version: number, current: AnyRecord | null): Result => ({
      kind,
      id: change.id,
      version,
      accepted,
      ...(!identical(current, received) && { record: current }),
      ...(id !== change.id && { mergedInto: id }),
    })

    if (stored && !stored.deleted && identical(stored.record, record)) return answer(true, stored.version, record)

    if (stored && isConflict(change, stored, device, id)) {
      const wins = mode === 'add' ? stored.deleted : later(changedAt, stored.changedAt)
      if (!wins) {
        const current = stored.deleted ? null : stored.record
        if (mode !== 'add') this.keepReplaced(kind, record, changedAt, current)
        return answer(false, stored.version, current)
      }
      if (!stored.deleted) this.keepReplaced(kind, stored.record, stored.changedAt, record)
    } else if (stored && !stored.deleted && mode === 'replace') {
      this.keepReplaced(kind, stored.record, stored.changedAt, record)
    }

    this.bringBackWhatItUses(kind, record)
    // A merge is the server's own work: a device that has not seen it yet must compare.
    const version = this.write(kind, id, { record, deleted: false, changedAt, device: id === change.id ? device : '' })
    return answer(true, version, record)
  }

  private delete(change: Change, device: string): Result {
    const { kind, id, changedAt, mode } = change
    const stored = this.read(kind, id)
    if (!stored || stored.deleted) return { kind, id, version: stored?.version ?? 0, accepted: true }

    const conflict = isConflict(change, stored, device, id)
    const refused = (conflict && !later(changedAt, stored.changedAt)) || this.isUsed(kind, id)
    if (refused) return { kind, id, version: stored.version, accepted: false, record: stored.record }

    if (conflict || mode === 'replace') this.keepReplaced(kind, stored.record, stored.changedAt, null)
    return { kind, id, version: this.write(kind, id, { ...stored, deleted: true, changedAt, device }), accepted: true }
  }

  private keepReplaced(kind: Kind, record: AnyRecord | null, changedAt: string, winner: AnyRecord | null) {
    // First-run records that nobody changed, and versions that only differ by their date, hold nothing to bring back.
    if (!record || isUntouchedSeed(kind, record) || (winner && sameContent(record, winner))) return
    this.db
      .prepare('INSERT INTO training_replaced (kind, record, changedAt, replacedAt) VALUES (?, ?, ?, ?)')
      .run(kind, JSON.stringify(record), changedAt, new Date().toISOString())
  }

  // Exercises and session types with the same name

  /** One movement keeps one history, even when it was created on two devices. Sessions, routines and plans are never merged. */
  private mergeByName(kind: Kind, received: AnyRecord): string | undefined {
    if ((kind !== 'exercises' && kind !== 'sessionTypes') || this.read(kind, received.id)) return undefined
    const twin = this.findByName(kind, received as Exercise | SessionType)
    if (twin) this.db.prepare('INSERT INTO training_merged VALUES (?, ?, ?)').run(kind, received.id, twin.id)
    return twin?.id
  }

  private findByName(kind: Kind, received: Exercise | SessionType) {
    const rows = this.db.prepare('SELECT record FROM training_records WHERE kind = ? AND deleted = 0').all(kind) as { record: string }[]
    const known = rows.map((row) => JSON.parse(row.record))
    if (kind === 'exercises') return findNameConflict(known as Exercise[], [received.name, ...(received as Exercise).aliases])
    return (known as SessionType[]).find((type) => normalize(type.name) === normalize(received.name))
  }

  private mergedId(kind: Kind, id: string): string | undefined {
    const row = this.db.prepare('SELECT into_id FROM training_merged WHERE kind = ? AND id = ?').get(kind, id)
    return (row as { into_id: string } | undefined)?.into_id
  }

  /** The record with every reference to a merged exercise or session type brought up to date. */
  private withCurrentIds(kind: Kind, record: AnyRecord): AnyRecord {
    const current = (of: Kind, id: string) => this.mergedId(of, id) ?? id
    if (kind === 'exercises') {
      const exercise = record as Exercise
      return { ...exercise, usualFor: [...new Set(exercise.usualFor.map((id) => current('sessionTypes', id)))] }
    }
    if (kind === 'sessions') {
      const session = record as Session
      return {
        ...session,
        typeId: current('sessionTypes', session.typeId),
        entries: session.entries.map((entry) => ({ ...entry, exerciseId: current('exercises', entry.exerciseId) })),
      }
    }
    if (kind === 'routines' || kind === 'plans') {
      const list = record as Routine | Plan
      return {
        ...list,
        typeId: current('sessionTypes', list.typeId),
        items: list.items.map((item) => ({ ...item, exerciseId: current('exercises', item.exerciseId) })),
      }
    }
    return record
  }

  // Never delete what a session, a routine or a plan uses

  private isUsed(kind: Kind, id: string): boolean {
    if (kind !== 'exercises' && kind !== 'sessionTypes') return false
    // Ids are long or fixed, so finding one as a quoted text is enough.
    return Boolean(
      this.db
        .prepare(`SELECT 1 FROM training_records WHERE kind IN ('sessions', 'routines', 'plans') AND deleted = 0 AND instr(record, ?) > 0 LIMIT 1`)
        .get(JSON.stringify(id)),
    )
  }

  private bringBackWhatItUses(kind: Kind, record: AnyRecord) {
    if (kind !== 'sessions' && kind !== 'routines' && kind !== 'plans') return
    const { typeId } = record as Session | Routine | Plan
    const list = kind === 'sessions' ? (record as Session).entries : (record as Routine | Plan).items
    const used: [Kind, string][] = [
      ['sessionTypes', typeId],
      ...list.map(({ exerciseId }): [Kind, string] => ['exercises', exerciseId]),
    ]
    for (const [of, id] of used) {
      const stored = this.read(of, id)
      if (stored?.deleted && stored.record) this.write(of, id, { ...stored, deleted: false, device: '' })
    }
  }

  // Storage

  private lastVersion(): number {
    return (this.db.prepare('SELECT coalesce(max(version), 0) AS last FROM training_records').get() as { last: number }).last
  }

  private read(kind: Kind, id: string): Stored | undefined {
    const row = this.db.prepare('SELECT * FROM training_records WHERE kind = ? AND id = ?').get(kind, id) as unknown as RecordRow | undefined
    return row && { ...row, deleted: Boolean(row.deleted), record: row.record ? JSON.parse(row.record) : null }
  }

  private write(kind: Kind, id: string, stored: Omit<Stored, 'version'>): number {
    const version = this.lastVersion() + 1
    this.db
      .prepare(
        `INSERT OR REPLACE INTO training_records (kind, id, version, changedAt, deleted, device, record) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(kind, id, version, stored.changedAt, stored.deleted ? 1 : 0, stored.device, stored.record && JSON.stringify(stored.record))
    return version
  }
}

interface RecordRow {
  kind: Kind
  id: string
  version: number
  changedAt: string
  deleted: number
  device: string
  record: string | null
}

/**
 * The device had not seen the stored version. Its own last change is not a conflict: the
 * answer to it may have been lost.
 */
const isConflict = (change: Change, stored: Stored, device: string, id: string) =>
  change.base !== stored.version && !(stored.device === device && id === change.id)

export function createSchema(db: DatabaseSync) {
  db.exec(`
      CREATE TABLE IF NOT EXISTS training_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS training_records (
        kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL UNIQUE, changedAt TEXT NOT NULL,
        deleted INTEGER NOT NULL, device TEXT NOT NULL, record TEXT,
        PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS training_merged (
        kind TEXT NOT NULL, id TEXT NOT NULL, into_id TEXT NOT NULL, PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS training_replaced (
        number INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, record TEXT NOT NULL,
        changedAt TEXT NOT NULL, replacedAt TEXT NOT NULL
      );
    `)
    db.prepare(`INSERT OR IGNORE INTO training_meta VALUES ('format', '1'), ('id', ?)`).run(newId())
}
