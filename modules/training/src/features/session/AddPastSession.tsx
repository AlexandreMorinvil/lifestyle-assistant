import { CalendarPlus } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { addPastSession } from '../../db/sessions'
import { NO_TYPE } from '../../domain/noType'
import { pastTimes, toLocalInput } from '../../domain/time'
import { t } from '../../i18n'
import { Chip, NumberField } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { PlaceInput } from '../../ui/PlaceInput'
import { navigate } from '../../ui/router'
import { attempt } from '../../ui/toast'

/** Writes down a session done earlier, without a timer. It also works while another session is active. */
export function AddPastSession() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="text-button add-past" onClick={() => setOpen(true)}>
        <CalendarPlus aria-hidden />
        {t.past.add}
      </button>
      {open && <PastDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function PastDialog({ onClose }: { onClose: () => void }) {
  const { typesAndNone, sessions } = useData()
  const [typeId, setTypeId] = useState(NO_TYPE.id)
  const [place, setPlace] = useState(() => sessions[0]?.place ?? '')
  const [today] = useState(() => toLocalInput(new Date().toISOString()).slice(0, 10))
  const [day, setDay] = useState(today)
  const [start, setStart] = useState('')
  const [minutes, setMinutes] = useState<number | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()

  const add = async () => {
    if (busy) return
    const times = pastTimes(day, start, minutes, new Date())
    if (typeof times === 'string') return setError(t.past.errors[times])
    setBusy(true)
    const sessionId = await attempt(addPastSession(typeId, place, times))
    setBusy(false)
    if (!sessionId) return
    onClose()
    navigate('session', sessionId)
  }

  return (
    <Dialog title={t.past.title} onClose={onClose}>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
        onChange={() => setError(null)}
      >
        <fieldset className="form-field">
          <legend>{t.details.type}</legend>
          <div className="chip-row">
            {typesAndNone
              .filter((type) => !type.archived)
              .map((type) => (
                <Chip key={type.id} on={type.id === typeId} onClick={() => setTypeId(type.id)}>
                  {type.name}
                </Chip>
              ))}
          </div>
        </fieldset>
        <div className="form-pair">
          <div className="form-field">
            <label htmlFor={`${id}-day`}>{t.past.day}</label>
            <input
              id={`${id}-day`}
              className="text-input"
              type="date"
              max={today}
              value={day}
              onChange={(event) => setDay(event.currentTarget.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor={`${id}-start`}>{t.past.start}</label>
            <input
              id={`${id}-start`}
              className="text-input"
              type="time"
              value={start}
              onChange={(event) => setStart(event.currentTarget.value)}
            />
          </div>
        </div>
        <NumberField
          label={t.past.duration}
          value={minutes}
          step={5}
          suffix={<span className="suffix">{t.set.minutes}</span>}
          onChange={(value) => {
            setMinutes(value)
            setError(null)
          }}
        />
        <p className="hint">{t.past.hint}</p>
        <PlaceInput value={place} onChange={setPlace} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {t.past.confirm}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
