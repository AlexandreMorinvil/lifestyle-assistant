import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { syncOnce } from './engine'
import { remote, UnreachableError, VersionError } from './remote'

/**
 * waiting: not tried yet. unreachable: the server does not answer, which is normal away from the computer.
 * outdated: this app is too old for the server. ahead: the server is too old for this app.
 */
export type SyncStatus = 'waiting' | 'syncing' | 'synced' | 'unreachable' | 'outdated' | 'ahead' | 'failed'

const REGULARLY = 5_000
const AFTER_CHANGE = 400

let status: SyncStatus = 'waiting'
const listeners = new Set<() => void>()

function setStatus(next: SyncStatus) {
  if (next === status) return
  status = next
  listeners.forEach((notify) => notify())
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}

export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status)

/** One tab at a time, so two tabs never send the same change twice. */
const inTurn = (work: () => Promise<void>): Promise<void> =>
  navigator.locks ? navigator.locks.request('lifestyle-training-sync', work).then(() => undefined) : work()

let running: Promise<void> | null = null
let again = false

/** Never throws: the result is the status. A call during a sync makes it run once more. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = run().finally(() => {
    running = null
  })
  return running
}

async function run() {
  do {
    again = false
    try {
      await inTurn(() => syncOnce(db, remote))
      setStatus('synced')
    } catch (error) {
      if (error instanceof UnreachableError) setStatus('unreachable')
      else if (error instanceof VersionError) setStatus(error.appIsOlder ? 'outdated' : 'ahead')
      else {
        console.error(error)
        setStatus('failed')
      }
      return
    }
  } while (again)
}

/** The button: shows that something happens, unlike the regular syncs in the background. */
export async function syncFromButton() {
  setStatus('syncing')
  await syncNow()
}

/**
 * Syncs on opening, after each change, on returning to the app, and regularly while it is visible.
 * Whether the server answers is the only test: the browser's own "online" says nothing about it.
 */
export function startSync(isOpen: () => boolean) {
  void syncNow()
  let timer: ReturnType<typeof setTimeout> | undefined
  liveQuery(() => db.outbox.toArray()).subscribe({
    next: (pending) => {
      clearTimeout(timer)
      if (pending.length) timer = setTimeout(() => void syncNow(), AFTER_CHANGE)
    },
    // The screens report a storage problem themselves.
    error: () => undefined,
  })
  const whenVisible = () => {
    if (document.visibilityState === 'visible') void syncNow()
  }
  document.addEventListener('visibilitychange', whenVisible)
  window.addEventListener('focus', whenVisible)
  window.addEventListener('online', whenVisible)
  setInterval(() => { if (isOpen()) whenVisible() }, REGULARLY)
}
