import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { createRoutine, deleteRoutine, updateRoutine } from '../../db/library'
import type { Routine, RoutineItem, Session } from '../../db/types'
import { newId } from '../../domain/id'
import { NO_TYPE } from '../../domain/noType'
import { suggestName, toItems } from '../../domain/routines'
import { normalize } from '../../domain/search'
import { t } from '../../i18n'
import { Chip } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { attempt, showToast } from '../../ui/toast'
import { ExercisePicker } from '../session/ExercisePicker'
import { ItemList } from './ItemList'

interface Props {
  /** Leave out to create a new one. */
  routine?: Routine
  /** The session a new one is made from. */
  from?: Session
  onClose: () => void
}

/** What a finished session did, or everything that was added to one in progress. */
const itemsOf = ({ entries, endedAt }: Session) => toItems(endedAt === null ? entries : entries.filter((entry) => entry.sets.length > 0))

export function RoutineDialog({ routine, from, onClose }: Props) {
  const { types, typesAndNone, routines, typeById } = useData()
  const [typeId, setTypeId] = useState(() => (routine ?? from)?.typeId ?? types.find((type) => !type.archived)?.id ?? '')
  const [typed, setTyped] = useState(routine?.name)
  const [items, setItems] = useState<RoutineItem[]>(() => routine?.items ?? (from ? itemsOf(from) : []))
  const [picking, setPicking] = useState(false)
  const [errors, setErrors] = useState<{ name?: string; items?: string }>({})
  const id = useId()
  // Follows the session type until another name is typed. Without a type there is nothing to suggest.
  const typeName = typeId === NO_TYPE.id ? undefined : typeById.get(typeId)?.name
  const name = typed ?? (typeName ? suggestName(typeName, routines) : '')

  const change = (next: RoutineItem[]) => {
    setItems(next)
    setErrors({})
  }

  const save = async () => {
    const trimmed = name.trim()
    const found: typeof errors = {}
    if (!trimmed) found.name = t.exerciseForm.nameMissing
    else if (routines.some((other) => other.id !== routine?.id && normalize(other.name) === normalize(trimmed)))
      found.name = t.routines.nameTaken
    if (!items.length) found.items = t.routines.missing
    if (Object.keys(found).length) return setErrors(found)
    const fields = { name: trimmed, typeId, items }
    const saved = await attempt((routine ? updateRoutine(routine.id, fields) : createRoutine(fields)).then(() => true))
    onClose()
    if (saved) showToast(t.routines.saved(trimmed))
  }

  const remove = async (current: Routine) => {
    const undo = await attempt(deleteRoutine(current.id))
    onClose()
    if (undo) showToast(t.routines.deleted(current.name), { undo })
  }

  return (
    <Dialog title={routine ? t.routines.editTitle : t.routines.newTitle} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="form-field">
          <label htmlFor={`${id}-name`}>{t.routines.name}</label>
          <input
            id={`${id}-name`}
            className="text-input"
            autoComplete="off"
            value={name}
            aria-invalid={Boolean(errors.name)}
            onChange={(event) => {
              setTyped(event.currentTarget.value)
              setErrors({})
            }}
          />
          {errors.name && (
            <p className="error" role="alert">
              {errors.name}
            </p>
          )}
        </div>
        <fieldset className="form-field">
          <legend>{t.routines.type}</legend>
          <div className="chip-row">
            {typesAndNone
              .filter((type) => !type.archived || type.id === typeId)
              .map((type) => (
                <Chip key={type.id} on={type.id === typeId} onClick={() => setTypeId(type.id)}>
                  {type.name}
                </Chip>
              ))}
          </div>
        </fieldset>
        <fieldset className="form-field">
          <legend>{t.routines.exercises}</legend>
          <ItemList items={items} onChange={change} empty={t.routines.empty} />
          <button type="button" className="button button-wide" onClick={() => setPicking(true)}>
            <Plus aria-hidden />
            {t.session.addExercise}
          </button>
          {errors.items && (
            <p className="error" role="alert">
              {errors.items}
            </p>
          )}
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary">
            {t.common.save}
          </button>
        </div>
        {routine && (
          <div className="dialog-extra">
            <button type="button" className="text-button text-danger" onClick={() => void remove(routine)}>
              {t.routines.delete}
            </button>
          </div>
        )}
      </form>

      {picking && (
        <ExercisePicker
          typeId={typeId}
          used={items.map((item) => item.exerciseId)}
          usedLabel={t.routines.inRoutine}
          onClose={() => setPicking(false)}
          onPick={(exerciseId) => {
            setPicking(false)
            if (items.some((item) => item.exerciseId === exerciseId)) return
            change([...items, { id: newId(), exerciseId, supersetId: null }])
          }}
        />
      )}
    </Dialog>
  )
}
