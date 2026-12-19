import { formatDay, formatDayMonth, formatMonth, formatShortMonth, formatWeekday } from '../../domain/format'
import type { Period, PeriodKind } from '../../domain/training'
import { t } from '../../i18n'

const iso = (date: Date) => date.toISOString()
/** The first period starts with the chosen range, often after the start of its month or year. */
const from = (start: Date) => ` (${t.progress.from(formatDayMonth(iso(start)))})`

/** The whole name, for the selected column and for screen readers. */
export function periodName({ start }: Period, kind: PeriodKind): string {
  if (kind === 'day') return formatDay(iso(start))
  if (kind === 'week') return t.progress.weekOf(formatDayMonth(iso(start)))
  if (kind === 'month') return formatMonth(iso(start)) + (start.getDate() === 1 ? '' : from(start))
  return start.getFullYear() + (start.getMonth() === 0 && start.getDate() === 1 ? '' : from(start))
}

/** Short enough for a column on a phone. */
export function periodTag({ start }: Period, kind: PeriodKind): string {
  if (kind === 'day') return formatWeekday(iso(start))
  if (kind === 'week') return String(start.getDate())
  if (kind === 'month') return formatShortMonth(iso(start))
  return String(start.getFullYear())
}

/** A second line under some columns: the date under days, the month where it changes, the year in January. */
export function periodNote({ start }: Period, kind: PeriodKind, first: boolean): string | number | false {
  if (kind === 'day') return start.getDate()
  if (kind === 'week') return (first || start.getDate() <= 7) && formatShortMonth(iso(start))
  if (kind === 'month') return (first || start.getMonth() === 0) && start.getFullYear()
  return false
}

/** "24 Nov to 20 Dec 2026", with the first year only when it differs. */
export function rangeName(since: Date, now: Date): string {
  const year = since.getFullYear() === now.getFullYear() ? '' : ` ${since.getFullYear()}`
  return t.importing.range(formatDayMonth(iso(since)) + year, `${formatDayMonth(iso(now))} ${now.getFullYear()}`)
}
