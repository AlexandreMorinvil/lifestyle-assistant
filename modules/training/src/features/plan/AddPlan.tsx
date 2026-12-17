import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { t } from '../../i18n'
import { PlanDialog } from './PlanDialog'

interface Props {
  /** The day to open with. Today when left out. */
  day?: string
  className?: string
  onSaved: (day: string) => void
}

export function AddPlan({ day, className = 'text-button add-past', onSaved }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <CalendarClock aria-hidden />
        {t.plan.add}
      </button>
      {open && <PlanDialog day={day} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  )
}
