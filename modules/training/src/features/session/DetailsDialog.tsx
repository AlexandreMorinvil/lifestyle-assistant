import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { reopenSession, updateSession } from '../../db/sessions'
import type { Session } from '../../db/types'
import { t } from '../../i18n'
import { Chip } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { PlaceInput } from '../../ui/PlaceInput'
import { attempt, showToast } from '../../ui/toast'
import { readTimes, TimeFields, toTimeValues } from './TimeFields'

interface Props {
  session: Session
  onClose: () => void
  onDelete: () => void
}

export function DetailsDialog({ session, onClose, onDelete }: Props) {
  const { typesAndNone, active } = useData()
  const [original] = useState(session)
  const [typeId, setTypeId] = useState(session.typeId)
  const [place, setPlace] = useState(session.place)
  const [note, setNote] = useState(session.note)
  const [values, setValues] = useState(() => toTimeValues(session.startedAt, session.endedAt))
  const id = useId()
  // Only the date of an imported session is known: changing the start moves the end with it.
  const [initial] = useState(values)
  const endFollows = !original.timeKnown && original.endedAt !== null && values.end === initial.end
  const times = readTimes(endFollows ? { ...values, end: values.start } : values, original)
  const invalid = typeof times === 'string'

  const save = async () => {
    if (invalid) return
    await attempt(
      updateSession(session.id, (stored) => {
        stored.typeId = typeId
        stored.place = place.trim()
        stored.note = note.trim()
        if (times.startedAt !== original.startedAt) {
          stored.startedAt = times.startedAt
          if (!endFollows) stored.timeKnown = true
        }
        // An active session has no end to edit here, even if another tab ended it meanwhile.
        if (times.endedAt !== null && times.endedAt !== original.endedAt) {
          stored.endedAt = times.endedAt
          if (!endFollows) stored.timeKnown = true
        }
      }),
    )
    onClose()
  }

  const reopen = async () => {
    const done = await attempt(reopenSession(session.id).then(() => true))
    onClose()
    if (done) showToast(t.session.reopened)
  }

  return (
    <Dialog title={t.details.title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <fieldset className="form-field">
          <legend>{t.details.type}</legend>
          <div className="chip-row">
            {typesAndNone
              .filter((type) => !type.archived || type.id === session.typeId)
              .map((type) => (
                <Chip key={type.id} on={type.id === typeId} onClick={() => setTypeId(type.id)}>
                  {type.name}
                </Chip>
              ))}
          </div>
        </fieldset>
        <PlaceInput value={place} onChange={setPlace} />
        <TimeFields values={values} onChange={setValues} />
        {!session.timeKnown && <p className="hint">{t.end.unknown}</p>}
        {invalid && (
          <p className="error" role="alert">
            {times}
          </p>
        )}
        <div className="form-field">
          <label htmlFor={`${id}-note`}>{t.details.note}</label>
          <textarea id={`${id}-note`} rows={2} value={note} onChange={(event) => setNote(event.currentTarget.value)} />
        </div>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={invalid}>
            {t.common.save}
          </button>
        </div>
        <div className="dialog-extra">
          {session.endedAt !== null && session.timeKnown && !active && (
            <button type="button" className="text-button" onClick={() => void reopen()}>
              {t.session.reopen}
            </button>
          )}
          <button type="button" className="text-button text-danger" onClick={onDelete}>
            {t.session.delete}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
