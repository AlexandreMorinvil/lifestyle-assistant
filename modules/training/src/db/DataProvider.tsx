import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { trainingWeightAt, sortBodyWeights, type BodyWeightAt, type Weights } from '../domain/bodyWeight'
import { NO_TYPE } from '../domain/noType'
import { openPlans, sortPlans } from '../domain/plans'
import { db } from './db'
import { withDefaults, type SettingValues } from './settings'
import type { BodyWeight, Exercise, Plan, Routine, Session, SessionType } from './types'

export interface Data {
  types: SessionType[] // in the user's order
  typesAndNone: SessionType[] // the same, then "No type"
  exercises: Exercise[] // in order of creation
  sessions: Session[] // newest first
  routines: Routine[] // in the user's order
  plans: Plan[] // the earliest day first
  openPlans: Plan[] // those without a session yet, also the missed ones
  settings: SettingValues
  bodyWeights: BodyWeight[] // oldest first
  bodyWeightAt: BodyWeightAt
  /** The newest one. Two devices can each have started a session without a connection. */
  active: Session | undefined
  allActive: Session[]
  typeById: Map<string, SessionType> // with "No type"
  exerciseById: Map<string, Exercise>
}

const DataContext = createContext<Data | null>(null)

const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((item) => [item.id, item]))

/**
 * Keeps all data in memory and up to date with the database, in every open tab.
 * Years of sessions are only a few megabytes, and prefill needs the whole history.
 */
export function DataProvider({ children, fallback, weights }: { children: ReactNode; fallback: ReactNode; weights: Weights }) {
  const types = useLiveQuery(() => db.sessionTypes.toArray())
  const exercises = useLiveQuery(() => db.exercises.toArray())
  const sessions = useLiveQuery(() => db.sessions.orderBy('startedAt').reverse().toArray())
  const routines = useLiveQuery(() => db.routines.toArray())
  const plans = useLiveQuery(() => db.plans.toArray())
  const settings = useLiveQuery(() => db.settings.toArray())
  const bodyWeights = useLiveQuery(() => db.bodyWeights.toArray())

  const data = useMemo<Data | null>(() => {
    if (!types || !exercises || !sessions || !routines || !plans || !settings || !bodyWeights) return null
    const allActive = sessions.filter((session) => session.endedAt === null)
    const ordered = types.sort((a, b) => a.order - b.order)
    const sortedPlans = sortPlans(plans)
    const typesAndNone = [...ordered, NO_TYPE]
    return {
      types: ordered,
      typesAndNone,
      exercises: exercises.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      sessions,
      // Two made at the same moment on two devices can have the same place.
      routines: routines.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)),
      plans: sortedPlans,
      openPlans: openPlans(sortedPlans, sessions),
      settings: withDefaults(settings[0]),
      bodyWeights: sortBodyWeights(bodyWeights),
      bodyWeightAt: trainingWeightAt(weights, bodyWeights),
      active: allActive[0],
      allActive,
      typeById: byId(typesAndNone),
      exerciseById: byId(exercises),
    }
  }, [types, exercises, sessions, routines, plans, settings, bodyWeights, weights])

  return data ? <DataContext value={data}>{children}</DataContext> : fallback
}

export function useData(): Data {
  const data = useContext(DataContext)
  if (!data) throw new Error('useData needs a DataProvider')
  return data
}
