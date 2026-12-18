import { useState } from 'react'
import { editSet, removeSet } from '../../db/sessions'
import type { Exercise, SetDraft, SetRecord } from '../../db/types'
import { cleanDraft } from '../../domain/setRules'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { attempt, showToast } from '../../ui/toast'
import { SetForm } from './SetForm'
import { missingMessage } from './validation'

interface Props {
  sessionId: string
  entryId: string
  exercise: Exercise
  set: SetRecord
  number: number
  onClose: () => void
}

export function EditSetDialog({ sessionId, entryId, exercise, set, number, onClose }: Props) {
  const [draft, setDraft] = useState<SetDraft>(() => ({ parts: set.parts, bar: set.bar, failed: set.failed, note: set.note }))
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const missing = missingMessage(draft, exercise)
    if (missing) return setError(missing)
    await attempt(editSet(sessionId, entryId, set.id, cleanDraft(draft, exercise)))
    onClose()
  }

  const remove = async () => {
    const undo = await attempt(removeSet(sessionId, entryId, set.id))
    onClose()
    if (undo) showToast(t.entry.setDeleted(number), { undo })
  }

  return (
    <Dialog title={`${exercise.name}, ${t.entry.set(number).toLowerCase()}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <SetForm
          exercise={exercise}
          draft={draft}
          onChange={(next) => {
            setDraft(next)
            setError(null)
          }}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button button-danger" onClick={() => void remove()}>
            {t.entry.deleteSet}
          </button>
          <button type="submit" className="button button-primary">
            {t.entry.saveSet}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
