import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatDayMonth, formatShortMonth } from '../../domain/format'

export interface ChartPoint {
  key: string
  at: string
  value: number
  hollow?: boolean
}

interface Props {
  points: ChartPoint[] // oldest first
  ticks: number[]
  formatValue: (value: number) => string
  /** Puts the lowest value on top. */
  inverted?: boolean
  /** The point whose value is written on the chart. */
  labelled?: number
  /** Keep the open session marked as the selection moves. */
  sessionId?: string
  /** Below 0 when the chosen moment has no point in this chart. */
  selected: number
  onSelect: (index: number) => void
  label: string
  /** Set on charts that stand one above the other, so that the same date is at the same place in each. */
  shared?: Shared
}

export interface Shared {
  from: string
  to: string
  /** The moment marked in all of them. */
  at: string
  /** How many characters the longest number on their axes has. */
  axisLength: number
  height: number
  /** Only the lowest one needs dates. */
  dates: boolean
}

const HEIGHT = 230
const TOP = 26
const RIGHT = 20
const BREAK = 28 * 86_400_000

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** One line over time. The distance between points is the real time between sessions, so breaks show. */
export function LineChart({ points, ticks, formatValue, inverted, labelled, sessionId, selected, onSelect, label, shared }: Props) {
  const [ref, width] = useWidth()
  const height = shared?.height ?? HEIGHT
  const bottom = shared && !shared.dates ? 10 : 28
  const left = 14 + 7.5 * (shared?.axisLength ?? axisLengthOf(ticks, formatValue))
  const times = points.map((point) => Date.parse(point.at))
  const first = shared ? Date.parse(shared.from) : times[0]
  const last = shared ? Date.parse(shared.to) : times.at(-1)!
  const x = (time: number) =>
    last > first ? left + 8 + ((time - first) / (last - first)) * (width - left - RIGHT - 8) : (left + width) / 2
  const low = ticks[0]
  const high = ticks.at(-1)!
  const y = (value: number) => {
    const part = (value - low) / (high - low)
    return TOP + (inverted ? part : 1 - part) * (height - TOP - bottom)
  }
  const dense = width / points.length < 11

  const marked = shared ? Date.parse(shared.at) : times[selected]

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left
    let nearest = 0
    times.forEach((time, index) => {
      if (Math.abs(x(time) - at) <= Math.abs(x(times[nearest]) - at)) nearest = index
    })
    onSelect(nearest)
  }
  const move = (event: KeyboardEvent) => {
    // From a moment without a point here, to the next one on either side.
    const before = selected < 0 ? times.findLastIndex((time) => time < marked) : selected - 1
    const target = { ArrowLeft: before, ArrowRight: selected < 0 ? before + 1 : selected + 1, Home: 0, End: points.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    onSelect(Math.min(points.length - 1, Math.max(0, target)))
  }

  const current = points.find((point) => point.key === sessionId)
  const chosen = points.at(selected < 0 ? points.length : selected)
  return (
    <div ref={ref} className="chart">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={label}
          tabIndex={0}
          onKeyDown={move}
          onPointerDown={pick}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse' || event.buttons > 0) pick(event)
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="chart-grid" x1={left} x2={width - RIGHT + 6} y1={y(tick)} y2={y(tick)} />
              <text className="chart-text" x={left - 8} y={y(tick)} dy="0.35em" textAnchor="end">
                {formatValue(tick)}
              </text>
            </g>
          ))}
          {(!shared || shared.dates) && dateLabels(first, last, Math.floor((width - left) / 64)).map(({ time, text, anchor }) => (
            <text key={time} className="chart-text" x={x(time)} y={height - 8} textAnchor={anchor}>
              {text}
            </text>
          ))}
          <line className="chart-cursor" x1={x(marked)} x2={x(marked)} y1={TOP - 8} y2={height - bottom} />
          {points.slice(1).map((point, index) => (
            <line
              key={point.key}
              className="chart-line"
              data-break={times[index + 1] - times[index] > BREAK || undefined}
              x1={x(times[index])}
              y1={y(points[index].value)}
              x2={x(times[index + 1])}
              y2={y(point.value)}
            />
          ))}
          {points.map((point, index) => (
            <circle
              key={point.key}
              className="chart-dot"
              data-hollow={point.hollow || undefined}
              data-dense={dense || undefined}
              cx={x(times[index])}
              cy={y(point.value)}
              r={dense ? 3 : 4}
            />
          ))}
          {chosen && <circle className="chart-dot" data-hollow={chosen.hollow || undefined} cx={x(marked)} cy={y(chosen.value)} r={6} />}
          {current && <circle className="chart-session" cx={x(Date.parse(current.at))} cy={y(current.value)} r={9} />}
          {labelled !== undefined && points[labelled] && (
            <text
              className="chart-value"
              x={Math.min(width - 22, Math.max(left + 16, x(times[labelled])))}
              y={y(points[labelled].value) - 12}
              textAnchor="middle"
            >
              {formatValue(points[labelled].value)}
            </text>
          )}
        </svg>
      )}
    </div>
  )
}

export const axisLengthOf = (ticks: number[], formatValue: (value: number) => string) =>
  Math.max(...ticks.map((tick) => formatValue(tick).length))

interface DateLabel {
  time: number
  text: string
  anchor: 'start' | 'middle' | 'end'
}

/** The first day of some months, or the first and last date of a short period. */
function dateLabels(first: number, last: number, room: number): DateLabel[] {
  const months: Date[] = []
  const start = new Date(first)
  for (let month = new Date(start.getFullYear(), start.getMonth() + 1, 1); month.getTime() <= last; ) {
    months.push(month)
    month = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  }
  if (months.length < 3) {
    const day = (time: number) => formatDayMonth(new Date(time).toISOString())
    if (first === last) return [{ time: first, text: day(first), anchor: 'middle' }]
    return [
      { time: first, text: day(first), anchor: 'start' },
      { time: last, text: day(last), anchor: 'end' },
    ]
  }
  const every = [1, 2, 3, 6, 12].find((step) => months.length / step <= Math.max(2, room)) ?? 12
  return months
    .filter((month) => month.getMonth() % every === 0) // so that each year starts with its number
    .map((month) => ({
      time: month.getTime(),
      text: month.getMonth() === 0 ? String(month.getFullYear()) : formatShortMonth(month.toISOString()),
      anchor: 'middle',
    }))
}
