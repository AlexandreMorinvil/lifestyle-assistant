import type { Exercise, Measure, Part, SetDraft } from '../db/types'
import { round } from './numbers'

/** Measures that say how much was done. A set needs at least one of them. */
export const AMOUNTS = ['reps', 'time', 'distance'] as const satisfies Measure[]

const MEASURE_ORDER: Measure[] = ['reps', 'distance', 'time', 'weight', 'assist', 'band']

const FIELD = {
  reps: 'reps',
  weight: 'weight',
  assist: 'assist',
  band: 'band',
  time: 'seconds',
  distance: 'meters',
} as const satisfies Record<Measure, keyof Part>

export const fieldOf = (measure: Measure) => FIELD[measure]

/** The measures to show for a part: the exercise's own, plus any the part already holds. */
export function measuresFor(exercise: Exercise, part?: Part): Measure[] {
  return MEASURE_ORDER.filter(
    (measure) => exercise.measures.includes(measure) || part?.[FIELD[measure]] !== undefined,
  )
}

export const isTimed = (part: Part) => part.reps === undefined && part.seconds !== undefined

/** The last position a pause can have: total reps (both sides together), or seconds if timed. */
export function maxPausePosition(part: Part, repsPerSide: boolean): number {
  if (isTimed(part)) return part.seconds ?? 0
  return Math.floor((part.reps ?? 0) * (repsPerSide ? 2 : 1))
}

/** "Every 3" of 12 gives 3, 6, 9: a pause after the last rep is the end of the set. */
export function pausesEvery(interval: number, max: number): number[] {
  const at: number[] = []
  for (let position = interval; position < max; position += interval) at.push(position)
  return at
}

/** The +/- step: the exercise's own, or a usual plate step when the other unit is selected. */
export const stepFor = (exercise: Exercise, unit: Part['unit']) =>
  unit === undefined || unit === exercise.unit ? exercise.step : unit === 'lb' ? 5 : 2.5

export const emptyPart = (exercise: Exercise): Part => ({ unit: exercise.unit })

export const emptyDraft = (exercise: Exercise): SetDraft => ({
  parts: [emptyPart(exercise)],
  bar: exercise.bar,
  failed: false,
  note: '',
})

/** A drop starts one step easier than the part before it; the reps are left for the user. */
export function nextDrop(exercise: Exercise, previous: Part): Part {
  const unit = previous.unit ?? exercise.unit
  const step = stepFor(exercise, unit)
  const drop: Part = { unit }
  if (previous.weight !== undefined) drop.weight = Math.max(0, round(previous.weight - step))
  if (exercise.measures.includes('assist')) drop.assist = round((previous.assist ?? 0) + step)
  if (previous.band !== undefined) drop.band = previous.band
  return drop
}

/** Returns the index of the first part with no reps, time or distance, or -1 when the set can be logged. */
export function incompletePart(draft: SetDraft): number {
  return draft.parts.findIndex((part, index) => {
    // Zero reps is a real result only when the attempt failed.
    if (part.reps === 0 && draft.failed && index === 0) return false
    return !part.reps && !part.seconds && !part.meters
  })
}

/** Removes blanks and contradictions, so only what was really done is stored. */
export function cleanDraft(draft: SetDraft, exercise: Exercise): SetDraft {
  const clean: SetDraft = {
    parts: draft.parts.map((part) => cleanPart(part, exercise)),
    failed: draft.failed,
    note: draft.note.trim(),
  }
  const usesBar = exercise.weightMode === 'perSide' && clean.parts.some((part) => part.weight !== undefined)
  if (usesBar && draft.bar?.weight) clean.bar = draft.bar
  return clean
}

function cleanPart(part: Part, exercise: Exercise): Part {
  const clean: Part = {}
  if (part.reps !== undefined) clean.reps = part.reps
  if (part.seconds) clean.seconds = part.seconds
  if (part.meters) clean.meters = part.meters
  // 0 per side is a real load: the bar alone. Anywhere else, 0 means no weight.
  if (part.weight || (part.weight === 0 && exercise.weightMode === 'perSide')) clean.weight = part.weight
  if (part.assist) clean.assist = part.assist
  if (clean.weight !== undefined || clean.assist !== undefined) clean.unit = part.unit ?? exercise.unit
  if (part.band?.trim()) clean.band = part.band.trim()

  if (part.pauses?.at) {
    const max = maxPausePosition(clean, exercise.repsPerSide)
    const at = [...new Set(part.pauses.at)].filter((position) => position > 0 && position <= max).sort((a, b) => a - b)
    if (at.length) clean.pauses = { level: part.pauses.level, at }
  } else if (part.pauses) {
    clean.pauses = { level: part.pauses.level }
  }
  return clean
}
