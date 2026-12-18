import type { Entry, Exercise, RestStart, Session, SetRecord } from '../db/types'

/** The rest that follows one set. */
export interface Rest {
  setId: string
  startedAt: string
  seconds: number
}

/**
 * The rest after the last logged set, or null when there is none to take. Worked out from the session
 * and stored nowhere, so it survives closing the app, and undoing a set undoes its rest.
 */
export function restAfterLastSet(session: Session, exerciseById: Map<string, Exercise>, usual: number): Rest | null {
  let last: { entry: Entry; set: SetRecord; at: string } | undefined
  for (const entry of session.entries)
    for (const set of entry.sets) if (set.loggedAt && (!last || set.loggedAt > last.at)) last = { entry, set, at: set.loggedAt }
  if (!last || inMiddleOfRound(session.entries, last.entry)) return null
  const seconds = exerciseById.get(last.entry.exerciseId)?.rest ?? usual
  return seconds > 0 ? { setId: last.set.id, startedAt: last.at, seconds } : null
}

/** A rest started with the button. It belongs to no set, so it is kept on the device. */
export interface ManualRest {
  sessionId: string
  startedAt: string
  seconds: number
  closedAt?: string
}

/**
 * Whether the rest started with the button is the one to show, rather than the rest of the last set.
 * A set logged while it runs is the set it follows, written down late: it does not start the rest again.
 * With "both", only one set can be that one. The next one starts its own rest.
 */
export function followsButton(session: Session, manual: ManualRest | undefined, start: RestStart): manual is ManualRest {
  if (!manual || start === 'auto' || manual.sessionId !== session.id) return false
  const startedAt = Date.parse(manual.startedAt)
  const end = Math.min(startedAt + manual.seconds * 1000, manual.closedAt ? Date.parse(manual.closedAt) : Infinity)
  const since = session.entries
    .flatMap((entry) => entry.sets.map((set) => (set.loggedAt ? Date.parse(set.loggedAt) : 0)))
    .filter((at) => at > startedAt)
  return (start === 'manual' || since.length <= 1) && since.every((at) => at < end)
}

/** In a superset, the rest comes once each linked exercise has had its set. */
const inMiddleOfRound = (entries: Entry[], { supersetId, sets }: Entry) =>
  supersetId !== null && entries.some((other) => other.supersetId === supersetId && other.sets.length < sets.length)
