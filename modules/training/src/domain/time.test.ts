import { describe, expect, it } from 'vitest'
import { makeEntry, makeSession, makeSet } from './testData'
import { checkTimes, daysBetween, durationMs, formatClock, fromLocalInput, pastTimes, suggestEnd, toLocalInput } from './time'

const start = '2026-12-11T17:00:00.000Z'
const withSetAt = (loggedAt: string | null) =>
  makeSession(start, [makeEntry('a', [makeSet({ reps: 1 }, { loggedAt })])], { endedAt: null })

describe('pastTimes', () => {
  const now = new Date('2026-12-11T09:00')
  const iso = (local: string) => new Date(local).toISOString()

  it('uses the start and duration, also past midnight', () => {
    expect(pastTimes('2026-12-09', '23:30', 60, now)).toEqual({
      startedAt: iso('2026-12-09T23:30'),
      endedAt: iso('2026-12-10T00:30'),
      timeKnown: true,
    })
  })

  it('keeps only the day without a duration', () => {
    const noon = iso('2026-12-09T12:00')
    expect(pastTimes('2026-12-09', '', undefined, now)).toEqual({ startedAt: noon, endedAt: noon, timeKnown: false })
    const evening = iso('2026-12-09T18:00')
    expect(pastTimes('2026-12-09', '18:00', undefined, now)).toEqual({ startedAt: evening, endedAt: evening, timeKnown: false })
    expect(pastTimes('2026-12-11', '', undefined, now)).toMatchObject({ startedAt: now.toISOString(), timeKnown: false })
  })

  it('refuses what cannot be a past session', () => {
    expect(pastTimes('', '', undefined, now)).toBe('incomplete')
    expect(pastTimes('2026-12-09', '', 60, now)).toBe('needsStart')
    expect(pastTimes('2026-12-11', '08:30', 60, now)).toBe('future')
    expect(pastTimes('2026-12-12', '', undefined, now)).toBe('future')
  })
})

describe('suggestEnd', () => {
  it('is now while the last set is recent', () => {
    const now = new Date('2026-12-11T19:30:00.000Z') // exactly 90 minutes
    expect(suggestEnd(withSetAt('2026-12-11T18:00:00.000Z'), now)).toEqual({
      endedAt: now.toISOString(),
      forgotten: false,
    })
  })

  it('is the last set when it is more than 90 minutes old', () => {
    const session = withSetAt('2026-12-11T18:00:00.000Z')
    session.entries.unshift(makeEntry('b', [makeSet({ reps: 1 }, { loggedAt: '2026-12-11T18:10:00.000Z' })]))
    expect(suggestEnd(session, new Date('2026-12-12T08:00:00.000Z'))).toEqual({
      endedAt: '2026-12-11T18:10:00.000Z',
      forgotten: true,
    })
  })

  it('is now without any set time, and never before the start', () => {
    const now = new Date('2026-12-12T08:00:00.000Z')
    expect(suggestEnd(withSetAt(null), now).endedAt).toBe(now.toISOString())
    expect(suggestEnd(withSetAt('2026-12-11T16:00:00.000Z'), now).endedAt).toBe(start)
  })
})

describe('durations', () => {
  it('measures the time between start and end', () => {
    expect(durationMs(start, '2026-12-11T18:12:00.000Z')).toBe(72 * 60_000)
    expect(durationMs(start, '2026-12-11T16:00:00.000Z')).toBe(0)
  })

  it('shows a clock', () => {
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatClock(4_325_000)).toBe('1:12:05')
  })

  it('counts calendar days, not 24-hour periods', () => {
    expect(daysBetween(new Date(2026, 11, 10, 23, 50), new Date(2026, 11, 11, 0, 10))).toBe(1)
    expect(daysBetween(new Date(2026, 11, 11, 0, 10), new Date(2026, 11, 11, 23, 50))).toBe(0)
  })
})

describe('editing times', () => {
  it('keeps the seconds of an unchanged field', () => {
    const iso = '2026-12-11T17:00:42.123Z'
    expect(fromLocalInput(toLocalInput(iso), iso)).toBe(iso)
    expect(fromLocalInput('', iso)).toBeNull()
    expect(toLocalInput(fromLocalInput('2026-12-11T09:30', iso)!)).toBe('2026-12-11T09:30')
  })

  it('rejects an end before the start, except within the same minute', () => {
    expect(checkTimes(start, '2026-12-11T16:59:00.000Z').ok).toBe(false)
    expect(checkTimes('2026-12-11T17:00:42.000Z', start)).toEqual({ ok: true, endedAt: '2026-12-11T17:00:42.000Z' })
  })
})
