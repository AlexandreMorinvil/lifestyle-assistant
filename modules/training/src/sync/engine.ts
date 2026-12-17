import type { Table } from 'dexie'
import { recordTables, type TrackerDb } from '../db/db'
import { isUntouchedSeed, SEED_IDS, SEEDED_AT } from '../db/seed'
import type { Exercise, Plan, Routine, Session } from '../db/types'
import { newId } from '../domain/id'
import { keyOf, recordChange, type Pending } from './outbox'
import { API, identical, KINDS, type AnyRecord, type Change, type Kind, type Result, type Row, type SyncAnswer } from './protocol'
import type { Remote } from './remote'
import type { SyncState } from './state'

/** How many changes go in one request. The first sync sends everything, in several requests. */
const BATCH = 200

const tableOf = (db: TrackerDb, kind: Kind) => db.table(kind) as Table<AnyRecord, string>

async function readState(db: TrackerDb): Promise<SyncState> {
  return (
    (await db.syncState.get('state')) ?? {
      key: 'state',
      device: newId(),
      server: null,
      cursor: 0,
      joined: false,
      lastSyncAt: null,
    }
  )
}

/**
 * Sends what changed here and receives what changed elsewhere, until both sides agree.
 * It can stop at any point, and runs again safely: nothing is marked as sent before the
 * server has confirmed it.
 */
export async function syncOnce(db: TrackerDb, remote: Remote, batch = BATCH): Promise<void> {
  let resets = 0
  for (;;) {
    const state = await readState(db)
    // Before anything is sent the first time, both sides are compared.
    const sent = state.joined ? await readOutbox(db, batch) : []
    const { device, server, cursor } = state
    const answer = await remote.exchange({
      api: API,
      device,
      server,
      since: cursor,
      changes: sent.map(({ change }) => change),
    })
    if (answer.reset) {
      if (++resets > 1) throw new Error('The sync server keeps asking to start again')
      await startOver(db, state)
      continue
    }
    await applyAnswer(db, state, sent, answer)
    const joined = state.joined || !answer.more
    if (joined && !answer.more && (await db.outbox.count()) === 0) return
  }
}

/** The server lost its data or was replaced. What is here is compared again, as on a new device. */
const startOver = (db: TrackerDb, state: SyncState) =>
  db.transaction('rw', db.synced, db.syncState, async () => {
    await db.synced.clear()
    await db.syncState.put({ ...state, server: null, cursor: 0, joined: false })
  })

interface Sent {
  change: Change
  rev: number
}

/** Records before what refers to them, and deletions the other way round. */
const sendOrder = (kind: Kind, deleted: boolean) => (deleted ? 2 * KINDS.length - KINDS.indexOf(kind) : KINDS.indexOf(kind))

function readOutbox(db: TrackerDb, batch: number): Promise<Sent[]> {
  return db.transaction('r', [...recordTables(db), db.outbox, db.synced], async () => {
    const existing = new Map<Kind, Set<string>>()
    for (const kind of KINDS) existing.set(kind, new Set(await tableOf(db, kind).toCollection().primaryKeys()))
    const order = ({ kind, id }: Pending) => sendOrder(kind, !existing.get(kind)!.has(id))
    const pending = (await db.outbox.toArray()).sort((a, b) => order(a) - order(b)).slice(0, batch)
    const sent: Sent[] = []
    for (const { key, kind, id, changedAt, mode, rev } of pending) {
      const record = (await tableOf(db, kind).get(id)) ?? null
      const base = (await db.synced.get(key))?.version ?? 0
      sent.push({ rev, change: { kind, id, base, changedAt, mode, record } })
    }
    return sent
  })
}

function applyAnswer(db: TrackerDb, state: SyncState, sent: Sent[], answer: SyncAnswer): Promise<void> {
  const tables = [...recordTables(db), db.outbox, db.synced, db.syncState]
  return db.transaction('rw', tables, async () => {
    const revs = new Map(sent.map(({ change, rev }) => [keyOf(change.kind, change.id), rev]))
    for (const result of answer.results) await applyResult(db, result, revs.get(keyOf(result.kind, result.id)))
    for (const row of answer.rows) await (state.joined ? applyRow(db, row) : compareRow(db, row))
    const joining = !state.joined && !answer.more
    if (joining) await finishJoining(db, answer.next > 0)
    await db.syncState.put({
      ...state,
      server: answer.server,
      cursor: answer.next,
      joined: state.joined || joining,
      lastSyncAt: new Date().toISOString(),
    })
  })
}

async function store(db: TrackerDb, { kind, id, version, record }: Row) {
  if (record) await tableOf(db, kind).put(record)
  else await tableOf(db, kind).delete(id)
  await db.synced.put({ key: keyOf(kind, id), version })
}

async function applyResult(db: TrackerDb, result: Result, sentRev: number | undefined) {
  const { kind, id, version, accepted, record, mergedInto } = result
  const key = keyOf(kind, id)
  const pending = await db.outbox.get(key)
  // Changed again while it was being sent: the newer change stays, and goes next time.
  const changedAgain = pending !== undefined && pending.rev !== sentRev

  if (mergedInto) {
    const own = await tableOf(db, kind).get(id)
    await useOtherId(db, kind, id, mergedInto)
    await tableOf(db, kind).delete(id)
    await db.outbox.delete(key)
    if (changedAgain && own) {
      await tableOf(db, kind).put({ ...own, id: mergedInto })
      await recordChange(db, kind, mergedInto, pending.mode, pending.changedAt)
    } else if (record !== undefined && !(await db.outbox.get(keyOf(kind, mergedInto)))) {
      await store(db, { kind, id: mergedInto, version, record })
    }
    return
  }
  if (changedAgain) {
    // After a refusal the known version stays the old one, so the next round compares them again.
    if (accepted) await db.synced.put({ key, version })
    return
  }
  await db.outbox.delete(key)
  if (record !== undefined) await store(db, { kind, id, version, record })
  else await db.synced.put({ key, version })
}

/** Two devices created the same exercise or session type: what refers to one now refers to the other. */
async function useOtherId(db: TrackerDb, kind: Kind, from: string, to: string) {
  const swap = (id: string) => (id === from ? to : id)
  if (kind === 'sessionTypes') {
    await db.sessions.filter((session) => session.typeId === from).modify((session: Session) => void (session.typeId = to))
    await db.routines.filter((routine) => routine.typeId === from).modify((routine: Routine) => void (routine.typeId = to))
    await db.plans.filter((plan) => plan.typeId === from).modify((plan: Plan) => void (plan.typeId = to))
    await db.exercises
      .filter((exercise) => exercise.usualFor.includes(from))
      .modify((exercise: Exercise) => void (exercise.usualFor = [...new Set(exercise.usualFor.map(swap))]))
  }
  if (kind === 'exercises') {
    await db.sessions
      .filter((session) => session.entries.some((entry) => entry.exerciseId === from))
      .modify((session: Session) => session.entries.forEach((entry) => (entry.exerciseId = swap(entry.exerciseId))))
    await db.routines
      .filter((routine) => routine.items.some((item) => item.exerciseId === from))
      .modify((routine: Routine) => routine.items.forEach((item) => (item.exerciseId = swap(item.exerciseId))))
    await db.plans
      .filter((plan) => plan.items.some((item) => item.exerciseId === from))
      .modify((plan: Plan) => plan.items.forEach((item) => (item.exerciseId = swap(item.exerciseId))))
  }
}

async function applyRow(db: TrackerDb, row: Row) {
  const key = keyOf(row.kind, row.id)
  // Changed here too. The server decides when that change is sent, because only it has both versions.
  if (await db.outbox.get(key)) return
  if ((await db.synced.get(key))?.version === row.version) return
  await store(db, row)
}

/** First sync: a record that differs on both sides is sent as a conflict, so nothing is overwritten unseen. */
async function compareRow(db: TrackerDb, row: Row) {
  const { kind, id, version, record } = row
  const key = keyOf(kind, id)
  if (await db.outbox.get(key)) return
  const own = await tableOf(db, kind).get(id)
  if (!own) {
    // A first-run record that is missing here was deleted before sync existed. Sent as a deletion
    // that is just newer than an untouched copy, and older than any change.
    if (record && SEED_IDS[kind]?.has(id)) await recordChange(db, kind, id, 'edit', afterSeeding)
    else await store(db, row)
  } else if (record && identical(own, record)) await db.synced.put({ key, version })
  else if (isUntouchedSeed(kind, own)) await store(db, row)
  else await recordChange(db, kind, id, 'edit', own.updatedAt)
}

const afterSeeding = new Date(Date.parse(SEEDED_AT) + 1).toISOString()

/** Everything was received. What only exists here is sent next. */
async function finishJoining(db: TrackerDb, serverHadData: boolean) {
  const sessions = await db.sessions.toArray()
  const lists = [...(await db.routines.toArray()), ...(await db.plans.toArray())]
  const used = new Set([
    ...sessions.flatMap((session) => [session.typeId, ...session.entries.map((entry) => entry.exerciseId)]),
    ...lists.flatMap(({ typeId, items }) => [typeId, ...items.map((item) => item.exerciseId)]),
  ])
  for (const kind of KINDS) {
    for (const record of await tableOf(db, kind).toArray()) {
      const key = keyOf(kind, record.id)
      if ((await db.synced.get(key)) || (await db.outbox.get(key))) continue
      // Every device starts with the same records. One the others no longer have was deleted there.
      if (serverHadData && isUntouchedSeed(kind, record) && !used.has(record.id)) await tableOf(db, kind).delete(record.id)
      else await recordChange(db, kind, record.id, 'edit', record.updatedAt)
    }
  }
}
