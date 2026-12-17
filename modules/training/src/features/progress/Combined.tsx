import { t } from '../../i18n'
import { useState } from 'react'
import type { Period, PeriodKind, TrainingRow } from '../../domain/training'
import { formatDayMonth, formatShortMonth, formatDuration } from '../../domain/format'
import { plateColor } from '../../ui/Plate'
import { linkTo } from '../../ui/router'
import { ArrowUpRight } from 'lucide-react'

interface Props {
  rows: TrainingRow[]
  periods: Period[]
  totals: number[]
  valuesOf: (row: TrainingRow) => number[]
  measure: 'count' | 'duration' | 'bests'
  kind: PeriodKind
}

export function Combined({ rows, periods, totals, valuesOf, measure, kind }: Props) {
  const [highlight, setHighlight] = useState(periods.length - 1)
  const max = Math.max(...totals, 1)
  const tag = (p: Period) => (kind === 'month' ? formatShortMonth(p.start.toISOString()) : String(p.start.getDate()))
  const title = (p: Period) =>
    kind === 'month'
      ? p.start.toLocaleDateString('en', { month: 'long', year: 'numeric' })
      : 'Week of ' + formatDayMonth(p.start.toISOString())
  const format = (n: number) => (measure === 'duration' ? formatDuration(n) : String(n))
  const value = totals[highlight]
  const short = (n: number) => (measure === 'duration' ? (n > 0 && n < 360000 ? '<0.1' : Math.round(n / 360000) / 10) : n)
  return (
    <div className="combined">
      <div className="combined-bars">
        {totals.map((n, i) => (
          <button
            key={i}
            onClick={() => setHighlight(i)}
            aria-pressed={i === highlight}
            aria-label={title(periods[i]) + ', ' + format(n)}
          >
            <span className="bar-track">
              <small>{short(n)}</small>
              {rows.map((row) => (
                <i key={row.type.id} style={{ height: (valuesOf(row)[i] / max) * 84 + '%', background: plateColor(row.type) }} />
              ))}
            </span>
            <span>{tag(periods[i])}</span>
          </button>
        ))}
      </div>
      <div className="combined-info" aria-live="polite">
        <strong>{title(periods[highlight])}</strong>
        <span>
          {measure === 'count' ? t.progress.sessions(value) : measure === 'bests' ? t.progress.newBestCount(value) : format(value)}
        </span>
      </div>
      <div className="type-links">
        {rows.map((row) => (
          <a href={linkTo('progress', row.type.id)} key={row.type.id}>
            <i style={{ background: plateColor(row.type) }} />
            {row.type.name}
            <b>{format(valuesOf(row)[highlight])}</b>
            <ArrowUpRight />
          </a>
        ))}
      </div>
    </div>
  )
}
