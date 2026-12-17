import type { Session } from '../db/types'

const MINUTE = 60_000
export const FORGOTTEN_AFTER = 90 * MINUTE

export function lastLoggedAt(session: Session): string | null {
  let last: string | null = null
  for (const entry of session.entries)
    for (const { loggedAt } of entry.sets) if (loggedAt && (!last || loggedAt > last)) last = loggedAt
  return last
}

/** Now, unless the last set is more than 90 minutes old: then the user forgot to end the session. */
export function suggestEnd(session: Session, now: Date): { endedAt: string; forgotten: boolean } {
  const last = lastLoggedAt(session)
  const forgotten = last !== null && now.getTime() - Date.parse(last) > FORGOTTEN_AFTER
  const endedAt = forgotten ? last! : now.toISOString()
  return { endedAt: endedAt < session.startedAt ? session.startedAt : endedAt, forgotten }
}

export const durationMs = (startedAt: string, endedAt: string) =>
  Math.max(0, Date.parse(endedAt) - Date.parse(startedAt))

/** Calendar days between two moments in local time: yesterday evening is 1 day ago, not 0. */
export function daysBetween(earlier: Date, later: Date): number {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.round((day(later) - day(earlier)) / 86_400_000)
}

const pad = (value: number) => String(value).padStart(2, '0')

/** For <input type="datetime-local">, which works in local time and whole minutes. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Keeps the original seconds when the field was not changed. Returns null for an incomplete date. */
export function fromLocalInput(value: string, original: string): string | null {
  if (value === toLocalInput(original)) return original
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Validates edited times. The fields have no seconds, so the same minute is accepted. */
export function checkTimes(startedAt: string, endedAt: string): { ok: boolean; endedAt: string } {
  if (endedAt >= startedAt) return { ok: true, endedAt }
  const sameMinute = toLocalInput(startedAt) === toLocalInput(endedAt)
  return { ok: sameMinute, endedAt: sameMinute ? startedAt : endedAt }
}

/**
 * The times of a session written down afterwards, from a day, an optional start ("18:30") and an optional
 * duration. Without both, only the day counts: the session sits at its start, or at noon.
 */
export function pastTimes(day: string, start: string, minutes: number | undefined, now: Date) {
  const known = start !== '' && !!minutes
  if (minutes && !start) return 'needsStart'
  let from = new Date(`${day}T${start || '12:00'}`)
  if (Number.isNaN(from.getTime())) return 'incomplete'
  // Noon is only a placeholder: in the morning, it would be in the future.
  if (!start && from > now && toLocalInput(now.toISOString()).startsWith(day)) from = now
  const to = new Date(from.getTime() + (known ? minutes * MINUTE : 0))
  if (to > now) return 'future'
  return { startedAt: from.toISOString(), endedAt: to.toISOString(), timeKnown: known }
}

/** Time left: it starts at the full value, and reaches 0:00 only at the end. */
export const formatCountdown = (ms: number) => formatClock(Math.ceil(ms / 1000) * 1000)

/** 4325 seconds becomes 1:12:05. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = pad(total % 60)
  return hours ? `${hours}:${pad(minutes)}:${seconds}` : `${minutes}:${seconds}`
}
