import { useMemo, useState, type ReactNode } from 'react'
import { useData } from '../../db/DataProvider'
import type { Exercise, SetRecord } from '../../db/types'
import { liftsBody } from '../../domain/bodyWeight'
import { compareLoad } from '../../domain/compare'
import { formatDay, formatSet } from '../../domain/format'
import {
  axisTicks,
  bestOf,
  firstMetric,
  metricsOf,
  recordsByLoad,
  resultsOf,
  seriesOf,
  strengthSeries,
  usualLoad,
  type Done,
  type LoadRecord,
  type Metric,
  type Point,
  type Series,
} from '../../domain/progress'
import { PERIODS, sinceOf, workMetricsOf, workOf, type WorkMetric } from '../../domain/stats'
import { formatClock } from '../../domain/time'
import { t } from '../../i18n'
import { linkTo } from '../../ui/router'
import { axisLengthOf, LineChart, type Shared } from './LineChart'
import { NothingInPeriod, PeriodChoice, usePeriod } from './PeriodChoice'
import { SessionLink, ValueChart } from './ValueChart'

const SHOWN = 5

/** Personal bests and the chart of one exercise. */
export function ExerciseProgress({ exercise, sessionId }: { exercise: Exercise; sessionId?: string }) {
  const { sessions } = useData()
  const { done, records } = useMemo(() => {
    const done = resultsOf(sessions, exercise.id)
    return { done, records: recordsByLoad(done, exercise) }
  }, [sessions, exercise])

  if (!done.length) return sessionId ? null : <p className="muted">{t.progress.noData}</p>
  return (
    <>
      {metricsOf(done).length > 0 && <ProgressChart sessionId={sessionId} done={done} records={records} exercise={exercise} />}
      {!sessionId && records.length > 0 && <Bests records={records} exercise={exercise} />}
    </>
  )
}

/** What the hardest result stands out for. Without any help left, the reps count. */
function overallMetric({ set: { parts } }: LoadRecord): Metric {
  const [part] = parts
  if (part.weight !== undefined) return 'weight'
  if (part.assist) return 'assist'
  if (part.reps !== undefined) return 'reps'
  return part.meters !== undefined ? 'distance' : 'time'
}

function Bests({ records, exercise }: { records: LoadRecord[]; exercise: Exercise }) {
  const [all, setAll] = useState(false)
  const short = records.filter((record, index) => index === 0 || !record.beaten).slice(0, SHOWN)
  const shown = all ? records : short
  const weighted = exercise.measures.includes('weight')
  return (
    <section className="bests">
      <h3>{records.length === 1 ? t.progress.bests : weighted ? t.progress.byLoad : t.progress.byHelp}</h3>
      <ol>
        {shown.map((record, index) => (
          <li key={record.set.id}>
            <span>{formatSet(record.set, exercise)}</span>
            <small>
              {index === 0 && `${t.progress.overall[overallMetric(record)]} · `}
              <a href={linkTo('session', record.session.id)}>{formatDay(record.session.startedAt)}</a>
            </small>
          </li>
        ))}
      </ol>
      {records.length > short.length && (
        <>
          {!all && <p className="hint">{weighted ? t.progress.beaten : t.progress.beatenHelp}</p>}
          <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t.progress.showFewer : t.progress.showAll(records.length - short.length)}
          </button>
        </>
      )}
    </section>
  )
}

/** The load alone, such as "42.5 kg per side + 20 kg bar". */
function loadName({ parts: [{ weight, assist, unit, band }], bar }: SetRecord, exercise: Exercise): string {
  const name = formatSet({ parts: [{ weight, assist, unit, band }], bar, failed: false }, exercise)
  if (name) return name
  const { measures } = exercise
  return measures.includes('weight') ? t.progress.noWeight : measures.includes('assist') ? t.progress.noHelp : t.progress.noBand
}

type ChartMetric = Metric | 'strength'

const FORMAT_VALUE: Record<ChartMetric, (value: number) => string> = {
  strength: String,
  weight: String,
  assist: String,
  reps: String,
  distance: (meters) => String(meters / 1000),
  time: (seconds) => formatClock(seconds * 1000),
}

function axisName(metric: ChartMetric, { unit, withBar }: Series, exercise: Exercise): string {
  if (metric === 'weight' || metric === 'strength') return t.progress.weightAxis(unit, exercise.weightMode, withBar)
  if (metric === 'assist') return t.progress.assistAxis(unit)
  return `${t.progress.axis[metric]}${metric !== 'distance' && exercise.repsPerSide ? ` ${t.set.perSide}` : ''}`
}

/** A chart of the best sets, or of everything done in each session. */
type Shown = `best:${ChartMetric}` | `work:${WorkMetric}`

interface ChartProps {
  done: Done[]
  records: LoadRecord[]
  exercise: Exercise
  sessionId?: string
}

function ProgressChart({ done, records, exercise, sessionId }: ChartProps) {
  const [period, setPeriod] = usePeriod(sessionId ? 'all' : undefined)
  const since = sinceOf(period, new Date())
  // While everything fits in the shortest period, there is nothing to choose.
  const isLong = done[0].session.startedAt < sinceOf(PERIODS[0], new Date())

  const { bodyWeightAt } = useData()
  const strength = useMemo(() => strengthSeries(done, exercise, bodyWeightAt), [done, exercise, bodyWeightAt])
  const metrics: ChartMetric[] = metricsOf(done)
  if (strength.points.length) metrics.push('strength')
  const work = workMetricsOf(done, exercise)
  const choices: Shown[] = [...metrics.map((metric): Shown => `best:${metric}`), ...work.map((metric): Shown => `work:${metric}`)]
  const current = sessionId ? done.filter(({ session }) => session.id === sessionId) : []
  const [wanted, setWanted] = useState<Shown>()
  const initial = firstMetric(current, exercise) ?? firstMetric(done, exercise)
  const shown = wanted && choices.includes(wanted) ? wanted : `best:${initial}`
  const metric = metrics.find((metric) => shown === `best:${metric}`)
  const workMetric = work.find((metric) => shown === `work:${metric}`)

  const weighted = metrics.includes('weight') && metrics.includes('reps')
  const nameOf = (value: ChartMetric) =>
    weighted && value === 'weight' ? t.progress.weightAndReps : weighted && value === 'reps' ? t.progress.repsAtWeight : t.progress.metrics[value]
  const title = metric ? t.progress.chart : t.progress.wholeSession
  const nothing = <NothingInPeriod value={period} onChange={setPeriod} />
  const common = { exercise, sessionId, since, nothing }

  return (
    <section className="progress-chart" aria-label={title}>
      <h3>{title}</h3>
      <div className="chart-controls">
        {isLong && <PeriodChoice value={period} onChange={setPeriod} />}
        <label className="chart-choice">
          {t.progress.chartShows}
          <select className="text-input" value={shown} onChange={(event) => setWanted(event.currentTarget.value as Shown)}>
            <optgroup label={t.progress.chart}>
              {metrics.map((value) => (
                <option key={value} value={`best:${value}`}>
                  {nameOf(value)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t.progress.wholeSession}>
              {work.map((value) => (
                <option key={value} value={`work:${value}`}>
                  {t.progress.allWork[value]}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      </div>
      {metric && <BestSets {...common} strength={strength} current={current} done={done} records={records} metric={metric} />}
      {workMetric && <WholeSessions {...common} metric={workMetric} />}
    </section>
  )
}

interface SeriesProps extends Pick<ChartProps, 'exercise' | 'sessionId'> {
  since: string
  /** Shown when the period has no session. */
  nothing: ReactNode
}

interface BestSetsProps extends ChartProps, SeriesProps {
  current: Done[]
  metric: ChartMetric
  strength: Series
}

function BestSets({ strength, sessionId, current, done, records, exercise, metric, since, nothing }: BestSetsProps) {
  const [wantedLoad, setLoad] = useState<SetRecord | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const isLoad = metric === 'strength' || metric === 'weight' || metric === 'assist'
  // The record of a weight changes when it is beaten, so the choice is found again by its weight.
  const preferred = wantedLoad ?? bestOf(current, exercise)?.set
  const load = isLoad
    ? undefined
    : ((preferred && records.find(({ set }) => compareLoad(set, preferred, exercise).order === 0)) ??
      usualLoad(done, records, exercise))
  const series = metric === 'strength' ? strength : seriesOf(done, exercise, metric, load?.set)
  const points = series.points.filter(({ session }) => session.startedAt >= since)
  const best = metric === 'strength'
    ? points.reduce<Point | undefined>((top, point) => !top || point.value > top.value ? point : top, undefined)
    : bestOf(points, exercise)
  const chosen = points.find(({ session }) => session.id === (selectedId ?? sessionId)) ?? points.at(-1)

  return (
    <>
      {load && records.length > 1 && <LoadChoice records={records} load={load} exercise={exercise} onChange={setLoad} />}
      {!chosen || !best ? (
        nothing
      ) : (
        <div className="chart-card">
          <p className="chart-readout" aria-live="polite">
            <span>
              {metric === 'strength' && <strong>{chosen.value} {series.unit} e1RM · </strong>}
              {formatSet(chosen.set, exercise)}
            </span>
            <small>
              {formatDay(chosen.session.startedAt)} ·{' '}
              <SessionLink id={chosen.session.id} sessionId={sessionId} />
            </small>
          </p>
          <SetCharts
            sessionId={sessionId}
            points={points}
            series={series}
            // Weight alone hides half of the story: 12 reps became 3 because the weight went up.
            metrics={metric === 'weight' ? ['weight', 'reps'] : [metric]}
            exercise={exercise}
            best={best}
            chosen={chosen}
            onSelect={setSelectedId}
          />
          {metric === 'strength' && (
            <p className="hint">{t.progress.strengthHint} {liftsBody(exercise) && t.progress.strengthBody}</p>
          )}
          {points.some(({ set }) => set.parts[0].pauses) && (
            <p className="chart-legend">
              <span data-dot="filled" /> {t.progress.filled}
              <span data-dot="hollow" /> {t.progress.hollow}
            </p>
          )}
          {points.length === 1 && <p className="hint">{t.progress.onePoint}</p>}
          {series.left > 0 && (
            <p className="hint">{metric === 'assist' ? t.progress.leftBand(series.left) : t.progress.left(series.left)}</p>
          )}
        </div>
      )}
    </>
  )
}

interface LoadChoiceProps {
  records: LoadRecord[]
  load: LoadRecord
  exercise: Exercise
  onChange: (load: SetRecord) => void
}

const LoadChoice = ({ records, load, exercise, onChange }: LoadChoiceProps) => (
  <label className="chart-choice">
    {t.progress.load}
    <select
      className="text-input"
      value={records.indexOf(load)}
      onChange={(event) => onChange(records[Number(event.currentTarget.value)].set)}
    >
      {records.map((record, index) => (
        <option key={record.set.id} value={index}>
          {t.progress.loadOption(loadName(record.set, exercise), record.sessions)}
        </option>
      ))}
    </select>
  </label>
)

const PAIR_HEIGHT = 160

interface SetChartsProps {
  sessionId?: string
  points: Point[]
  series: Series
  /** One chart for each, above each other with the same dates. Never two scales in one chart. */
  metrics: ChartMetric[]
  exercise: Exercise
  best: Point
  chosen: Point
  onSelect: (sessionId: string) => void
}

function SetCharts({ sessionId, points, series, metrics, exercise, best, chosen, onSelect }: SetChartsProps) {
  const charts = metrics
    .map((metric, index) => {
      // The first one is what the points were made for. The others come from the same sets.
      const valueOf = (point: Point) => (index === 0 ? point.value : point.set.parts[0].reps)
      const own = points.flatMap((point) => {
        const value = valueOf(point)
        return value === undefined ? [] : [{ point, value }]
      })
      const values = own.map(({ value }) => value)
      return { metric, own, ticks: values.length ? axisTicks(Math.min(...values), Math.max(...values), metric === 'strength' ? 'weight' : metric) : [] }
    })
    .filter(({ own }) => own.length > 0)
  const axisLength = Math.max(...charts.map(({ metric, ticks }) => axisLengthOf(ticks, FORMAT_VALUE[metric])))

  return charts.map(({ metric, own, ticks }, index) => {
    const shared: Shared | undefined =
      charts.length > 1
        ? {
            from: points[0].session.startedAt,
            to: points.at(-1)!.session.startedAt,
            at: chosen.session.startedAt,
            axisLength,
            height: PAIR_HEIGHT,
            dates: index === charts.length - 1,
          }
        : undefined
    return (
      <div key={metric}>
        <p className="chart-axis">{axisName(metric, series, exercise)}</p>
        <LineChart
          sessionId={sessionId}
          points={own.map(({ point: { session, set }, value }) => ({
            key: session.id,
            at: session.startedAt,
            value,
            hollow: set.parts[0].pauses !== undefined,
          }))}
          ticks={ticks}
          formatValue={FORMAT_VALUE[metric]}
          inverted={metric === 'assist'}
          // The second chart only explains the first: its highest value means nothing by itself.
          labelled={index === 0 ? own.findIndex(({ point }) => point.session === best.session) : undefined}
          selected={own.findIndex(({ point }) => point.session === chosen.session)}
          onSelect={(at) => onSelect(own[at].point.session.id)}
          label={`${t.progress.chart}: ${t.progress.metrics[metric]}. ${t.progress.chartHelp}`}
          shared={shared}
        />
      </div>
    )
  })
}

/** How much was done, which is not the same as doing better. */
function WholeSessions({ exercise, metric, since, nothing, sessionId }: SeriesProps & { metric: WorkMetric }) {
  const { sessions, bodyWeightAt } = useData()
  const { points, unit, leftSets, leftSessions, withoutBar } = workOf(
    sessions.filter((session) => session.startedAt >= since),
    exercise,
    metric,
    bodyWeightAt,
    sessionId,
  )
  const onBody = liftsBody(exercise)
  const axis = {
    sets: t.progress.workAxis.sets,
    reps: exercise.repsPerSide ? t.progress.repsBothSides : t.progress.workAxis.reps,
    moved: t.progress.movedAxis(unit, exercise.weightMode, onBody),
  }
  const describe = { sets: t.progress.setCount, reps: t.progress.repCount, moved: (value: number) => t.progress.moved(value, unit) }
  const left = t.progress.leftSets[metric !== 'moved' ? 'reps' : onBody ? 'body' : 'moved']
  const notes = (
    <>
      {leftSets > 0 && <p className="hint">{left(leftSets)}</p>}
      {withoutBar > 0 && <p className="hint">{t.progress.withoutBar(withoutBar)}</p>}
      {leftSessions > 0 && (
        <p className="hint">
          {t.progress.beforeBodyWeight(leftSessions)} <a href={linkTo('progress')}>{t.bodyWeight.add}</a>
        </p>
      )}
    </>
  )
  if (!points.length) return leftSets || leftSessions ? notes : nothing
  return (
    <ValueChart
      sessionId={sessionId}
      points={points.map(({ session, value }) => ({ key: session.id, at: session.startedAt, value }))}
      name={`${t.progress.wholeSession}: ${t.progress.allWork[metric]}`}
      axis={axis[metric]}
      scale={metric === 'moved' ? 'weight' : 'reps'}
      describe={describe[metric]}
      sessions
    >
      {metric === 'moved' && <p className="hint">{t.progress.movedText}</p>}
      {notes}
      {points.length === 1 && <p className="hint">{t.progress.onePoint}</p>}
    </ValueChart>
  )
}
