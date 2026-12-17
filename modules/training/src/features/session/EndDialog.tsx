import { useId, useState } from 'react'
import { endSession } from '../../db/sessions'
import type { Session } from '../../db/types'
import { formatDuration } from '../../domain/format'
import { durationMs, suggestEnd } from '../../domain/time'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { attempt, showToast } from '../../ui/toast'
import { clearSessionDrafts } from './drafts'
import { readTimes, TimeFields, toTimeValues } from './TimeFields'

interface Props {
  session: Session
  onClose: () => void
  onDiscard: () => void
  onEnded: () => void
}

export function EndDialog({ session, onClose, onDiscard, onEnded }: Props) {
  // The end time is the moment End was pressed, not when the summary is confirmed.
  const [suggestion] = useState(() => suggestEnd(session, new Date()))
  const original = { startedAt: session.startedAt, endedAt: suggestion.endedAt }
  const [values, setValues] = useState(() => toTimeValues(original.startedAt, original.endedAt))
  const [note, setNote] = useState(session.note)
  const id = useId()

  const done = session.entries.filter((entry) => entry.sets.length > 0)
  if (!done.length)
    return (
      <Dialog title={t.end.emptyTitle} onClose={onClose} lightDismiss>
        <p>{t.end.emptyText}</p>
        <div className="dialog-actions">
          <button type="button" className="button button-danger" onClick={onDiscard}>
            {t.end.discard}
          </button>
          <button type="button" className="button button-primary" onClick={onClose}>
            {t.end.keepGoing}
          </button>
        </div>
      </Dialog>
    )

  const times = readTimes(values, original)
  const invalid = typeof times === 'string'

  const end = async () => {
    if (invalid || times.endedAt === null) return
    const saved = await attempt(
      endSession(session.id, { startedAt: times.startedAt, endedAt: times.endedAt }, note).then(() => true),
    )
    if (!saved) return
    clearSessionDrafts(session)
    onClose()
    onEnded()
    showToast(t.session.ended)
  }

  return (
    <Dialog title={t.end.title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void end()
        }}
      >
        <dl className="figures">
          <div>
            <dt>{t.end.duration}</dt>
            <dd>{invalid ? '–' : formatDuration(durationMs(times.startedAt, times.endedAt!))}</dd>
          </div>
          <div>
            <dt>{t.end.exercises}</dt>
            <dd>{done.length}</dd>
          </div>
          <div>
            <dt>{t.end.sets}</dt>
            <dd>{done.reduce((sum, entry) => sum + entry.sets.length, 0)}</dd>
          </div>
        </dl>
        {suggestion.forgotten && <p className="notice">{t.end.forgotten}</p>}
        <TimeFields values={values} onChange={setValues} />
        {invalid && (
          <p className="error" role="alert">
            {times}
          </p>
        )}
        <div className="form-field">
          <label htmlFor={`${id}-note`}>{t.end.note}</label>
          <textarea id={`${id}-note`} rows={2} value={note} onChange={(event) => setNote(event.currentTarget.value)} />
        </div>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.end.keepGoing}
          </button>
          <button type="submit" className="button button-primary" disabled={invalid}>
            {t.end.confirm}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
