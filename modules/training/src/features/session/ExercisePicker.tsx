import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import type { Exercise } from '../../db/types'
import { NO_TYPE } from '../../domain/noType'
import { byName, findNameConflict, matchesSearch } from '../../domain/search'
import { usualExercises } from '../../domain/usual'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { hasMouse } from '../../ui/hooks'
import { ExerciseForm } from '../exercises/ExerciseForm'

interface Props {
  /** Its usual exercises come first. */
  typeId: string
  /** Exercises already in the session or the routine, and how to say so. */
  used: string[]
  usedLabel: string
  onPick: (exerciseId: string) => void
  onClose: () => void
}

/** Usual exercises first, then all others. A name that does not exist can be created on the spot. */
export function ExercisePicker({ typeId, used, usedLabel, onPick, onClose }: Props) {
  const { exercises, sessions, typeById } = useData()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const name = query.trim()
  const found = exercises.filter((exercise) => matchesSearch(exercise, query))
  const usual = usualExercises(found, sessions, typeId)
  const others = found.filter((exercise) => !exercise.archived && !usual.includes(exercise)).sort(byName)
  const archived = name ? found.filter((exercise) => exercise.archived).sort(byName) : []
  const first = usual[0] ?? others[0]
  const shared = { used, usedLabel, onPick }

  return (
    <Dialog title={t.picker.title} onClose={onClose} tall lightDismiss>
      <form
        className="search"
        onSubmit={(event) => {
          event.preventDefault()
          if (name && first) onPick(first.id)
          else if (name && !archived.length) setCreating(true)
        }}
      >
        <Search aria-hidden />
        <input
          type="search"
          aria-label={t.picker.search}
          placeholder={t.picker.search}
          autoFocus={hasMouse()}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </form>

      <PickList
        title={typeId === NO_TYPE.id ? t.session.usualWithoutType : t.picker.usual(typeById.get(typeId)?.name ?? t.errors.unknownType)}
        list={usual}
        {...shared}
      />
      <PickList title={name ? t.picker.results : t.picker.all} list={others} {...shared} />
      <PickList title={t.picker.archived} list={archived} {...shared} />
      {name && !found.length && <p className="hint">{t.picker.noResult}</p>}

      {!(name && findNameConflict(exercises, [name])) && (
        <button type="button" className="button button-wide" onClick={() => setCreating(true)}>
          <Plus aria-hidden />
          {name ? t.picker.create(name) : t.picker.createNew}
        </button>
      )}

      {creating && (
        <ExerciseForm initialName={name} typeId={typeId} onClose={() => setCreating(false)} onCreated={onPick} />
      )}
    </Dialog>
  )
}

interface PickListProps {
  title: string
  list: Exercise[]
  used: string[]
  usedLabel: string
  onPick: (exerciseId: string) => void
}

function PickList({ title, list, used, usedLabel, onPick }: PickListProps) {
  if (!list.length) return null
  return (
    <section>
      <h3>{title}</h3>
      <ul className="pick-list">
        {list.map((exercise) => (
          <li key={exercise.id}>
            <button type="button" onClick={() => onPick(exercise.id)}>
              <span>{exercise.name}</span>
              {used.includes(exercise.id) && <small>{usedLabel}</small>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
