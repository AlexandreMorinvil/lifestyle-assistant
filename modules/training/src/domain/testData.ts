import type { Entry, Exercise, Part, Plan, Routine, RoutineItem, Session, SetRecord } from '../db/types'

/** Builders for tests. */
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
let counter = 0
const id = () => `test-${++counter}`

export const makeExercise = (fields: Partial<Exercise> = {}): Exercise => ({
  id: id(),
  name: 'Exercise',
  aliases: [],
  measures: ['reps', 'weight'],
  unit: 'kg',
  weightMode: 'total',
  repsPerSide: false,
  step: 2.5,
  note: '',
  usualFor: [],
  archived: false,
  ...stamps,
  ...fields,
})

export const makeSet = (parts: Part | Part[], fields: Partial<SetRecord> = {}): SetRecord => ({
  id: id(),
  loggedAt: null,
  parts: Array.isArray(parts) ? parts : [parts],
  failed: false,
  note: '',
  ...fields,
})

export const makeEntry = (exerciseId: string, sets: SetRecord[] = [], fields: Partial<Entry> = {}): Entry => ({
  id: id(),
  exerciseId,
  supersetId: null,
  note: '',
  sets,
  ...fields,
})

export const makeSession = (startedAt: string, entries: Entry[] = [], fields: Partial<Session> = {}): Session => ({
  id: id(),
  typeId: 'type-legs',
  place: '',
  startedAt,
  endedAt: startedAt,
  timeKnown: true,
  note: '',
  entries,
  source: 'app',
  review: [],
  ...stamps,
  ...fields,
})

export const makePlan = (day: string, fields: Partial<Plan> = {}): Plan => ({
  id: id(),
  day,
  typeId: 'type-legs',
  items: [],
  note: '',
  sessionId: null,
  ...stamps,
  ...fields,
})

export const makeRoutine = (items: RoutineItem[], fields: Partial<Routine> = {}): Routine => ({
  id: id(),
  name: 'Routine',
  typeId: 'type-legs',
  order: 0,
  items,
  ...stamps,
  ...fields,
})
