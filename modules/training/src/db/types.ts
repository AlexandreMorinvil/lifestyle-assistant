export type Unit = 'kg' | 'lb'
export type Measure = 'reps' | 'weight' | 'assist' | 'band' | 'time' | 'distance'
export type WeightMode = 'total' | 'perArm' | 'perSide' // perSide is the plates on one side; the bar is separate

/** Times are UTC ISO strings. */
interface Base {
  id: string
  createdAt: string
  updatedAt: string
}

/** In its own unit: a 20 kg bar can hold plates in lb. */
export interface Bar {
  weight: number
  unit: Unit
}

export interface SessionType extends Base {
  name: string
  color: string
  order: number
  archived: boolean
}

export interface Exercise extends Base {
  name: string
  aliases: string[]
  measures: Measure[]
  unit: Unit
  weightMode: WeightMode
  bar?: Bar // what new sets start with, only for perSide
  repsPerSide: boolean
  step: number // for the +/- buttons of weight and assistance
  rest?: number // seconds after a set, 0 for no timer. Missing: the usual rest of the settings
  note: string // permanent, e.g. machine settings
  usualFor: string[] // session type ids that suggest it before there is any history
  liftsBody?: boolean // the whole body is lifted. Missing: see liftsBody() in src/domain/bodyWeight.ts
  archived: boolean
}

export interface Pauses {
  level: 'some' | 'many'
  at?: number[] // rep numbers, or seconds if the part is timed
}

/** The first part of a set is the main one; later parts are drops. */
export interface Part {
  reps?: number // 6.5 is valid
  weight?: number
  assist?: number
  unit?: Unit // of weight and assist, always as entered
  band?: string
  seconds?: number
  meters?: number
  pauses?: Pauses
}

export interface SetRecord {
  id: string
  loggedAt: string | null // null when added to a session afterwards
  parts: Part[]
  bar?: Bar // missing when there is none, or when its weight is unknown
  failed: boolean
  note: string
}

export interface Entry {
  id: string
  exerciseId: string
  supersetId: string | null
  note: string
  sets: SetRecord[]
}

export interface Session extends Base {
  typeId: string
  place: string
  startedAt: string
  endedAt: string | null // null = active
  timeKnown: boolean // false when only the day is known: imported sessions, or added afterwards without times
  note: string
  entries: Entry[]
  source: 'app' | 'import'
  review: string[]
  original?: string
}

/** One exercise of a routine. It has the same links as an exercise of a session. */
export type RoutineItem = Pick<Entry, 'id' | 'exerciseId' | 'supersetId'>

/** A list of exercises to start a session from. It holds no sets: those come from last time. */
export interface Routine extends Base {
  name: string
  typeId: string
  order: number
  items: RoutineItem[]
}

/** A session the user intends to do. See src/domain/plans.ts. */
export interface Plan extends Base {
  day: string // a calendar day, "2026-12-20", so it is the same day in every time zone
  typeId: string
  items: RoutineItem[] // can be empty
  note: string
  sessionId: string | null // the session started from it. Open again if that session is deleted
}

/** What starts the rest timer: logging a set, pressing a button, or either. */
export type RestStart = 'auto' | 'manual' | 'both'

/** One record, shared by every device. It does not exist until something is changed: see src/db/settings.ts. */
export interface Settings extends Base {
  rest: number // the usual rest after a set, in seconds. 0 for no timer
  restStart?: RestStart // missing: 'auto'
}

export interface BodyWeight extends Base {
  at: string
  weight: number
  unit: Unit
}

/** The editable content of a set, before it is logged. */
export type SetDraft = Pick<SetRecord, 'parts' | 'bar' | 'failed' | 'note'>
