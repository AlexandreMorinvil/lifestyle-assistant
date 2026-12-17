import { useMemo } from 'react'
import { formatMain } from '../../domain/format'
import { firstMetric, seriesOf } from '../../domain/progress'
import type { Trend } from '../../domain/stats'
import { t } from '../../i18n'
import { linkTo } from '../../ui/router'
import { Compare } from './Compare'
import { Sparkline } from './Sparkline'

/** What became of each exercise over a period. */
export const TrendList = ({ trends }: { trends: Trend[] }) => (
  <ul className="pick-list trend-list">
    {trends.map((trend) => (
      <TrendRow key={trend.exercise.id} trend={trend} />
    ))}
  </ul>
)

function TrendRow({ trend }: { trend: Trend }) {
  const { exercise, done, sessions, first, last, comparison, verdict } = trend
  const { metric, points } = useMemo(() => {
    const metric = firstMetric(done, exercise)
    return { metric, points: metric ? seriesOf(done, exercise, metric).points : [] }
  }, [done, exercise])
  return (
    <li>
      <a href={linkTo('exercises', exercise.id)}>
        <span className="trend">
          <span>
            {exercise.name}
            <small>{t.progress.sessions(sessions)}</small>
          </span>
          {verdict === 'once' ? (
            <>
              <span className="trend-sets">{formatMain(last, exercise.weightMode)}</span>
              <span className="comparison">{t.progress.onceInPeriod}</span>
            </>
          ) : (
            <>
              <span className="trend-sets">
                {/* How the weight is counted is the same for both, so it is written once. */}
                {t.progress.fromTo(formatMain(first), formatMain(last, exercise.weightMode))}
              </span>
              <Compare comparison={comparison} minor={verdict === 'same'} />
            </>
          )}
        </span>
        {points.length > 1 && (
          <Sparkline points={points.map(({ session, value }) => ({ at: session.startedAt, value }))} inverted={metric === 'assist'} />
        )}
      </a>
    </li>
  )
}
