import type { Plan, Session } from '../db/types'
import { NO_TYPE } from './noType'

/** A calendar day, as stored in a plan and used by <input type="date">. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/** Noon, to show the day with the usual date functions in any time zone. */
export const noonOf = (day: string) => new Date(`${day}T12:00`)

/** The earliest first. Two on the same day stay in the order they were made. */
export const sortPlans = (list: Plan[]) =>
  [...list].sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt))

/**
 * The plans without a session. One whose session was deleted is open again, without anything
 * having to write it.
 */
export function openPlans(plans: Plan[], sessions: Pick<Session, 'id'>[]): Plan[] {
  const ids = new Set(sessions.map(({ id }) => id))
  return plans.filter(({ sessionId }) => sessionId === null || !ids.has(sessionId))
}

/** The plan that a session of this type carries out when it starts today, from wherever it is started. */
export const planFor = (open: Plan[], typeId: string, today: string): Plan | undefined =>
  typeId === NO_TYPE.id ? undefined : open.find((plan) => plan.day === today && plan.typeId === typeId)
