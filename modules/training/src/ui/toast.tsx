import { useEffect, useRef, useSyncExternalStore } from 'react'
import { ActiveSessionError } from '../db/sessions'
import { t } from '../i18n'

type Undo = () => Promise<unknown>
interface Toast {
  id: number
  message: string
  undo?: Undo
  error?: boolean
}

let current: Toast | null = null
let counter = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function set(toast: Toast | null) {
  current = toast
  listeners.forEach((notify) => notify())
}

export function showToast(message: string, options: { undo?: Undo; error?: boolean; seconds?: number } = {}) {
  const { seconds = options.undo ? 8 : 5, ...rest } = options
  clearTimeout(timer)
  set({ id: ++counter, message, ...rest })
  timer = setTimeout(() => set(null), seconds * 1000)
}

/** Runs a change and tells the user when it could not be saved. Resolves to undefined on failure. */
export async function attempt<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work
  } catch (error) {
    console.error(error)
    showToast(error instanceof ActiveSessionError ? t.errors.sessionActive : t.errors.saveFailed, { error: true, seconds: 10 })
    return undefined
  }
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

export function Toaster() {
  const toast = useSyncExternalStore(subscribe, () => current)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // A popover is drawn above open dialogs.
    const element = ref.current
    if (!element?.showPopover) return
    if (element.matches(':popover-open')) element.hidePopover()
    if (toast) element.showPopover()
  }, [toast])

  return (
    <div ref={ref} popover="manual" className="toaster" role="status" aria-live="polite">
      {toast && (
        <div className={toast.error ? 'toast toast-error' : 'toast'} key={toast.id}>
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                const { undo } = toast
                set(null)
                if (undo) void attempt(undo())
              }}
            >
              {t.common.undo}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
