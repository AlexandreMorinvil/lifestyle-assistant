import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import { setEntries } from '../../db/sessions'
import type { Entry, Session } from '../../db/types'
import { setSuperset } from '../../domain/entries'
import { newId } from '../../domain/id'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { attempt } from '../../ui/toast'

interface Props {
  session: Session
  entry: Entry
  name: string
  onClose: () => void
  onAddOther: () => void
}

export function SupersetDialog({ session, entry, name, onClose, onAddOther }: Props) {
  const { exerciseById } = useData()
  const others = session.entries.filter((other) => other.id !== entry.id)
  const [linked, setLinked] = useState(() =>
    others.filter((other) => entry.supersetId && other.supersetId === entry.supersetId).map((other) => other.id),
  )

  const link = (ids: string[]) => {
    setLinked(ids)
    void attempt(setEntries(session.id, (entries) => setSuperset(entries, entry.id, ids, newId())))
  }

  return (
    <Dialog title={t.superset.title(name)} onClose={onClose} lightDismiss>
      <p className="hint">{t.superset.text}</p>
      {others.length ? (
        <ul className="check-list">
          {others.map((other) => (
            <li key={other.id}>
              <label>
                <input
                  type="checkbox"
                  checked={linked.includes(other.id)}
                  onChange={(event) =>
                    link(event.currentTarget.checked ? [...linked, other.id] : linked.filter((id) => id !== other.id))
                  }
                />
                {exerciseById.get(other.exerciseId)?.name ?? t.errors.unknownExercise}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t.superset.empty}</p>
      )}
      <button
        type="button"
        className="button button-wide"
        onClick={() => {
          onClose()
          onAddOther()
        }}
      >
        <Plus aria-hidden />
        {t.superset.addOther}
      </button>
      <div className="dialog-actions">
        {linked.length > 0 && (
          <button
            type="button"
            className="button button-danger"
            onClick={() => {
              link([])
              onClose()
            }}
          >
            {t.superset.break}
          </button>
        )}
        <button type="button" className="button button-primary" onClick={onClose}>
          {t.session.reorderDone}
        </button>
      </div>
    </Dialog>
  )
}
