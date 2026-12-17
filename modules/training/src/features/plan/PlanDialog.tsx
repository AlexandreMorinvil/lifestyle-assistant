import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { createPlan, deletePlan, updatePlan } from '../../db/library'
import type { Plan, RoutineItem } from '../../db/types'
import { formatDay } from '../../domain/format'
import { newId } from '../../domain/id'
import { NO_TYPE } from '../../domain/noType'
import { isDay, noonOf } from '../../domain/plans'
import { appendItems, usableItems } from '../../domain/routines'
import { t } from '../../i18n'
import { Chip } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { useToday } from '../../ui/hooks'
import { attempt, showToast } from '../../ui/toast'
import { ItemList } from '../routines/ItemList'
import { ExercisePicker } from '../session/ExercisePicker'

interface Props {
  /** Leave out to make a new one. */
  plan?: Plan
  /** The day a new one opens with. Today when left out. */
  day?: string
  onClose: () => void
  /** Called with the day it was saved for. */
  onSaved?: (day: string) => void
}

export function PlanDialog({ plan, day: firstDay, onClose, onSaved }: Props) {
  const { typesAndNone, typeById, routines, exerciseById } = useData()
  const today = useToday()
  const [typeId, setTypeId] = useState(plan?.typeId ?? null)
  const [day, setDay] = useState(plan?.day ?? firstDay ?? today)
  const [items, setItems] = useState<RoutineItem[]>(plan?.items ?? [])
  const [note, setNote] = useState(plan?.note ?? '')
  const [picking, setPicking] = useState(false)
  const [errors, setErrors] = useState<{ type?: string; day?: string }>({})
  const [busy, setBusy] = useState(false)
  const id = useId()
  const choices = routines.filter((routine) => routine.typeId === typeId && usableItems(routine, exerciseById).length > 0)

  const save = async () => {
    if (busy) return
    const found: typeof errors = {}
    if (!typeId) found.type = t.plan.typeMissing
    if (!isDay(day)) found.day = t.plan.dayMissing
    // A missed plan can be corrected without moving it.
    else if (day < today && day !== plan?.day) found.day = t.plan.dayPast
    setErrors(found)
    if (!typeId || found.day) return
    setBusy(true)
    const fields = { typeId, day, items, note: note.trim() }
    const saved = await attempt((plan ? updatePlan(plan.id, fields) : createPlan(fields)).then(() => true))
    setBusy(false)
    if (!saved) return
    onClose()
    onSaved?.(day)
    showToast(t.plan.saved(typeById.get(typeId)?.name ?? t.errors.unknownType, formatDay(noonOf(day).toISOString())))
  }

  const remove = async (current: Plan) => {
    const undo = await attempt(deletePlan(current.id))
    onClose()
    if (undo) showToast(t.plan.deleted, { undo })
  }

  return (
    <Dialog title={plan ? t.plan.editTitle : t.plan.newTitle} onClose={onClose}>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <fieldset className="form-field">
          <legend>{t.plan.type}</legend>
          <div className="chip-row">
            {typesAndNone
              .filter((type) => !type.archived || type.id === typeId)
              .map((type) => (
                <Chip
                  key={type.id}
                  on={type.id === typeId}
                  onClick={() => {
                    setTypeId(type.id)
                    setErrors({ ...errors, type: undefined })
                  }}
                >
                  {type.name}
                </Chip>
              ))}
          </div>
          {errors.type && (
            <p className="error" role="alert">
              {errors.type}
            </p>
          )}
        </fieldset>
        <div className="form-field">
          <label htmlFor={`${id}-day`}>{t.plan.day}</label>
          <input
            id={`${id}-day`}
            className="text-input"
            type="date"
            min={today}
            value={day}
            aria-invalid={Boolean(errors.day)}
            onChange={(event) => {
              setDay(event.currentTarget.value)
              setErrors({ ...errors, day: undefined })
            }}
          />
          {errors.day && (
            <p className="error" role="alert">
              {errors.day}
            </p>
          )}
        </div>
        <fieldset className="form-field">
          <legend>{t.plan.exercises}</legend>
          <ItemList items={items} onChange={setItems} empty={t.plan.empty} />
          {choices.length > 0 && (
            <div className="plan-routines" role="group" aria-label={t.plan.fromRoutine}>
              <p className="muted">{t.plan.fromRoutine}</p>
              <div className="chip-row">
                {choices.map((routine) => (
                  <button
                    key={routine.id}
                    type="button"
                    className="button button-small"
                    onClick={() => setItems(appendItems(items, usableItems(routine, exerciseById)))}
                  >
                    <Plus aria-hidden />
                    {routine.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button type="button" className="button button-wide" onClick={() => setPicking(true)}>
            <Plus aria-hidden />
            {t.session.addExercise}
          </button>
        </fieldset>
        <div className="form-field">
          <label htmlFor={`${id}-note`}>{t.plan.note}</label>
          <textarea id={`${id}-note`} rows={2} value={note} onChange={(event) => setNote(event.currentTarget.value)} />
        </div>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {t.common.save}
          </button>
        </div>
        {plan && (
          <div className="dialog-extra">
            <button type="button" className="text-button text-danger" onClick={() => void remove(plan)}>
              {t.plan.delete}
            </button>
          </div>
        )}
      </form>

      {picking && (
        <ExercisePicker
          typeId={typeId ?? NO_TYPE.id}
          used={items.map((item) => item.exerciseId)}
          usedLabel={t.plan.inPlan}
          onClose={() => setPicking(false)}
          onPick={(exerciseId) => {
            setPicking(false)
            setItems(appendItems(items, [{ id: newId(), exerciseId, supersetId: null }]))
          }}
        />
      )}
    </Dialog>
  )
}
