import { useState, type ReactNode } from 'react'
import { formatDay } from '../../domain/format'
import { axisTicks, type Metric } from '../../domain/progress'
import { t } from '../../i18n'
import { linkTo } from '../../ui/router'
import { LineChart } from './LineChart'

export interface Value {
  key: string
  at: string
  value: number
}

interface Props {
  points: Value[] // oldest first
  /** What the chart shows, for screen readers. */
  name: string
  axis: string
  /** How the axis is divided. */
  scale: Metric
  /** The chosen value in words, above the chart. */
  describe: (value: number) => string
  /** The key of each point is a session that can be opened. */
  sessions?: boolean
  sessionId?: string
  children?: ReactNode
}

export function SessionLink({ id, sessionId }: { id: string; sessionId?: string }) {
  return id === sessionId ? (
    <span className="chart-session-label">{t.progress.thisSession}</span>
  ) : (
    <a href={linkTo('session', id)}>{t.progress.openSession}</a>
  )
}

/** A chart of one number over time, with the chosen one written above it. */
export function ValueChart({ points, name, axis, scale, describe, sessions, sessionId, children }: Props) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const found = points.findIndex(({ key }) => key === (selectedKey ?? sessionId))
  const selected = found < 0 ? points.length - 1 : found
  const chosen = points[selected]
  const values = points.map(({ value }) => value)
  return (
    <div className="chart-card">
      <p className="chart-readout chart-readout-short" aria-live="polite">
        <span>{describe(chosen.value)}</span>
        <small>
          {formatDay(chosen.at)}
          {sessions && (
            <>
              {' · '}
              <SessionLink id={chosen.key} sessionId={sessionId} />
            </>
          )}
        </small>
      </p>
      <p className="chart-axis">{axis}</p>
      <LineChart
        points={points}
        ticks={axisTicks(Math.min(...values), Math.max(...values), scale)}
        formatValue={String}
        sessionId={sessionId}
        selected={selected}
        onSelect={(index) => setSelectedKey(points[index].key)}
        label={`${name}. ${sessions ? t.progress.chartHelp : t.progress.chartHelpDays}`}
      />
      {children}
    </div>
  )
}
