import { Pencil, Play } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import type { Plan } from '../../db/types'
import { usableItems } from '../../domain/routines'
import { t } from '../../i18n'
import { useToday } from '../../ui/hooks'
import { Start } from '../session/Start'
import { PlanDialog } from './PlanDialog'

/** Where this type was done last, or else where the last session was. */
export function usePlace(typeId: string): string {
  const { sessions } = useData()
  return (sessions.find((session) => session.typeId === typeId) ?? sessions[0])?.place ?? ''
}

/** Start, on its own day and when no session is running, and Edit. */
export function PlanActions({ plan, onSaved }: { plan: Plan; onSaved?: (day: string) => void }) {
  const { active, exerciseById } = useData()
  const [editing, setEditing] = useState(false)
  const today = useToday()
  const place = usePlace(plan.typeId)
  return (
    <div className="plan-actions">
      {plan.day === today && !active && (
        <Start typeId={plan.typeId} items={usableItems(plan, exerciseById)} place={place} planId={plan.id}>
          <Play aria-hidden />
          {t.plan.start}
        </Start>
      )}
      <button type="button" className="button" onClick={() => setEditing(true)}>
        <Pencil aria-hidden />
        {t.plan.edit}
      </button>
      {editing && <PlanDialog plan={plan} onClose={() => setEditing(false)} onSaved={onSaved} />}
    </div>
  )
}
