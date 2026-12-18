import { useRef } from 'react'
import { CalendarDays, List, ChevronLeft, ChevronRight, ArrowUpRight, Repeat2 } from 'lucide-react'
import type { Plan, Session } from '../../db/types'
import { useData } from '../../db/DataProvider'
import { formatDay, formatDuration, formatSet } from '../../domain/format'
import { dayOf as dayText } from '../../domain/bodyWeight'
import { noonOf } from '../../domain/plans'
import { usableItems } from '../../domain/routines'
import { durationMs } from '../../domain/time'
import { t } from '../../i18n'
import { plateColor } from '../../ui/Plate'
import { useToday } from '../../ui/hooks'
import { linkTo } from '../../ui/router'
import { AddPlan } from '../plan/AddPlan'
import { PlanActions } from '../plan/PlanActions'
import { Start } from '../session/Start'

export function ViewToggle({ grid, change }: { grid: boolean; change: (b: boolean) => void }) {
  return (
    <div className="segmented view-toggle">
      <button aria-pressed={grid} onClick={() => change(true)} aria-label="Calendar">
        <CalendarDays />
      </button>
      <button aria-pressed={!grid} onClick={() => change(false)} aria-label="Monthly list">
        <List />
      </button>
    </div>
  )
}
const dayOf = (s: Session) => new Date(s.startedAt)
const MONTHS_AHEAD = 12

interface Props {
  sessions: Session[]
  /** Those without a session yet. */
  plans: Plan[]
  canPlan: boolean
  /** The chosen day. null: the day of the latest session. */
  picked: Date | null
  onPick: (day: Date | null) => void
  onPlanned: (day: string) => void
}

/** What was done, and what is planned. */
export function CalendarView({ sessions, plans, canPlan, picked, onPick: setFocus, onPlanned }: Props) {
  const dayList = useRef<HTMLElement>(null)
  const { typeById, exerciseById, active } = useData()
  const newest = sessions[0] ? dayOf(sessions[0]) : new Date()
  const today = useToday()
  const focus = picked ?? newest
  const first = new Date(focus.getFullYear(), focus.getMonth(), 1)
  const at = (month: number, d = 1) => new Date(first.getFullYear(), first.getMonth() + month, d)
  const start = (first.getDay() + 6) % 7,
    end = at(1, 0).getDate()
  const subset = sessions.filter((s) => dayOf(s) >= first && dayOf(s) < at(1))
  const matching = (d: number) => subset.filter((s) => dayOf(s).getDate() === d)
  const selected = matching(focus.getDate())
  const textOf = (date: Date) => dayText(date.toISOString())
  const plansOn = (date: Date) => plans.filter(({ day }) => day === textOf(date))
  const nameOf = (typeId: string) => typeById.get(typeId)?.name ?? t.errors.unknownType
  const focusDay = textOf(focus)
  const focusPlans = plansOn(focus)
  const canPlanFocus = canPlan && focusDay >= today
  const now = noonOf(today)
  const oldest = Math.min(now.getTime(), ...sessions.slice(-1).map((s) => dayOf(s).getTime()), ...plans.slice(0, 1).map(({ day }) => noonOf(day).getTime()))
  const selectDay = (d: number) => {
    setFocus(at(0, d))
    const date = at(0, d)
    if (innerWidth < 960 && (matching(d).length || plansOn(date).length || (canPlan && textOf(date) >= today)))
      requestAnimationFrame(() => dayList.current?.scrollIntoView({ block: 'start' }))
  }
  const jump = (n: number) => {
    const recent = sessions.find((s) => dayOf(s) >= at(n) && dayOf(s) < at(n + 1))
    const isThisMonth = now >= at(n) && now < at(n + 1)
    setFocus(recent ? dayOf(recent) : isThisMonth ? now : at(n))
  }
  const total = subset.reduce((v, s) => v + (s.endedAt && s.timeKnown ? durationMs(s.startedAt, s.endedAt) : 0), 0)
  if (!sessions.length && !canPlan) return null
  return (
    <div className="calendar-layout">
      <section className="calendar panel2">
        <div className="month-heading">
          <button
            aria-label="Previous month"
            className="icon-button"
            disabled={first.getTime() <= oldest}
            onClick={() => jump(-1)}
          >
            <ChevronLeft />
          </button>
          <h2>{first.toLocaleDateString('en', { month: 'long', year: 'numeric' })}</h2>
          <button
            aria-label="Next month"
            className="icon-button"
            disabled={canPlan ? at(1) > new Date(now.getFullYear(), now.getMonth() + MONTHS_AHEAD, 1) : at(1) > newest}
            onClick={() => jump(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="calendar-grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: Math.ceil((end + start) / 7) * 7 }, (_, i) => {
            const d = i - start + 1
            const matched = matching(d)
            if (d < 1 || d > end)
              return (
                <span key={i} className="outside">
                  {at(0, d).getDate()}
                </span>
              )
            const date = at(0, d)
            const planned = plansOn(date)
            const missed = textOf(date) < today
            return (
              <button
                key={i}
                aria-pressed={focus.getDate() === d}
                aria-current={textOf(date) === today ? 'date' : undefined}
                aria-label={[
                  formatDay(date.toISOString()) + (matched.length ? ' ' + matched.map((s) => typeById.get(s.typeId)?.name).join(', ') : ''),
                  ...planned.map((plan) => t.plan.cell(nameOf(plan.typeId), missed)),
                ].join(' ')}
                onClick={() => selectDay(d)}
              >
                <b>{d}</b>
                {matched.map((s) => (
                  <span key={s.id} style={{ '--tone': plateColor(typeById.get(s.typeId)) } as React.CSSProperties}>
                    {typeById.get(s.typeId)?.name}
                  </span>
                ))}
                {planned.map((plan) => (
                  <span
                    key={plan.id}
                    className={missed ? 'planned missed' : 'planned'}
                    style={{ '--tone': plateColor(typeById.get(plan.typeId)) } as React.CSSProperties}
                  >
                    {nameOf(plan.typeId)}
                  </span>
                ))}
              </button>
            )
          })}
        </div>
        <div className="month-foot">
          {subset.length} sessions · {formatDuration(total)} recorded
          <span className="month-jumps">
            {canPlan && (
              <button className="text-button" onClick={() => setFocus(now)}>
                {t.plan.goToToday}
              </button>
            )}
            {sessions.length > 0 && (
              <button className="text-button" onClick={() => setFocus(null)}>
                Latest
              </button>
            )}
          </span>
        </div>
      </section>
      <aside ref={dayList} className="day-list">
        {!selected.length && !focusPlans.length && (
          <section className="panel2">
            <h2>{formatDay(focus.toISOString())}</h2>
            <p className="muted">{canPlanFocus ? t.plan.nothing : 'No sessions on this date.'}</p>
          </section>
        )}
        {selected.map((s) => {
          const type = typeById.get(s.typeId)
          return (
            <section key={s.id} className="panel2 day-record">
              <small className="eyebrow">{focus.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
              <a href={linkTo('session', s.id)} className="day-heading">
                <h2>{type?.name}</h2>
                <ArrowUpRight />
              </a>
              <p className="muted">
                {[s.place, s.endedAt ? (s.timeKnown ? formatDuration(durationMs(s.startedAt, s.endedAt)) : t.session.durationUnknown) : 'In progress']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {s.review.length > 0 && (
                <a className="notice" href={linkTo('session', s.id)}>
                  {s.review.join(' ')}
                </a>
              )}
              {s.entries.map((e) => {
                const ex = exerciseById.get(e.exerciseId)
                return (
                  ex && (
                    <a className="day-entry" key={e.id} href={linkTo('exercises', e.exerciseId)}>
                      {ex.name}
                      <small>{e.sets.map((set) => formatSet(set, ex)).join(' / ')}</small>
                    </a>
                  )
                )
              })}
              <a className="button" href={linkTo('session', s.id)}>
                Open session
                <ArrowUpRight />
              </a>
              {!active && s.endedAt && type && !type.archived && usableItems({ items: s.entries }, exerciseById).length > 0 && (
                <Start typeId={s.typeId} items={usableItems({ items: s.entries }, exerciseById)} place={s.place}>
                  <Repeat2 />
                  Repeat workout
                </Start>
              )}
            </section>
          )
        })}
        {focusPlans.map((plan) => (
          <section key={plan.id} className="panel2 day-record day-plan">
            <small className="eyebrow">
              {focusDay < today ? t.plan.missed : t.plan.planned} · {formatDay(focus.toISOString())}
            </small>
            <h2>{nameOf(plan.typeId)}</h2>
            {plan.note && <p className="plan-note">{plan.note}</p>}
            {plan.items.map((item) => (
              <a className="day-entry" key={item.id} href={linkTo('exercises', item.exerciseId)}>
                {exerciseById.get(item.exerciseId)?.name ?? t.errors.unknownExercise}
              </a>
            ))}
            <PlanActions plan={plan} onSaved={onPlanned} />
          </section>
        ))}
        {canPlanFocus && <AddPlan key={focusDay} day={focusDay} className="button button-wide" onSaved={onPlanned} />}
      </aside>
    </div>
  )
}
