import { expect, it } from 'vitest'
import { NO_TYPE } from './noType'
import { isDay, openPlans, planFor, sortPlans } from './plans'
import { makePlan } from './testData'

it('only accepts real days', () => {
  expect(['2026-12-20', '2028-02-29'].every(isDay)).toBe(true)
  expect(['', '2026-12-32', '2027-02-29', '2026-12-20T10:00', '20/12/2026'].some(isDay)).toBe(false)
})

it('sorts by day, then in the order they were made', () => {
  const late = makePlan('2026-12-21', { id: 'late' })
  const second = makePlan('2026-12-20', { id: 'second', createdAt: '2026-12-02T00:00:00.000Z' })
  const first = makePlan('2026-12-20', { id: 'first', createdAt: '2026-12-01T00:00:00.000Z' })
  expect(sortPlans([late, second, first]).map(({ id }) => id)).toEqual(['first', 'second', 'late'])
})

it('a plan is open until its session exists, and again once that is deleted', () => {
  const plans = [makePlan('2026-12-20', { id: 'a' }), makePlan('2026-12-20', { id: 'b', sessionId: 's' })]
  expect(openPlans(plans, [{ id: 's' }]).map(({ id }) => id)).toEqual(['a'])
  expect(openPlans(plans, []).map(({ id }) => id)).toEqual(['a', 'b'])
})

it('a session carries out the plan of its type for that day, never one without a type', () => {
  const plans = [makePlan('2026-12-19'), makePlan('2026-12-20', { id: 'a' }), makePlan('2026-12-20', { typeId: NO_TYPE.id })]
  expect(planFor(plans, 'type-legs', '2026-12-20')?.id).toBe('a')
  expect(planFor(plans, 'type-abs', '2026-12-20')).toBeUndefined()
  expect(planFor(plans, NO_TYPE.id, '2026-12-20')).toBeUndefined()
})
