import { ArrowLeft } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useData } from '../../db/DataProvider'
import type { Session } from '../../db/types'
import { formatDuration } from '../../domain/format'
import { countVerdict, finishedSince, sessionWork, sinceOf, trendsOf } from '../../domain/stats'
import { durationMs } from '../../domain/time'
import { t } from '../../i18n'
import { EmptyState, Segmented } from '../../ui/controls'
import { Plate } from '../../ui/Plate'
import { linkTo } from '../../ui/router'
import { NothingInPeriod, PeriodChoice, usePeriod } from './PeriodChoice'
import { TrendList } from './TrendList'
import { ValueChart } from './ValueChart'

/** How one type of session progresses: each of its exercises, and the size of the sessions. */
export function TypeScreen({ id }: { id: string }) {
  const { sessions, typeById, exerciseById } = useData()
  const [period, setPeriod] = usePeriod()
  const type = typeById.get(id)
  const { ever, own, trends } = useMemo(() => {
    const ever = finishedSince(sessions, '').filter((session) => session.typeId === id)
    const own = finishedSince(ever, sinceOf(period, new Date()))
    return { ever, own, trends: trendsOf(own, exerciseById) }
  }, [sessions, exerciseById, id, period])

  return (
    <main className="page">
      <div className="title-row">
        <a className="icon-button" href={linkTo('progress')} aria-label={t.common.back}>
          <ArrowLeft aria-hidden />
        </a>
        {type && <Plate type={type} />}
        <h1>{type?.name ?? t.errors.unknownType}</h1>
      </div>
      {!type ? (
        <EmptyState>{t.progress.typeNotFound}</EmptyState>
      ) : !ever.length ? (
        <EmptyState>{t.progress.typeEmpty(type.name)}</EmptyState>
      ) : (
        <>
          <div className="chart-controls">
            <PeriodChoice value={period} onChange={setPeriod} />
          </div>
          {!own.length ? (
            <NothingInPeriod value={period} onChange={setPeriod} />
          ) : (
            <>
              <p className="type-summary">
                <strong>{t.progress.sessions(own.length)}</strong>
                {trends.length > 0 &&
                  ` · ${t.progress.verdicts(countVerdict(trends, 'better'), countVerdict(trends, 'same'), countVerdict(trends, 'lower'))}`}
              </p>
              <div className="progress-columns">
                <section className="trends" aria-labelledby="trends-title">
                  <h2 id="trends-title">{t.progress.exercises}</h2>
                  {trends.length ? (
                    <>
                      <p className="hint">{t.progress.trendsText}</p>
                      <TrendList trends={trends} />
                    </>
                  ) : (
                    <p className="muted">{t.progress.noSets}</p>
                  )}
                </section>
                <PerSession sessions={own} />
              </div>
            </>
          )}
        </>
      )}
    </main>
  )
}

type Shown = 'sets' | 'reps' | 'duration'

function PerSession({ sessions }: { sessions: Session[] }) {
  const { exerciseById } = useData()
  const [wanted, setWanted] = useState<Shown>('sets')
  const timed = sessions.filter((session) => session.timeKnown)
  const reps = sessionWork(sessions, exerciseById, 'reps')
  const choices: Shown[] = ['sets', ...(reps.points.length ? (['reps'] as const) : []), ...(timed.length ? (['duration'] as const) : [])]
  const shown = choices.includes(wanted) ? wanted : 'sets'
  const { points, leftSets } =
    shown === 'duration'
      ? {
          points: timed.toReversed().map((session) => ({
            session,
            value: Math.round(durationMs(session.startedAt, session.endedAt!) / 60_000),
          })),
          leftSets: 0,
        }
      : shown === 'reps'
        ? reps
        : sessionWork(sessions, exerciseById, 'sets')
  const describe = { sets: t.progress.setCount, reps: t.progress.repCount, duration: (minutes: number) => formatDuration(minutes * 60_000) }
  return (
    <section className="training" aria-labelledby="per-session-title">
      <h2 id="per-session-title">{t.progress.perSession}</h2>
      {choices.length > 1 && (
        <div className="chart-controls">
          <Segmented
            label={t.progress.chartShows}
            value={shown}
            options={choices.map((value) => ({ value, label: t.progress.work[value] }))}
            onChange={setWanted}
          />
        </div>
      )}
      <ValueChart
        points={points.map(({ session, value }) => ({ key: session.id, at: session.startedAt, value }))}
        name={`${t.progress.perSession}: ${t.progress.work[shown]}`}
        axis={t.progress.workAxis[shown]}
        scale="reps"
        describe={describe[shown]}
        sessions
      >
        {points.length === 1 && <p className="hint">{t.progress.onePoint}</p>}
        {leftSets > 0 && <p className="hint">{t.progress.leftSets.reps(leftSets)}</p>}
        {shown === 'duration' && timed.length < sessions.length && (
          <p className="hint">{t.progress.untimed(sessions.length - timed.length)}</p>
        )}
      </ValueChart>
    </section>
  )
}
