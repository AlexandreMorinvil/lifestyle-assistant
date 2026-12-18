import type { Bar, Unit } from '../db/types'
import { round } from './numbers'

export const KG_PER_LB = 0.45359237

/** What a first tap on "Bar" suggests. */
export const usualBar = (unit: Unit): Bar => ({ weight: unit === 'kg' ? 20 : 45, unit })

/** Plates on both sides and the bar, in the unit of the plates. A converted bar is rounded to 0.1. */
export function totalLoad(perSide: number, unit: Unit, bar: Bar): number {
  const weight =
    bar.unit === unit ? bar.weight : Math.round((unit === 'kg' ? bar.weight * KG_PER_LB : bar.weight / KG_PER_LB) * 10) / 10
  return round(2 * perSide + weight)
}
