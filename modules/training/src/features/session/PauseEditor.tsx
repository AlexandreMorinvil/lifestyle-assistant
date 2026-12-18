import { X } from 'lucide-react'
import { useState } from 'react'
import type { Part, Pauses } from '../../db/types'
import { formatSeconds } from '../../domain/format'
import { maxPausePosition, pausesEvery } from '../../domain/setRules'
import { t } from '../../i18n'
import { Chip, TimeInputs } from '../../ui/controls'

interface Props {
  part: Part
  timed: boolean
  /** False when there is nothing to count, such as a distance without a time. */
  positions: boolean
  repsPerSide: boolean
  /** Pauses of the same set last time, offered as a shortcut. */
  lastTime?: Pauses
  onChange: (pauses: Pauses | undefined) => void
}

export function PauseEditor({ part, timed, positions, repsPerSide, lastTime, onChange }: Props) {
  const { pauses } = part
  const at = pauses?.at ?? []
  const [open, setOpen] = useState(at.length > 0)

  const max = maxPausePosition(part, repsPerSide)
  const setAt = (next: number[]) =>
    onChange(next.length ? { level: pauses?.level ?? 'some', at: [...next].sort((a, b) => a - b) } : undefined)
  const setLevel = (level: Pauses['level']) => {
    setOpen(false)
    onChange(pauses?.level === level && !at.length ? undefined : { level })
  }

  const write = (position: number) => (timed ? formatSeconds(position) : String(position))
  const lastAt = lastTime?.at?.filter((position) => position <= max) ?? []
  const sameAsLast = lastAt.length > 0 && lastAt.join() === at.join()

  return (
    <div className="pauses" role="group" aria-label={t.set.pauses}>
      <div className="chip-row">
        <span className="chip-row-label">{t.set.pauses}</span>
        <Chip on={pauses?.level === 'some' && !at.length} onClick={() => setLevel('some')}>
          {t.set.some}
        </Chip>
        <Chip on={pauses?.level === 'many' && !at.length} onClick={() => setLevel('many')}>
          {t.set.many}
        </Chip>
        {lastAt.length > 0 && (
          <Chip
            on={sameAsLast}
            onClick={() => {
              setAt(sameAsLast ? [] : lastAt)
              setOpen(false)
            }}
          >
            {t.set.asLastTime(lastAt.map(write).join(', '))}
          </Chip>
        )}
        {positions && (
          <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
            {timed ? t.set.atTime : t.set.atRep}
          </button>
        )}
      </div>
      {open &&
        positions &&
        (timed ? (
          <TimePositions at={at} max={max} onChange={setAt} />
        ) : (
          <RepPositions at={at} max={max} bothSides={repsPerSide} onChange={setAt} />
        ))}
    </div>
  )
}

interface PositionsProps {
  at: number[]
  max: number
  onChange: (at: number[]) => void
}

function RepPositions({ at, max, bothSides, onChange }: PositionsProps & { bothSides: boolean }) {
  if (max < 1) return <p className="hint">{t.set.needReps}</p>
  const same = (other: number[]) => other.join() === at.join()
  return (
    <div className="positions">
      {bothSides && <p className="hint">{t.set.totalReps(max)}</p>}
      <div className="position-grid">
        {Array.from({ length: max }, (_, index) => index + 1).map((rep) => (
          <button
            key={rep}
            type="button"
            aria-pressed={at.includes(rep)}
            onClick={() => onChange(at.includes(rep) ? at.filter((other) => other !== rep) : [...at, rep])}
          >
            {rep}
          </button>
        ))}
      </div>
      <div className="chip-row">
        {[2, 3, 4, 5]
          .map((interval) => ({ interval, positions: pausesEvery(interval, max) }))
          .filter(({ positions }) => positions.length > 1)
          .map(({ interval, positions }) => (
            <Chip key={interval} on={same(positions)} onClick={() => onChange(same(positions) ? [] : positions)}>
              {t.set.every(interval)}
            </Chip>
          ))}
        {at.length > 0 && (
          <button type="button" className="text-button" onClick={() => onChange([])}>
            {t.set.clearPositions}
          </button>
        )}
      </div>
    </div>
  )
}

function TimePositions({ at, max, onChange }: PositionsProps) {
  const [value, setValue] = useState<number | undefined>()
  if (max < 1) return <p className="hint">{t.set.needTime}</p>
  const tooLate = value !== undefined && value > max
  const add = () => {
    if (!value || tooLate) return
    onChange([...new Set([...at, value])])
    setValue(undefined)
  }
  return (
    <div
      className="positions"
      onKeyDown={(event) => {
        // Enter adds this pause instead of logging the set.
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        add()
      }}
    >
      <div className="chip-row">
        {at.map((position) => (
          <button
            key={position}
            type="button"
            className="chip"
            aria-pressed
            aria-label={t.set.removePause(formatSeconds(position))}
            onClick={() => onChange(at.filter((other) => other !== position))}
          >
            {formatSeconds(position)}
            <X aria-hidden />
          </button>
        ))}
        <span className="time-add">
          <TimeInputs label={t.set.pauses} value={value} onChange={setValue} />
          <button type="button" className="button button-small" onClick={add} disabled={!value || tooLate}>
            {t.common.add}
          </button>
        </span>
      </div>
      {tooLate && (
        <p className="error" role="alert">
          {t.set.pauseTooLate}
        </p>
      )}
    </div>
  )
}
