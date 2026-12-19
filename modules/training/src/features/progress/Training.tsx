import { Combined } from './Combined'
import { ChevronDown } from 'lucide-react'
import { useId, useState, type CSSProperties } from 'react'
import { useData } from '../../db/DataProvider'
import { formatDuration } from '../../domain/format'
import type { NewBest } from '../../domain/stats'
import { kindsFor, periodsBetween, sum, trainingByType, type Period, type PeriodKind, type TrainingRow } from '../../domain/training'
import { t } from '../../i18n'
import { Segmented } from '../../ui/controls'
import { Plate, plateColor } from '../../ui/Plate'
import { linkTo } from '../../ui/router'
import { readLocal, writeLocal } from '../../ui/storage'
import { periodName, periodNote, periodTag, rangeName } from './periodNames'

const BAR_HEIGHT = 44
const SHARE_KEY = 'progress-share'

type Measure = 'count' | 'duration' | 'bests'

interface Props {
  now: Date
  /** The start of the period chosen for the whole page. */
  since: Date
  bests: NewBest[]
}

/** Sessions, hours or new bests over the page's period, one bar per day, week, month or year. */
export function Training({ now, since, bests }: Props) {
  const { sessions, typesAndNone } = useData()
  const [wanted, setWanted] = useState<PeriodKind>()
  const [measure, setMeasure] = useState<Measure>('count')
  const [combined, setCombined] = useState(true)

  // Each period offers the groupings that suit it; a choice made for another period applies when it fits.
  const kinds = kindsFor(since, now)
  const kind = wanted && kinds.includes(wanted) ? wanted : kinds[0]
  const periods = periodsBetween(since, now, kind)
  const rows = trainingByType(sessions, typesAndNone, periods, bests)
  const valuesOf = (row: TrainingRow) => ({ count: row.sessions, duration: row.time, bests: row.bests })[measure]
  const highest = Math.max(1, ...rows.flatMap(valuesOf))
  const totals = periods.map((_, index) => sum(rows.map((row) => valuesOf(row)[index])))
  const untimed = sum(rows.map((row) => sum(row.sessions) - row.timed))

  return (
    <section className="training" aria-labelledby="training-title">
      <div className="title-row training-title">
        <h2 id="training-title">{t.progress.training}</h2>
        <button className="text-button" onClick={() => setCombined(!combined)}>
          {combined ? 'Split by type' : 'Combined chart'}
        </button>
      </div>
      <div className="chart-controls">
        {kinds.length > 1 && (
          <Segmented
            label={t.progress.perPeriod}
            value={kind}
            options={kinds.map((value) => ({ value, label: t.progress.kinds[value] }))}
            onChange={setWanted}
          />
        )}
        <Segmented
          label={t.progress.measure}
          value={measure}
          options={[
            { value: 'count', label: t.progress.count },
            { value: 'duration', label: t.progress.duration },
            { value: 'bests', label: t.progress.newBests },
          ]}
          onChange={setMeasure}
        />
      </div>

      <div className="chart-card" style={{ '--columns': periods.length } as CSSProperties}>
        <p className="period-nav">{rangeName(since, now)}</p>
        {combined ? (
          <Combined key={kind + since.toISOString()} {...{ rows, periods, measure, kind, valuesOf, totals }} />
        ) : (
          <>
            {rows.map((row) => (
              <TypeRow
                key={row.type.id}
                row={row}
                values={valuesOf(row)}
                highest={highest}
                periods={periods}
                kind={kind}
                measure={measure}
              />
            ))}
            <div className="bars-row bars-total" role="group" aria-label={t.progress.total}>
              <span className="bars-title">{t.progress.total}</span>
              <ol className="bars">
                {totals.map((total, index) => (
                  <li key={index} aria-label={t.progress.cell(t.progress.total, periodName(periods[index], kind), full(total, measure))}>
                    {short(total, measure) || '–'}
                  </li>
                ))}
              </ol>
            </div>
            <ol className="bars bars-axis" aria-hidden>
              {periods.map((period, index) => {
                const note = periodNote(period, kind, index === 0)
                return (
                  <li key={index}>
                    {periodTag(period, kind)}
                    {note !== false && <small>{note}</small>}
                  </li>
                )
              })}
            </ol>
          </>
        )}
        {measure === 'duration' && untimed > 0 && <p className="hint">{t.progress.untimed(untimed)}</p>}
        <Share rows={rows} valuesOf={valuesOf} measure={measure} />
      </div>
    </section>
  )
}

/** Each session type's part of the whole period, folded away until asked for. */
function Share({ rows, valuesOf, measure }: { rows: TrainingRow[]; valuesOf: (row: TrainingRow) => number[]; measure: Measure }) {
  const id = useId()
  const [open, setOpen] = useState(() => readLocal<boolean>(SHARE_KEY) === true)
  const parts = rows
    .map((row) => ({ type: row.type, value: sum(valuesOf(row)) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value)
  const total = sum(parts.map(({ value }) => value))
  // With a single type, it is all of them.
  if (parts.length < 2) return null
  const toggle = () => {
    writeLocal(SHARE_KEY, !open)
    setOpen(!open)
  }
  return (
    <div className="share">
      <button type="button" className="text-button share-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
        {t.progress.share}
        <ChevronDown aria-hidden />
      </button>
      <div id={id} className="share-content" hidden={!open}>
        <div className="share-bar" aria-hidden>
          {parts.map(({ type, value }) => (
            <i key={type.id} style={{ flexGrow: value, background: plateColor(type) }} />
          ))}
        </div>
        <ul className="share-list">
          {parts.map(({ type, value }) => (
            <li key={type.id}>
              <a href={linkTo('progress', type.id)}>
                <i style={{ background: plateColor(type) }} />
                <span>{type.name}</span>
                <small>{full(value, measure)}</small>
                <b>{Math.round((100 * value) / total)}%</b>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

interface TypeRowProps {
  row: TrainingRow
  values: number[]
  highest: number
  periods: Period[]
  kind: PeriodKind
  measure: Measure
}

/** One row per session type, with the number above each bar: readable without telling the colors apart. */
function TypeRow({ row, values, highest, periods, kind, measure }: TypeRowProps) {
  const total = sum(values)
  const summary =
    measure !== 'duration'
      ? full(total, measure)
      : row.timed
        ? `${formatDuration(total)} · ${t.progress.average(formatDuration(total / row.timed))}`
        : t.progress.noDuration
  return (
    <div className="bars-row" role="group" aria-label={row.type.name} style={{ '--plate': plateColor(row.type) } as CSSProperties}>
      <span className="bars-title">
        <Plate type={row.type} size={20} />
        <a href={linkTo('progress', row.type.id)}>{row.type.name}</a>
        <small>{summary}</small>
      </span>
      <ol className="bars">
        {values.map((value, index) => {
          const name = t.progress.cell(row.type.name, periodName(periods[index], kind), full(value, measure))
          return (
            <li key={index} aria-label={name} title={name}>
              <span aria-hidden>{short(value, measure)}</span>
              {value ? <i style={{ height: `${(value / highest) * BAR_HEIGHT}px` }} /> : <i className="bar-empty" />}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const HOUR = 3_600_000

/** Short enough for a column on a phone. Times are in hours. */
function short(value: number, measure: Measure): string {
  if (!value || measure !== 'duration') return value ? String(value) : ''
  const hours = value / HOUR
  return hours < 0.1 ? '<0.1' : String(hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours))
}

const full = (value: number, measure: Measure) =>
  measure === 'count'
    ? t.progress.sessions(value)
    : measure === 'bests'
      ? t.progress.newBestCount(value)
      : value
        ? formatDuration(value)
        : t.progress.noDuration
