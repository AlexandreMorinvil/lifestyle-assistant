import { Zap } from 'lucide-react'
import { useData } from '../../db/DataProvider'
import type { Plan } from '../../db/types'
import { usableItems } from '../../domain/routines'
import { t } from '../../i18n'
import { useToday } from '../../ui/hooks'
import { PlanActions, usePlace } from './PlanActions'

/** What was planned for today and not started yet. Nothing at all on a day without a plan. */
export function PlannedToday() {
  const { openPlans } = useData()
  const today = useToday()
  const plans = openPlans.filter((plan) => plan.day === today)
  if (!plans.length) return null
  return (
    <div className="planned-today">
      {plans.map((plan) => (
        <PlannedCard key={plan.id} plan={plan} />
      ))}
    </div>
  )
}

function PlannedCard({ plan }: { plan: Plan }) {
  const { typeById, exerciseById } = useData()
  const name = typeById.get(plan.typeId)?.name ?? t.errors.unknownType
  const place = usePlace(plan.typeId)
  const exercises = usableItems(plan, exerciseById).map((item) => exerciseById.get(item.exerciseId)!.name)
  return (
    <section className="quick-start" aria-label={`${t.plan.today}: ${name}`}>
      <div className="eyebrow">
        <Zap aria-hidden />
        {t.plan.today}
      </div>
      <h2>{name}</h2>
      {exercises.length > 0 && <p>{exercises.join(', ')}</p>}
      {plan.note && <p className="plan-note">{plan.note}</p>}
      {place && <p>{place}</p>}
      <PlanActions plan={plan} />
    </section>
  )
}
