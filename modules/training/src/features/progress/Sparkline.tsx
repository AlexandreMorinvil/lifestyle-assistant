interface Props {
  points: { at: string; value: number }[] // oldest first
  /** Puts the lowest value on top, as in the chart of the exercise. */
  inverted?: boolean
}

const WIDTH = 84
const HEIGHT = 34
const EDGE = 4

/** The shape of a chart, without any number: those are written next to it. */
export function Sparkline({ points, inverted }: Props) {
  const times = points.map(({ at }) => Date.parse(at))
  const values = points.map(({ value }) => value)
  const span = times.at(-1)! - times[0] || 1
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const x = (index: number) => EDGE + ((times[index] - times[0]) / span) * (WIDTH - 2 * EDGE)
  const y = (value: number) => {
    const part = range ? (value - low) / range : 0.5
    return EDGE + (inverted ? part : 1 - part) * (HEIGHT - 2 * EDGE)
  }
  const last = points.length - 1
  return (
    <svg className="sparkline" width={WIDTH} height={HEIGHT} aria-hidden>
      <polyline points={points.map(({ value }, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ')} />
      <circle cx={x(last)} cy={y(values[last])} r={3.5} />
    </svg>
  )
}
