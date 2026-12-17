import { useSyncExternalStore } from 'react'
import type { ManualRest } from '../../domain/rest'
import { readLocal, writeLocal } from '../../ui/storage'

/** Seconds added or removed by one press. */
export const REST_STEP = 15

/** What the user changed about one rest, on this device only. The rest itself comes from the last set. */
interface Adjusted {
  setId: string
  extra: number // seconds
  closed: boolean
}

const KEY = 'rest'
let current = readLocal<Adjusted>(KEY)

const MANUAL_KEY = 'rest-manual'
let manual = readLocal<ManualRest>(MANUAL_KEY)

const listeners = new Set<() => void>()

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}

/** Nothing for the rest after any other set: each one starts from its usual length. */
export function useAdjusted(setId: string | undefined): Adjusted | undefined {
  const adjusted = useSyncExternalStore(subscribe, () => current)
  return adjusted?.setId === setId ? adjusted : undefined
}

export function adjustRest(next: Adjusted) {
  current = next
  writeLocal(KEY, next)
  listeners.forEach((notify) => notify())
}

/** The last rest started with the button, on this device only. */
export const useManualRest = () => useSyncExternalStore(subscribe, () => manual)

export function saveManualRest(next: ManualRest) {
  manual = next
  writeLocal(MANUAL_KEY, next)
  listeners.forEach((notify) => notify())
}
