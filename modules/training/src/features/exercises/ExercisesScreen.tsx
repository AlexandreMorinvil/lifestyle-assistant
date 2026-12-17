import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import { formatAgo } from '../../domain/format'
import { byName, matchesSearch } from '../../domain/search'
import { t } from '../../i18n'
import { EmptyState, Segmented } from '../../ui/controls'
import { useWide } from '../../ui/hooks'
import { linkTo, navigate } from '../../ui/router'
import { ExerciseDetail } from './ExerciseDetail'
import { ExerciseForm } from './ExerciseForm'

/** A list and one exercise: side by side on a computer, one after the other on a phone. */
export function ExercisesScreen({ id }: { id: string | undefined }) {
  const { exercises, sessions } = useData()
  const wide = useWide()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'active' | 'archived'>('active')
  const [creating, setCreating] = useState(false)

  if (id && !wide)
    return (
      <main className="page">
        <ExerciseDetail key={id} id={id} back />
      </main>
    )

  const lastDone = new Map<string, string>()
  for (const session of sessions)
    for (const entry of session.entries)
      if (entry.sets.length && !lastDone.has(entry.exerciseId)) lastDone.set(entry.exerciseId, session.startedAt)

  const archivedCount = exercises.filter((exercise) => exercise.archived).length
  const shown = exercises
    .filter((exercise) => exercise.archived === (view === 'archived') && matchesSearch(exercise, query))
    .sort((a, b) => (lastDone.get(b.id) ?? '').localeCompare(lastDone.get(a.id) ?? '') || byName(a, b))

  return (
    <main className={wide ? 'page exercise-columns' : 'page'}>
      <div className="exercise-index">
        <div className="title-row">
          <h1>{t.exercises.title}</h1>
          <button type="button" className="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            {t.exercises.create}
          </button>
        </div>
        <div className="search">
          <Search aria-hidden />
          <input
            type="search"
            aria-label={t.exercises.search}
            placeholder={t.exercises.search}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        {(archivedCount > 0 || view === 'archived') && (
          <Segmented
            label={t.history.filter}
            value={view}
            options={[
              { value: 'active', label: t.exercises.active },
              { value: 'archived', label: t.exercises.showArchived(archivedCount) },
            ]}
            onChange={setView}
          />
        )}
        {!shown.length && <EmptyState>{query ? t.exercises.noResult : t.exercises.noArchived}</EmptyState>}
        <ul className="pick-list">
          {shown.map((exercise) => {
            const last = lastDone.get(exercise.id)
            return (
              <li key={exercise.id}>
                <a href={linkTo('exercises', exercise.id)} aria-current={exercise.id === id ? 'page' : undefined}>
                  <span>{exercise.name}</span>
                  <small>{last ? formatAgo(last) : t.exercises.never}</small>
                </a>
              </li>
            )
          })}
        </ul>
      </div>
      {wide && (
        <div className="exercise-detail-column">
          {id ? <ExerciseDetail key={id} id={id} /> : <EmptyState>{t.exercises.select}</EmptyState>}
        </div>
      )}
      {creating && <ExerciseForm onClose={() => setCreating(false)} onCreated={(created) => navigate('exercises', created)} />}
    </main>
  )
}
