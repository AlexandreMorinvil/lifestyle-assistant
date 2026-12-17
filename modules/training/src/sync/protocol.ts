import type { BodyWeight, Exercise, Plan, Routine, Session, SessionType, Settings } from '../db/types'

/**
 * What the app and the sync server say to each other. Both import this file.
 * Raise API when an older app could no longer sync correctly.
 * 2 added routines and settings, 3 body weights, 4 plans, which an older app has no place for.
 */
export const API = 4

/** The names of the app's tables, in the order records must arrive: routines, sessions and plans refer to the others. */
export const KINDS = ['settings', 'bodyWeights', 'sessionTypes', 'exercises', 'routines', 'sessions', 'plans'] as const
export type Kind = (typeof KINDS)[number]
export type AnyRecord = SessionType | Exercise | Session | Routine | Settings | BodyWeight | Plan

/**
 * edit: an ordinary change, undone deletions included.
 * add: added from a file. It never replaces something the server already has.
 * replace: deliberately puts a whole earlier state back, so what it replaces is kept.
 */
export type Mode = 'edit' | 'add' | 'replace'

export interface Change {
  kind: Kind
  id: string
  /** The server's version this change is based on. 0 when the device never saw one. */
  base: number
  changedAt: string
  mode: Mode
  record: AnyRecord | null // null = deleted
}

export interface SyncRequest {
  api: number
  device: string
  /** The server this device last synced with, or null the first time. */
  server: string | null
  since: number
  changes: Change[]
}

/** What became of one sent change. */
export interface Result {
  kind: Kind
  id: string
  version: number
  /** False when the server kept another version, which is then in `record`. */
  accepted: boolean
  /** Present when the server's record differs from what was sent. */
  record?: AnyRecord | null
  /** The server already had a record of this name: this one now goes by that id. */
  mergedInto?: string
}

export interface Row {
  kind: Kind
  id: string
  version: number
  record: AnyRecord | null
}

export interface SyncAnswer {
  server: string
  /** The server does not know this device's position, for example after its data was removed. Start again from 0. */
  reset?: true
  results: Result[]
  rows: Row[]
  next: number
  more: boolean
}

/** A version that lost against another one, kept so it can be brought back. */
export interface Replaced {
  number: number
  kind: Kind
  record: AnyRecord
  changedAt: string
  replacedAt: string
}

/** Key order does not matter, and a missing field equals an undefined one. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (typeof value !== 'object' || value === null) return value
  const fields = Object.entries(value).filter(([, field]) => field !== undefined)
  return Object.fromEntries(fields.sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, field]) => [name, stable(field)]))
}

export const identical = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b))

/** The same for the user: only the moment of the last change may differ. */
export const sameContent = (a: AnyRecord, b: AnyRecord) => identical({ ...a, updatedAt: '' }, { ...b, updatedAt: '' })
