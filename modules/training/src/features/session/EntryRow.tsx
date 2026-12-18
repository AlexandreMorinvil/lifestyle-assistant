import { ArrowDown, ArrowUp } from 'lucide-react'
import type { Entry, Exercise } from '../../db/types'
import type { Linked } from '../../domain/entries'
import { formatSet } from '../../domain/format'
import type { Mark } from '../../domain/progress'
import { t } from '../../i18n'
import { MarkBadge } from '../progress/Compare'

/** Supersets are shown with a bracket, as in the original notes. */
export function supersetClass(entries: Linked[], index: number): string | undefined {
  const { supersetId } = entries[index]
  if (!supersetId) return undefined
  const first = entries[index - 1]?.supersetId !== supersetId
  const last = entries[index + 1]?.supersetId !== supersetId
  return ['superset', first && 'superset-first', last && 'superset-last'].filter(Boolean).join(' ')
}

interface Props {
  entry: Entry
  exercise: Exercise | undefined
  current: boolean
  marks: Map<string, Mark>
  onOpen: () => void
  /** Shows the arrows to change the order. */
  onMove?: (direction: -1 | 1) => void
}

/** A closed exercise in the session's list, with every set in full. */
export function EntryRow({ entry, exercise, current, marks, onOpen, onMove }: Props) {
  const name = exercise?.name ?? t.errors.unknownExercise
  return (
    <div className="entry-row" data-current={current || undefined}>
      <button
        type="button"
        className="entry-open"
        onClick={onOpen}
        disabled={!exercise}
        aria-current={current || undefined}
      >
        <span className="entry-name">{name}</span>
        {entry.sets.length ? (
          entry.sets.map((set) => (
            <span key={set.id} className="entry-set">
              {formatSet(set, exercise)}
              {exercise && marks.has(set.id) && <MarkBadge mark={marks.get(set.id)!} exercise={exercise} />}
              {set.note && <small>{set.note}</small>}
            </span>
          ))
        ) : (
          <span className="entry-set muted">{t.session.noSets}</span>
        )}
        {entry.note && <small className="entry-note">{entry.note}</small>}
      </button>
      {onMove && (
        <span className="move-buttons">
          <button type="button" className="icon-button" aria-label={t.session.moveUp(name)} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden />
          </button>
          <button type="button" className="icon-button" aria-label={t.session.moveDown(name)} onClick={() => onMove(1)}>
            <ArrowDown aria-hidden />
          </button>
        </span>
      )}
    </div>
  )
}
