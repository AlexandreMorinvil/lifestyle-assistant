import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { useData } from '../../db/DataProvider'
import type { RoutineItem } from '../../db/types'
import { moveEntry, tidySupersets } from '../../domain/entries'
import { t } from '../../i18n'
import { supersetClass } from '../session/EntryRow'

interface Props {
  items: RoutineItem[]
  onChange: (items: RoutineItem[]) => void
  /** Shown when there are none. */
  empty: string
}

/** The exercises of a routine or a plan, to put in order or take out. */
export function ItemList({ items, onChange, empty }: Props) {
  const { exerciseById } = useData()
  if (!items.length) return <p className="muted">{empty}</p>
  return (
    <>
      <ol className="routine-items">
        {items.map((item, index) => {
          const exercise = exerciseById.get(item.exerciseId)
          const name = exercise?.name ?? t.errors.unknownExercise
          return (
            <li key={item.id} className={supersetClass(items, index)}>
              <span>
                {name}
                {exercise?.archived && <small>{t.exercises.archivedBadge}</small>}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={t.session.moveUp(name)}
                disabled={index === 0}
                onClick={() => onChange(moveEntry(items, item.id, -1))}
              >
                <ArrowUp aria-hidden />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t.session.moveDown(name)}
                disabled={index === items.length - 1}
                onClick={() => onChange(moveEntry(items, item.id, 1))}
              >
                <ArrowDown aria-hidden />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t.routines.removeExercise(name)}
                onClick={() => onChange(tidySupersets(items.filter((other) => other.id !== item.id)))}
              >
                <X aria-hidden />
              </button>
            </li>
          )
        })}
      </ol>
      {items.some((item) => exerciseById.get(item.exerciseId)?.archived) && <p className="hint">{t.routines.archived}</p>}
    </>
  )
}
