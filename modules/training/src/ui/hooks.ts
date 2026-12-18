import { useEffect, useState, useSyncExternalStore } from 'react'
import { dayOf } from '../domain/bodyWeight'

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}

/** Wide enough for a list and its details side by side. */
export const useWide = () => useMediaQuery('(min-width: 960px)')

/** True for a mouse: typing is expected, so fields may take focus without opening a screen keyboard. */
export const hasMouse = () => window.matchMedia('(pointer: fine)').matches

/** The calendar day, such as "2026-12-20". It follows midnight while the app stays open. */
export const useToday = () => dayOf(useNow(30_000).toISOString())

export function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
