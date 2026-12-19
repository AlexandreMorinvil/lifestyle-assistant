import { Records } from './Overview'
import { useMemo, useState } from 'react'
import { CalendarDays, Trophy, TrendingUp, TrendingDown, Minus, ArrowUpRight, ArrowRight, Dumbbell } from 'lucide-react'
import { useData } from '../../db/DataProvider'
import { formatAgo } from '../../domain/format'
import { newBests, finishedSince, trendsOf, sinceOf } from '../../domain/stats'
import { useNow } from '../../ui/hooks'
import { linkTo } from '../../ui/router'
import { Dialog } from '../../ui/Dialog'
import { Training } from './Training'
import { BodyWeightSection } from './BodyWeight'
import { PeriodChoice, usePeriod, NothingInPeriod } from './PeriodChoice'
import { TrendList } from './TrendList'
import { SessionRow } from '../session/SessionRow'
import { neglectedExercises } from '../../domain/training'
import { t } from '../../i18n'

const metrics = [
  ['Sessions', CalendarDays],
  ['New bests', Trophy],
  ['Improved', TrendingUp],
  ['Unchanged', Minus],
  ['Lower', TrendingDown],
] as const
const verdicts = ['better', 'same', 'lower']

export function ProgressScreen() {
  const { sessions, exerciseById } = useData()
  const now = useNow(60_000)
  const [period, setPeriod] = usePeriod()
  const [detail, show] = useState<number | null>(null)

  const since = sinceOf(period, now)
  const all = useMemo(() => newBests(sessions, exerciseById).filter((b) => b.session.endedAt !== null), [sessions, exerciseById])
  const { own, records, trends } = useMemo(() => {
    const own = finishedSince(sessions, since)
    return { own, records: all.filter((b) => b.session.startedAt >= since), trends: trendsOf(own, exerciseById) }
  }, [sessions, exerciseById, since, all])
  if (!sessions.some((s) => s.endedAt !== null))
    return (
      <main className="page dashboard">
        <h1>{t.progress.title}</h1>
        <p>{t.progress.noTraining}</p>
        <BodyWeightSection />
      </main>
    )
  const subset = (index: number) => trends.filter((t) => t.verdict === verdicts[index - 2])
  const exercise = own.flatMap((s) => s.entries).find((e) => e.sets.length && exerciseById.has(e.exerciseId))
  const bests = (
    <section className="best-board" aria-label="Latest bests">
      <div className="block-head">
        <h2>Latest bests</h2>
        <button className="text-button" onClick={() => show(1)}>
          View all <ArrowRight />
        </button>
      </div>
      <Records items={records} />
    </section>
  )
  return (
    <main className="page dashboard">
      <div className="dash-head">
        <h1>Progress</h1>
        <a className="text-button" href={exercise ? linkTo('exercises', exercise.exerciseId) : linkTo('exercises')}>
          <Dumbbell />
          Exercise charts
          <ArrowUpRight />
        </a>
        <PeriodChoice value={period} onChange={setPeriod} />
      </div>
      {own.length ? (
        <div className="summary" role="region" aria-label={t.progress.overview}>
          {metrics.map(([label, Icon], i) => (
            <button key={label} className="metric" onClick={() => show(i)}>
              <span>
                <Icon />
                {label}
              </span>
              <b>{i === 0 ? own.length : i === 1 ? records.length : subset(i).length}</b>
              <ArrowUpRight className="explore" />
            </button>
          ))}
        </div>
      ) : (
        <NothingInPeriod value={period} onChange={setPeriod} />
      )}
      <div className="dash-columns">
        <Training now={now} since={chartStart(since, own, now)} bests={all} />
      </div>
      <div className="dash-more">
        {bests}
        <BodyWeightSection />
        <Neglected now={now} />
      </div>
      {detail !== null && (
        <Dialog title={metrics[detail][0] + (detail > 1 ? ' exercises' : '')} onClose={() => show(null)} lightDismiss>
          {detail === 0 ? (
            <div className="session-rows">
              {own.map((s) => (
                <SessionRow key={s.id} session={s} />
              ))}
            </div>
          ) : detail === 1 ? (
            <Records items={records} full />
          ) : subset(detail).length ? (
            <TrendList trends={subset(detail)} />
          ) : (
            <p>No exercises in this group for the selected period.</p>
          )}
        </Dialog>
      )}
    </main>
  )
}

/** The chosen period, or for All the day of the first finished session. */
function chartStart(since: string, own: { startedAt: string }[], now: Date): Date {
  if (since) return new Date(since)
  const first = new Date(own.at(-1)?.startedAt ?? now)
  return new Date(first.getFullYear(), first.getMonth(), first.getDate())
}

const NEGLECTED_SHOWN = 8

function Neglected({ now }: { now: Date }) {
  const { exercises, sessions } = useData()
  const [all, setAll] = useState(false)
  const list = neglectedExercises(exercises, sessions, now)
  const shown = all ? list : list.slice(0, NEGLECTED_SHOWN)
  return (
    <section className="neglected" aria-labelledby="neglected-title">
      <h2 id="neglected-title">{t.progress.neglected}</h2>
      <p className="hint">{list.length ? t.progress.neglectedText : t.progress.noneNeglected}</p>
      {list.length > 0 && (
        <ul className="pick-list">
          {shown.map(({ exercise, last, sessions: count }) => (
            <li key={exercise.id}>
              <a href={linkTo('exercises', exercise.id)}>
                <span>
                  {exercise.name}
                  <small>{t.progress.sessions(count)}</small>
                </span>
                <small>{formatAgo(last, now)}</small>
              </a>
            </li>
          ))}
        </ul>
      )}
      {list.length > NEGLECTED_SHOWN && (
        <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.progress.showFewer : t.progress.showAll(list.length - NEGLECTED_SHOWN)}
        </button>
      )}
      <p className="hint">
        {t.progress.perExercise} <a href={linkTo('exercises')}>{t.progress.seeExercises}</a>
      </p>
    </section>
  )
}
