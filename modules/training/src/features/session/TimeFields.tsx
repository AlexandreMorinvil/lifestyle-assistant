import { useId } from 'react'
import type { Session } from '../../db/types'
import { checkTimes, fromLocalInput, toLocalInput } from '../../domain/time'
import { t } from '../../i18n'

/** Values of the two date fields, as text while they are being edited. */
export interface TimeValues {
  start: string
  end: string | null // null while the session is active
}

export const toTimeValues = (startedAt: string, endedAt: string | null): TimeValues => ({
  start: toLocalInput(startedAt),
  end: endedAt === null ? null : toLocalInput(endedAt),
})

type Times = Pick<Session, 'startedAt' | 'endedAt'>

/** Returns the edited times, or a message when they cannot be used. */
export function readTimes(values: TimeValues, original: Times): Times | string {
  const startedAt = fromLocalInput(values.start, original.startedAt)
  if (!startedAt) return t.end.incomplete
  if (values.end === null) return { startedAt, endedAt: null }
  const endedAt = fromLocalInput(values.end, original.endedAt ?? original.startedAt)
  if (!endedAt) return t.end.incomplete
  const checked = checkTimes(startedAt, endedAt)
  return checked.ok ? { startedAt, endedAt: checked.endedAt } : t.end.invalid
}

interface Props {
  values: TimeValues
  onChange: (values: TimeValues) => void
}

export function TimeFields({ values, onChange }: Props) {
  const id = useId()
  return (
    <div className="form-pair">
      <div className="form-field">
        <label htmlFor={`${id}-start`}>{t.end.start}</label>
        <input
          id={`${id}-start`}
          className="text-input"
          type="datetime-local"
          value={values.start}
          onChange={(event) => onChange({ ...values, start: event.currentTarget.value })}
        />
      </div>
      {values.end !== null && (
        <div className="form-field">
          <label htmlFor={`${id}-end`}>{t.end.end}</label>
          <input
            id={`${id}-end`}
            className="text-input"
            type="datetime-local"
            value={values.end}
            onChange={(event) => onChange({ ...values, end: event.currentTarget.value })}
          />
        </div>
      )}
    </div>
  )
}
