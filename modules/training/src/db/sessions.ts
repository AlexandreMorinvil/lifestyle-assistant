import { tidySupersets } from '../domain/entries'
import { newId } from '../domain/id'
import { toEntries } from '../domain/routines'
import { recordChange } from '../sync/outbox'
import { db } from './db'
import type { Entry, RoutineItem, Session, SetDraft, SetRecord } from './types'

const now = () => new Date().toISOString()

export class ActiveSessionError extends Error {}

const findActive = () => db.sessions.filter((session) => session.endedAt === null).first()

/**
 * Starts a session, empty or with the exercises of a routine or a plan. That plan is then done. Only one can be active, even with the app
 * open in two tabs. Only sync can bring a second one.
 */
export function startSession(typeId: string, place: string, items: RoutineItem[] = [], planId?: string): Promise<string> {
  return db.transaction('rw', db.sessions, db.plans, db.outbox, async () => {
    if (await findActive()) throw new ActiveSessionError()
    const at = now()
    const session: Session = {
      id: newId(),
      typeId,
      place: place.trim(),
      startedAt: at,
      endedAt: null,
      timeKnown: true,
      note: '',
      entries: toEntries(items),
      source: 'app',
      review: [],
      createdAt: at,
      updatedAt: at,
    }
    await db.sessions.add(session)
    await recordChange(db, 'sessions', session.id)
    // 0 when the plan was deleted in another tab meanwhile.
    if (planId && (await db.plans.update(planId, { sessionId: session.id, updatedAt: at }))) await recordChange(db, 'plans', planId)
    return session.id
  })
}

/** Adds a session done earlier. It is finished from the start, so it has no timer and can be added during another one. */
export function addPastSession(
  typeId: string,
  place: string,
  times: { startedAt: string; endedAt: string; timeKnown: boolean },
): Promise<string> {
  return db.transaction('rw', db.sessions, db.outbox, async () => {
    const at = now()
    const session: Session = {
      id: newId(),
      typeId,
      place: place.trim(),
      ...times,
      note: '',
      entries: [],
      source: 'app',
      review: [],
      createdAt: at,
      updatedAt: at,
    }
    await db.sessions.add(session)
    await recordChange(db, 'sessions', session.id)
    return session.id
  })
}

/** Every change to a session goes through here: it reads the stored session again, so no change is lost. */
export function updateSession(id: string, change: (session: Session) => void): Promise<void> {
  return db.transaction('rw', db.sessions, db.outbox, async () => {
    const session = await db.sessions.get(id)
    if (!session) throw new Error('Session not found')
    change(session)
    session.updatedAt = now()
    await db.sessions.put(session)
    await recordChange(db, 'sessions', id)
  })
}

const updateEntry = (sessionId: string, entryId: string, change: (entry: Entry) => void) =>
  updateSession(sessionId, (session) => {
    const entry = session.entries.find((candidate) => candidate.id === entryId)
    if (entry) change(entry)
  })

/** Adds an exercise, at the end or right after a superset partner. Returns the entry's id. */
export async function addEntry(sessionId: string, exerciseId: string, supersetWith?: string): Promise<string> {
  const entry: Entry = { id: newId(), exerciseId, supersetId: null, note: '', sets: [] }
  await updateSession(sessionId, (session) => {
    const partner = session.entries.find((candidate) => candidate.id === supersetWith)
    if (!partner) {
      session.entries.push(entry)
      return
    }
    partner.supersetId ??= newId()
    entry.supersetId = partner.supersetId
    const lastMember = session.entries.findLastIndex((candidate) => candidate.supersetId === partner.supersetId)
    session.entries.splice(lastMember + 1, 0, entry)
  })
  return entry.id
}

export const setEntries = (sessionId: string, change: (entries: Entry[]) => Entry[]) =>
  updateSession(sessionId, (session) => {
    session.entries = change(session.entries)
  })

export const setEntryNote = (sessionId: string, entryId: string, note: string) =>
  updateEntry(sessionId, entryId, (entry) => {
    entry.note = note
  })

/** Removes an exercise from the session. The returned function puts it back. */
export async function removeEntry(sessionId: string, entryId: string): Promise<() => Promise<void>> {
  let removed: Entry | undefined
  let index = -1
  let partners: string[] = []
  await updateSession(sessionId, (session) => {
    index = session.entries.findIndex((entry) => entry.id === entryId)
    if (index < 0) return
    removed = session.entries[index]
    const { supersetId } = removed
    partners = session.entries.filter((e) => supersetId && e.supersetId === supersetId && e !== removed).map((e) => e.id)
    session.entries.splice(index, 1)
    session.entries = tidySupersets(session.entries)
  })
  return () =>
    updateSession(sessionId, (session) => {
      if (!removed || session.entries.some((entry) => entry.id === entryId)) return
      session.entries.splice(index, 0, removed)
      // A superset of two was dissolved by the removal: link the partner again.
      for (const entry of session.entries)
        if (partners.includes(entry.id) && entry.supersetId === null) entry.supersetId = removed.supersetId
      session.entries = tidySupersets(session.entries)
    })
}

/** `loggedAt` is null for sets added to a past session: their real time is unknown. */
export async function logSet(sessionId: string, entryId: string, draft: SetDraft, live: boolean): Promise<string> {
  const set: SetRecord = { id: newId(), loggedAt: live ? now() : null, ...draft }
  await updateEntry(sessionId, entryId, (entry) => {
    entry.sets.push(set)
  })
  return set.id
}

export const editSet = (sessionId: string, entryId: string, setId: string, draft: SetDraft) =>
  updateEntry(sessionId, entryId, (entry) => {
    entry.sets = entry.sets.map((set) => (set.id === setId ? { id: set.id, loggedAt: set.loggedAt, ...draft } : set))
  })

export async function removeSet(sessionId: string, entryId: string, setId: string): Promise<() => Promise<void>> {
  let removed: SetRecord | undefined
  let index = -1
  await updateEntry(sessionId, entryId, (entry) => {
    index = entry.sets.findIndex((set) => set.id === setId)
    if (index >= 0) [removed] = entry.sets.splice(index, 1)
  })
  return () =>
    updateEntry(sessionId, entryId, (entry) => {
      if (removed && !entry.sets.some((set) => set.id === setId)) entry.sets.splice(index, 0, removed)
    })
}

/** Takes an imported session off the "To review" list. The returned function puts it back. */
export async function markReviewed(sessionId: string): Promise<() => Promise<void>> {
  let before: string[] = []
  await updateSession(sessionId, (session) => {
    before = session.review
    session.review = []
  })
  return () =>
    updateSession(sessionId, (session) => {
      session.review = before
    })
}

/** Ends the session and drops exercises that were opened but never logged. */
export const endSession = (sessionId: string, times: Pick<Session, 'startedAt'> & { endedAt: string }, note: string) =>
  updateSession(sessionId, (session) => {
    session.startedAt = times.startedAt
    session.endedAt = times.endedAt
    session.note = note.trim()
    session.entries = tidySupersets(session.entries.filter((entry) => entry.sets.length > 0 || entry.note.trim()))
  })

export const reopenSession = (sessionId: string) =>
  db.transaction('rw', db.sessions, db.outbox, async () => {
    if (await findActive()) throw new ActiveSessionError()
    await updateSession(sessionId, (session) => {
      session.endedAt = null
    })
  })

export async function deleteSession(sessionId: string): Promise<() => Promise<void>> {
  const session = await db.transaction('rw', db.sessions, db.outbox, async () => {
    const stored = await db.sessions.get(sessionId)
    await db.sessions.delete(sessionId)
    await recordChange(db, 'sessions', sessionId)
    return stored
  })
  return () =>
    db.transaction('rw', db.sessions, db.outbox, async () => {
      if (!session) return
      if (session.endedAt === null && (await findActive())) throw new ActiveSessionError()
      await db.sessions.put(session)
      await recordChange(db, 'sessions', sessionId)
    })
}
