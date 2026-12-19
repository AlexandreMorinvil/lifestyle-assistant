import { describe, expect, it } from 'vitest'
import { sinceOf, PERIODS, type PeriodChoice } from './stats'
import { kindsFor, MAX_COLUMNS, periodsBetween, trainingByType } from './training'
import { makeSession } from './testData'

const now = new Date('2026-12-20T18:30') // a Sunday
const since = (period: PeriodChoice) => new Date(sinceOf(period, now))
const local = (text: string) => new Date(text).getTime()

describe('periodsBetween', () => {
  it('starts with the range, follows the calendar, and ends with today', () => {
    const weeks = periodsBetween(since('month'), now, 'week')
    expect(weeks.map(({ start }) => start.getTime())).toEqual(
      ['2026-11-20', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].map((day) => local(day + 'T00:00')),
    )
    expect(weeks.at(-1)!.end.getTime()).toBe(local('2026-12-21T00:00'))
  })

  it('has one column a day for the last 7 days, today included', () => {
    const days = periodsBetween(since('week'), now, 'day')
    expect(days).toHaveLength(7)
    expect(days[0].start.getTime()).toBe(local('2026-12-14T00:00'))
  })

  it('splits a year into its months, the first one partial', () => {
    const months = periodsBetween(since('year'), now, 'month')
    expect(months).toHaveLength(13)
    expect(months[1].start.getTime()).toBe(local('2026-01-01T00:00'))
  })
})

describe('kindsFor', () => {
  it('offers the groupings that give a readable chart, finest first', () => {
    const offered = Object.fromEntries(PERIODS.filter((p) => p !== 'all').map((period) => [period, kindsFor(since(period), now)]))
    expect(offered).toEqual({
      week: ['day'],
      month: ['week'],
      quarter: ['week', 'month'],
      half: ['month'],
      year: ['month'],
    })
  })

  it('groups a long history by year, and a day or two by day', () => {
    expect(kindsFor(new Date('2019-03-02T00:00'), now)).toEqual(['year'])
    expect(kindsFor(new Date('2026-12-19T00:00'), now)).toEqual(['day'])
  })

  it('never makes more columns than fit, for any range', () => {
    for (const start of ['2026-12-01', '2026-06-15', '2025-02-01', '2023-01-01'])
      for (const kind of kindsFor(new Date(start + 'T00:00'), now))
        expect(periodsBetween(new Date(start + 'T00:00'), now, kind).length).toBeLessThanOrEqual(MAX_COLUMNS)
  })
})

describe('trainingByType', () => {
  it('counts exactly the sessions of the range', () => {
    const types = [{ id: 'a', name: 'A' }] as Parameters<typeof trainingByType>[1]
    const at = (local: string) => makeSession(new Date(local).toISOString(), [], { typeId: 'a' })
    const sessions = [at('2026-12-20T09:00'), at('2026-12-14T07:00'), at('2026-12-13T23:00')]
    const [row] = trainingByType(sessions, types, periodsBetween(since('week'), now, 'day'))
    expect(row.sessions).toEqual([1, 0, 0, 0, 0, 0, 1])
  })
})
