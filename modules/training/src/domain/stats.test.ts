import { describe, expect, it } from 'vitest'
import { PERIODS, sinceOf } from './stats'

describe('sinceOf', () => {
  const now = new Date('2026-03-31T18:30')
  const day = (local: string) => new Date(local).toISOString()

  it('starts each period at local midnight, the same day that many days or months back', () => {
    expect(sinceOf('week', now)).toBe(day('2026-03-25T00:00'))
    expect(sinceOf('month', now)).toBe(day('2026-02-28T00:00')) // Not 3 March, from 31 February.
    expect(sinceOf('half', new Date('2026-08-31T12:00'))).toBe(day('2026-02-28T00:00'))
    expect(sinceOf('quarter', now)).toBe(day('2025-12-31T00:00'))
    expect(sinceOf('year', now)).toBe(day('2025-03-31T00:00'))
    expect(sinceOf('all', now)).toBe('')
  })

  it('lists the periods shortest first', () => {
    const starts = PERIODS.map((period) => sinceOf(period, now) || '0')
    expect(starts).toEqual([...starts].sort().reverse())
  })
})
