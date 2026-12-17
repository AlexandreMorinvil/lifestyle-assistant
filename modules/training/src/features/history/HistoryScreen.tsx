import { readLocal, writeLocal } from '../../ui/storage'
import { CalendarView, ViewToggle } from './CalendarView'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import type { Session } from '../../db/types'
import { formatMonth } from '../../domain/format'
import { noonOf } from '../../domain/plans'
import { t } from '../../i18n'
import { Chip, EmptyState } from '../../ui/controls'
import { linkTo, navigate, replaceRoute } from '../../ui/router'
import { AddPlan } from '../plan/AddPlan'
import { AddPastSession } from '../session/AddPastSession'
import { SessionRow } from '../session/SessionRow'

/** `sessions` is sorted, so each month is one run of neighbours. */
function groupByMonth(sessions: Session[]) {
  const months: { name: string; sessions: Session[] }[] = []
  for (const session of sessions) {
    const name = formatMonth(session.startedAt)
    if (months.at(-1)?.name !== name) months.push({ name, sessions: [] })
    months.at(-1)!.sessions.push(session)
  }
  return months
}

/** Past sessions by month. `review` shows only those the import was not sure about. */
export function HistoryScreen({ review }: { review: boolean }) {
  const { sessions, openPlans, typesAndNone } = useData()
  const [typeId, setTypeId] = useState<string | null>(null)
  const [grid, setGrid] = useState(() => readLocal('history-view') !== 'list')
  const [day, setDay] = useState<Date | null>(null)
  const used = typesAndNone.filter((type) => [...sessions, ...openPlans].some(({ typeId }) => typeId === type.id))
  const toReview = sessions.filter((session) => session.review.length > 0)
  const shown = review ? toReview : typeId ? sessions.filter((session) => session.typeId === typeId) : sessions

  const choose = (id: string | null) => {
    setTypeId(id)
    setDay(null)
    if (review) replaceRoute('history')
  }

  // The plan has to be visible, also when the calendar shows another type.
  const showPlan = (planned: string) => {
    choose(null)
    setDay(noonOf(planned))
  }

  return (
    <main className="page">
      <div className="title-row">
        <h1>{t.history.title}</h1>
        <ViewToggle
          grid={grid}
          change={(next) => {
            setGrid(next)
            writeLocal('history-view', next ? 'calendar' : 'list')
          }}
        />
      </div>
      {!review && (
        <div className="history-actions">
          <AddPastSession />
          {grid && <AddPlan onSaved={showPlan} />}
        </div>
      )}
      {(used.length > 1 || toReview.length > 0 || review) && (
        <div className="chip-row" role="group" aria-label={t.history.filter}>
          <Chip on={!review && typeId === null} onClick={() => choose(null)}>
            {t.history.all}
          </Chip>
          {used.map((type) => (
            <Chip key={type.id} on={!review && typeId === type.id} onClick={() => choose(type.id)}>
              {type.name}
            </Chip>
          ))}
          {(toReview.length > 0 || review) && (
            <Chip on={review} onClick={() => {
                setDay(null)
                navigate('history', 'review')
              }}
            >
              {t.review.filter(toReview.length)}
            </Chip>
          )}
        </div>
      )}
      {review && toReview.length > 0 && <p className="hint">{t.review.text}</p>}
      {review && !toReview.length && (
        <EmptyState>
          {t.review.allDone} <a href={linkTo('history')}>{t.history.title}</a>
        </EmptyState>
      )}
      {!sessions.length && <EmptyState title={t.history.emptyTitle}>{t.history.emptyText}</EmptyState>}
      {sessions.length > 0 && !review && !shown.length && <EmptyState>{t.history.emptyFilter}</EmptyState>}
      {grid ? (
        <CalendarView
          key={review ? 'review' : typeId || 'all'}
          sessions={shown}
          plans={review ? [] : openPlans.filter((plan) => !typeId || plan.typeId === typeId)}
          canPlan={!review}
          picked={day}
          onPick={setDay}
          onPlanned={showPlan}
        />
      ) : (
        groupByMonth(shown).map((month) => (
          <section key={month.name} className="month">
            <h2>
              {month.name} <small>{t.history.count(month.sessions.length)}</small>
            </h2>
            <div className="session-rows">
              {month.sessions.map((session) => (
                <SessionRow key={session.id} session={session} showReview={review} />
              ))}
            </div>
          </section>
        ))
      )}
    </main>
  )
}
