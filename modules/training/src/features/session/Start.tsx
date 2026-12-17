import { useState, type ReactNode } from 'react'
import { useData } from '../../db/DataProvider'
import { startSession } from '../../db/sessions'
import type { RoutineItem } from '../../db/types'
import { planFor } from '../../domain/plans'
import { useToday } from '../../ui/hooks'
import { navigate } from '../../ui/router'
import { attempt } from '../../ui/toast'
import { clearSessionState } from './drafts'

interface Props {
  typeId: string
  items: RoutineItem[]
  place: string
  /** The plan this session carries out. Left out, it is one of the same type for today, if any. */
  planId?: string
  children: ReactNode
}

/** Starts a session in one press, and opens it. */
export function Start({ typeId, items, place, planId, children }: Props) {
  const { openPlans } = useData()
  const today = useToday()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    const id = await attempt(startSession(typeId, place, items, planId ?? planFor(openPlans, typeId, today)?.id))
    setBusy(false)
    if (!id) return
    clearSessionState()
    navigate('session', id)
  }
  return (
    <button type="button" className="button button-primary" disabled={busy} onClick={() => void run()}>
      {children}
    </button>
  )
}
