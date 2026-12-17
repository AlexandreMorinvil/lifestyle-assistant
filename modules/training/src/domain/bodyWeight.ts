import type { BodyWeight, Exercise, Unit } from '../db/types'
import { toLocalInput } from './time'

/** What one weighing says. All that the rest of the app needs to know about body weight. */
export type Weighing = Pick<BodyWeight, 'weight' | 'unit'>

/**
 * The body weight on the day of `iso`: the last one recorded up to the end of that day.
 * undefined before the first one. Never a later value.
 *
 * Everything that needs a body weight asks this function, through `useData().bodyWeightAt`.
 * Another source only has to provide a function like this one.
 */
export type BodyWeightAt = (iso: string) => Weighing | undefined

/** Oldest first. Two on the same moment stay in the order they were entered. */
export const sortBodyWeights = (list: BodyWeight[]) =>
  [...list].sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt))

export function bodyWeightFrom(list: BodyWeight[]): BodyWeightAt {
  const sorted = sortBodyWeights(list)
  return (iso) => {
    const day = new Date(iso)
    const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).toISOString()
    return sorted.findLast(({ at }) => at < nextDay)
  }
}

/** The first-run exercises where the whole body is lifted, until the user decides otherwise. */
const WHOLE_BODY = new Set(['exercise-pull-up', 'exercise-chin-up', 'exercise-negative-pull-up', 'exercise-dips'])

export const usuallyLiftsBody = (exerciseId: string | undefined) => exerciseId !== undefined && WHOLE_BODY.has(exerciseId)

export const liftsBody = ({ id, liftsBody: chosen }: Pick<Exercise, 'id' | 'liftsBody'>) => chosen ?? usuallyLiftsBody(id)

/** Older dates are typing mistakes, such as the year 0202. */
export const FIRST_DAY = '1950-01-01'

/**
 * A day from a date field, as a moment. Today is now, so that a second weighing comes after the
 * first; another day is at noon. The moment stays when the day was not changed. null when the day
 * is missing, mistyped or in the future.
 */
export function momentOf(day: string, now: Date, original?: string): string | null {
  const today = dayOf(now.toISOString())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || day < FIRST_DAY) return null
  if (original && dayOf(original) === day) return original
  return day === today ? now.toISOString() : new Date(`${day}T12:00`).toISOString()
}

/** For <input type="date">, in local time. */
export const dayOf = (iso: string) => toLocalInput(iso).slice(0, 10)

/** The unit to open the form with: the one used last. */
export const usualBodyUnit = (sorted: BodyWeight[]): Unit => sorted.at(-1)?.unit ?? 'kg'

export type Weights = { at: number; grams: number }[]

/** Body is authoritative from the first reading onward. Never use a future day. */
export function trainingWeightAt(weights: Weights, legacy: BodyWeight[]): BodyWeightAt {
  const fallback = bodyWeightFrom(legacy)
  const readings = [...weights].sort((a,b) => b.at - a.at)
  return (iso) => {
    const day = new Date(iso)
    const until = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime()
    const latest = readings.find(({at}) => at < until)
    return latest ? {weight: latest.grams / 1000, unit: 'kg'} : fallback(iso)
  }
}
