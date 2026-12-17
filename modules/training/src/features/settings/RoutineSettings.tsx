import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import { orderRoutines } from '../../db/library'
import type { Routine } from '../../db/types'
import { usableItems } from '../../domain/routines'
import { t } from '../../i18n'
import { Plate } from '../../ui/Plate'
import { attempt } from '../../ui/toast'
import { RoutineDialog } from '../routines/RoutineDialog'

export function RoutineSettings() {
  const { routines, typeById, exerciseById } = useData()
  const [editing, setEditing] = useState<Routine | 'new' | null>(null)

  const move = (index: number, direction: -1 | 1) => {
    const ids = routines.map((routine) => routine.id)
    ;[ids[index], ids[index + direction]] = [ids[index + direction], ids[index]]
    void attempt(orderRoutines(ids))
  }

  return (
    <section>
      <h2>{t.routines.title}</h2>
      <p>{t.routines.text}</p>
      {routines.length > 0 && (
        <ul className="type-list">
          {routines.map((routine, index) => (
            <li key={routine.id}>
              <Plate type={typeById.get(routine.typeId)} />
              <span className="type-list-name">
                {routine.name}
                <small>{usableItems(routine, exerciseById).map((item) => exerciseById.get(item.exerciseId)!.name).join(', ')}</small>
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={t.session.moveUp(routine.name)}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp aria-hidden />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t.session.moveDown(routine.name)}
                disabled={index === routines.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown aria-hidden />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`${t.common.edit} ${routine.name}`}
                onClick={() => setEditing(routine)}
              >
                <Pencil aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="button" onClick={() => setEditing('new')}>
        <Plus aria-hidden />
        {t.routines.add}
      </button>
      {editing && <RoutineDialog routine={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}
