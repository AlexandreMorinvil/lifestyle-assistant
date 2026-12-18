import { Check } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { startSession } from '../../db/sessions'
import type { Session } from '../../db/types'
import { formatAgo, formatTime } from '../../domain/format'
import { NO_TYPE } from '../../domain/noType'
import { planFor } from '../../domain/plans'
import { usableItems } from '../../domain/routines'
import { formatClock } from '../../domain/time'
import { t } from '../../i18n'
import { useNow, useToday } from '../../ui/hooks'
import { PlaceInput } from '../../ui/PlaceInput'
import { Plate } from '../../ui/Plate'
import { linkTo, navigate } from '../../ui/router'
import { attempt } from '../../ui/toast'
import { PlannedToday } from '../plan/PlannedToday'
import { AddPastSession } from '../session/AddPastSession'
import { clearSessionState } from '../session/drafts'
import { SessionRow } from '../session/SessionRow'

const RECENT = 4

export function TodayScreen() {
  const { allActive, sessions } = useData()
  const recent = sessions.filter((session) => session.endedAt !== null).slice(0, RECENT)
  return (
    <main className="page today">
      <h1>{t.nav.today}</h1>
      {!allActive.length && <PlannedToday />}
      <div className="today-columns">
        {allActive.length ? (
          <div className="active-cards">
            {allActive.length > 1 && <p className="notice">{t.today.severalActive}</p>}
            {allActive.map((session) => (
              <ActiveCard key={session.id} session={session} />
            ))}
          </div>
        ) : (
          <div>
            <StartForm />
            <AddPastSession />
          </div>
        )}
        {recent.length > 0 ? (
          <section>
            <h2>{t.today.recent}</h2>
            <div className="session-rows">
              {recent.map((session) => (
                <SessionRow key={session.id} session={session} />
              ))}
            </div>
          </section>
        ) : (
          <section>
            <h2>{t.today.recent}</h2>
            <p className="muted">Completed sessions will appear here. You can also bring in your Sports Tracker history.</p>
            <div className="button-row">
              <a className="button" href={linkTo('history')}>Open calendar</a>
              <a className="button" href={linkTo('data')}>Restore a backup</a>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

function ActiveCard({ session }: { session: Session }) {
  const { typeById } = useData()
  const now = useNow(1000)
  const type = typeById.get(session.typeId)
  return (
    <section className="active-card" aria-label={t.today.activeTitle}>
      <p>{t.today.activeTitle}</p>
      <div className="active-title">
        <Plate type={type} size={56} />
        <h2>{type?.name ?? t.errors.unknownType}</h2>
        <span className="elapsed">{formatClock(now.getTime() - Date.parse(session.startedAt))}</span>
      </div>
      <p className="muted">{[t.today.startedAt(formatTime(session.startedAt)), session.place].filter(Boolean).join(' · ')}</p>
      <a className="button button-primary button-log" href={linkTo('session', session.id)}>
        {t.today.resume}
      </a>
    </section>
  )
}

function StartForm() {
  const { types, sessions, routines, exerciseById, openPlans } = useData()
  const [typeId, setTypeId] = useState<string | null>(null)
  const [routineId, setRoutineId] = useState<string | null>(null)
  const [place, setPlace] = useState(() => sessions[0]?.place ?? '')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const now = useNow(60_000)
  const today = useToday()
  const available = types.filter((type) => !type.archived)
  const chosen = available.find((type) => type.id === typeId) ?? NO_TYPE
  const choices = routines
    .filter((routine) => routine.typeId === chosen.id)
    .map((routine) => ({ routine, items: usableItems(routine, exerciseById) }))
    .filter(({ items }) => items.length > 0)
  const picked = choices.find(({ routine }) => routine.id === routineId)

  const start = async () => {
    if (busy) return
    setBusy(true)
    const plan = planFor(openPlans, chosen.id, today)
    const sessionId = await attempt(startSession(chosen.id, place, picked?.items, plan?.id))
    setBusy(false)
    if (!sessionId) return
    clearSessionState()
    navigate('session', sessionId)
    // Asks the browser not to clear the data when space runs low. Some browsers decide silently.
    void navigator.storage?.persist?.().catch(() => undefined)
  }

  return (
    <form
      className="start-form"
      onSubmit={(event) => {
        event.preventDefault()
        void start()
      }}
    >
      <h2>{t.today.start}</h2>
      <div className="type-grid" role="group" aria-label={t.today.chooseType}>
        {available.map((type) => {
          const last = sessions.find((session) => session.typeId === type.id)
          return (
            <button
              key={type.id}
              type="button"
              className="type-tile"
              aria-pressed={type.id === typeId}
              // A second press takes the choice back, to start without a type.
              onClick={() => setTypeId(type.id === typeId ? null : type.id)}
            >
              <Plate type={type} size={56} />
              <span className="type-name">{type.name}</span>
              <span className="type-last">{last ? formatAgo(last.startedAt, now) : t.today.never}</span>
              {type.id === typeId && <Check className="type-check" aria-hidden />}
            </button>
          )
        })}
      </div>
      <p className="hint">
        {available.length ? (
          t.today.typeOptional
        ) : (
          <>
            {t.today.noTypes} <a href={linkTo('settings')}>{t.nav.settings}</a>
          </>
        )}
      </p>
      {choices.length > 0 && (
        <div className="routine-choices" role="group" aria-labelledby={`${id}-routines`}>
          <h3 id={`${id}-routines`}>{t.today.routines}</h3>
          {choices.map(({ routine, items }) => (
            <button
              key={routine.id}
              type="button"
              className="routine-choice"
              aria-pressed={routine.id === routineId}
              // A second press takes the choice back, to start without one.
              onClick={() => setRoutineId(routine.id === routineId ? null : routine.id)}
            >
              <span>
                {routine.name}
                <small>{items.map((item) => exerciseById.get(item.exerciseId)!.name).join(', ')}</small>
              </span>
              {routine.id === routineId && <Check aria-hidden />}
            </button>
          ))}
        </div>
      )}
      <PlaceInput value={place} onChange={setPlace} />
      <button type="submit" className="button button-primary button-log">
        {picked || chosen !== NO_TYPE ? t.today.startType(picked?.routine.name ?? chosen.name) : t.today.startButton}
      </button>
    </form>
  )
}
