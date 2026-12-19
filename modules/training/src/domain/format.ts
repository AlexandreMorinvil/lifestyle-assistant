import type { Bar, Exercise, Part, SetRecord, WeightMode } from '../db/types'
import { t } from '../i18n'
import type { Comparison, Fact } from './compare'
import { isTimed } from './setRules'
import { daysBetween } from './time'

type Meaning = Pick<Exercise, 'weightMode' | 'repsPerSide'>
const PLAIN: Meaning = { weightMode: 'total', repsPerSide: false }

/** Everything a set recorded, for example "8 reps × 32 kg per arm, pauses after 4, 7". The bar is written once, with the first weight. */
export function formatSet(set: Pick<SetRecord, 'parts' | 'bar' | 'failed'>, exercise: Meaning = PLAIN): string {
  const withBar = exercise.weightMode === 'perSide' ? set.parts.findIndex((part) => part.weight !== undefined) : -1
  const parts = set.parts
    .map((part, index) => formatPart(part, exercise, index === withBar ? set.bar : undefined))
    .join(' / ')
  return set.failed ? `${parts}, ${t.format.failed}` : parts
}

/** Only the main numbers of a set, without its pauses, drops and bar: "3 reps × 47.5 kg per side". */
export const formatMain = ({ parts: [{ pauses: _pauses, ...main }] }: Pick<SetRecord, 'parts'>, weightMode: WeightMode = 'total') =>
  formatSet({ parts: [main], failed: false }, { weightMode, repsPerSide: false })

function formatPart(part: Part, exercise: Meaning, bar?: Bar): string {
  return [formatValues(part, exercise, bar), part.pauses && formatPauses(part)].filter(Boolean).join(', ')
}

function formatValues(part: Part, { weightMode, repsPerSide }: Meaning, bar?: Bar): string {
  const f = t.format
  const side = (amount: string) => (repsPerSide ? f.perSide(amount) : amount)

  const effort: string[] = []
  if (part.reps !== undefined) effort.push(side(f.reps(part.reps)))
  const time = part.seconds === undefined ? undefined : formatSeconds(part.seconds)
  if (part.meters !== undefined) {
    const distance = f.kilometers(part.meters / 1000)
    effort.push(time ? f.distanceInTime(distance, time) : distance)
  } else if (time) {
    effort.push(part.reps === undefined ? side(time) : time)
  }

  let text = effort.join(', ')
  if (part.weight !== undefined) {
    const plates = f.weight(part.weight, part.unit ?? 'kg', weightMode)
    const load = !bar ? plates : part.weight === 0 ? formatBar(bar) : f.plus(plates, formatBar(bar))
    text = text ? f.times(text, load) : load
  }
  const extras: string[] = []
  if (part.assist !== undefined) extras.push(f.assisted(part.assist, part.unit ?? 'kg'))
  if (part.band) extras.push(f.band(part.band))
  return [text, ...extras].filter(Boolean).join(', ')
}

/** The differences between two sets, such as "2.5 kg less per side, 3 more reps". Empty when there are none. */
export const formatFacts = ({ facts }: Comparison) => facts.map(formatFact).join(', ')

function formatFact(fact: Fact): string {
  const f = t.progress.facts
  switch (fact.kind) {
    case 'weight':
      return f.weight(fact.amount, fact.unit, fact.mode, fact.rounded)
    case 'assist':
      return f.assist(fact.amount, fact.unit, fact.rounded)
    case 'band':
      return f.band(fact.better)
    case 'reps':
      return f.reps(fact.amount, fact.perSide)
    case 'distance':
      return f.distance(fact.amount)
    case 'time':
    case 'pace':
      return f[fact.kind](fact.amount, formatSeconds(Math.abs(fact.amount)))
    case 'pauses':
      return fact.amount === null ? f.pausesUnknown(fact.better) : f.pauses(fact.amount)
    case 'firstPause':
      return f.firstPause(fact.amount, fact.timed ? formatSeconds(Math.abs(fact.amount)) : t.format.reps(Math.abs(fact.amount)))
    case 'drops':
      return f.drops(fact.amount)
  }
}

export const formatBar = (bar: Bar) => t.format.bar(bar.weight, bar.unit)

export function formatPauses(part: Part): string {
  if (!part.pauses) return ''
  const { level, at } = part.pauses
  if (at?.length) return isTimed(part) ? t.format.pausesAt(at.map(formatSeconds)) : t.format.pausesAfter(at.map(String))
  return level === 'many' ? t.format.manyPauses : t.format.somePauses
}

export function formatSeconds(total: number): string {
  return t.format.time(Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60)
}

export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  return t.format.duration(Math.floor(minutes / 60), minutes % 60)
}

export const formatAgo = (iso: string, now = new Date()) => t.format.ago(daysBetween(new Date(iso), now))

/** How long before `later` something happened: "12 days earlier". */
export const formatEarlier = (iso: string, later: string) => t.format.earlier(daysBetween(new Date(iso), new Date(later)))

const dateFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(t.locale, options)
  return (iso: string) => format.format(new Date(iso))
}

export const formatTime = dateFormat({ hour: '2-digit', minute: '2-digit' })
export const formatShortMonth = dateFormat({ month: 'short' })
export const formatWeekday = dateFormat({ weekday: 'short' })
export const formatDayMonth = dateFormat({ day: 'numeric', month: 'short' })
export const formatMonth = dateFormat({ month: 'long', year: 'numeric' })
const shortDay = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' })
export const formatLongDate = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' })
const fullDay = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
export const formatLongDay = dateFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** The year is only useful for other years. */
export const formatDay = (iso: string, now = new Date()) =>
  new Date(iso).getFullYear() === now.getFullYear() ? shortDay(iso) : fullDay(iso)
