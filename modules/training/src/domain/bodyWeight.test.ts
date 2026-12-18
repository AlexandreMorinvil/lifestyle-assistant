import { expect, it } from 'vitest'
import { trainingWeightAt } from './bodyWeight'

it('uses the last Body reading on a workout day, falling back before the first measurement', () => {
  const at = '2026-02-01T12:00:00.000Z'
  const weightAt = trainingWeightAt([
    {at: new Date('2026-02-04T08:00').getTime(), grams: 71000},
    {at: new Date('2026-02-03T18:00').getTime(), grams: 70250},
    {at: new Date('2026-02-03T07:00').getTime(), grams: 70500},
  ], [{id: 'sample', at, weight: 150, unit: 'lb', createdAt: at, updatedAt: at}])
  expect(weightAt('2026-01-30T12:00')).toBeUndefined()
  expect(weightAt('2026-02-02T12:00')).toMatchObject({weight: 150, unit: 'lb'})
  expect(weightAt('2026-02-03T10:00')).toEqual({weight: 70.25, unit: 'kg'})
  expect(weightAt('2026-02-05T10:00')).toEqual({weight: 71, unit: 'kg'})
})
