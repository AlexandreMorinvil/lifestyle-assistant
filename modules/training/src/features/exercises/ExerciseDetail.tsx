import { Dumbbell, ArrowUpRight, Archive, ArchiveRestore, ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import { deleteExercise, updateExercise } from '../../db/library'
import type { Entry, Session, Exercise } from '../../db/types'
import { formatBar, formatDay, formatSeconds, formatSet } from '../../domain/format'
import { t } from '../../i18n'
import { EmptyState, NoteField } from '../../ui/controls'
import { Plate } from '../../ui/Plate'
import { linkTo, replaceRoute } from '../../ui/router'
import { attempt, showToast } from '../../ui/toast'
import { ExerciseProgress } from '../progress/ExerciseProgress'
import { ExerciseForm } from './ExerciseForm'

function describe(exercise: Exercise): string {
  const { measures } = exercise
  const usesLoad = measures.includes('weight') || measures.includes('assist')
  return [
    measures.map((measure) => t.measures[measure]).join(', '),
    usesLoad && t.units[exercise.unit],
    measures.includes('weight') && exercise.weightMode !== 'total' && t.weightModes[exercise.weightMode].toLowerCase(),
    measures.includes('weight') && exercise.bar && formatBar(exercise.bar),
    exercise.repsPerSide && t.exerciseForm.repsPerSide.toLowerCase(),
    exercise.rest !== undefined && (exercise.rest ? t.rest.describe(formatSeconds(exercise.rest)) : t.rest.modes.none.toLowerCase()),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function ExerciseDetail({ id, back }: { id: string; back?: boolean }) {
  const { exerciseById, sessions, routines, plans, typeById } = useData()
  const [editing, setEditing] = useState(false)
  const exercise = exerciseById.get(id)
  if (!exercise) return <EmptyState title={t.exercises.notFound} />

  const past = sessions
    .map((session) => ({ session, entries: session.entries.filter((e) => e.exerciseId === id && e.sets.length) }))
    .filter(({ entries }) => entries.length > 0)
  const used =
    sessions.some((session) => session.entries.some((entry) => entry.exerciseId === id)) ||
    [...routines, ...plans].some(({ items }) => items.some((item) => item.exerciseId === id))

  const setArchived = async (archived: boolean) => {
    const done = await attempt(updateExercise(id, { archived }).then(() => true))
    if (!done) return
    const message = archived ? t.exercises.archivedToast : t.exercises.unarchivedToast
    showToast(message(exercise.name), { undo: () => updateExercise(id, { archived: !archived }) })
  }

  const remove = async () => {
    const undo = await attempt(deleteExercise(id))
    if (!undo) return
    replaceRoute('exercises')
    showToast(t.exercises.deletedToast(exercise.name), { undo })
  }

  return (
    <article className="exercise-detail">
      <div className="title-row">
        {back && (
          <a className="icon-button" href={linkTo('exercises')} aria-label={t.common.back}>
            <ArrowLeft aria-hidden />
          </a>
        )}
        <h1>{exercise.name}</h1>
        {exercise.archived && <span className="badge">{t.exercises.archivedBadge}</span>}
      </div>
      <ExerciseHeading exercise={exercise} past={past} />
      <details className="exercise-options">
        <summary>Exercise settings and notes</summary>
        <p className="muted">{describe(exercise)}</p>
        {exercise.aliases.length > 0 && (
          <p className="muted">
            {t.exercises.aliases}: {exercise.aliases.join(', ')}
          </p>
        )}
        <div className="button-row">
          <button type="button" className="button" onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
            {t.common.edit}
          </button>
          <button type="button" className="button" onClick={() => void setArchived(!exercise.archived)}>
            {exercise.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {exercise.archived ? t.exercises.unarchive : t.exercises.archive}
          </button>
          {!used && (
            <button type="button" className="button button-danger" onClick={() => void remove()}>
              <Trash2 aria-hidden />
              {t.exercises.delete}
            </button>
          )}
        </div>

        <NoteField
          label={t.exercises.permanentNote}
          placeholder={t.exercises.permanentNoteHint}
          value={exercise.note}
          onSave={(note) => void attempt(updateExercise(id, { note }))}
        />
      </details>
      {past.length > 0 && (
        <>
          <h2>{t.progress.title}</h2>
          <ExerciseProgress exercise={exercise} />
        </>
      )}

      <h2>{t.exercises.pastSets}</h2>
      {!past.length && <p className="muted">{t.exercises.noPastSets}</p>}
      <ol className="past-sets">
        {past.map(({ session, entries }) => (
          <li key={session.id}>
            <a href={linkTo('session', session.id)}>
              <Plate type={typeById.get(session.typeId)} size={20} />
              {formatDay(session.startedAt)}
            </a>
            <div>
              {entries.map((entry) => (
                <div key={entry.id}>
                  <ol>
                    {entry.sets.map((set) => (
                      <li key={set.id}>
                        {formatSet(set, exercise)}
                        {set.note && <small>{set.note}</small>}
                      </li>
                    ))}
                  </ol>
                  {entry.note && <small className="entry-note">{entry.note}</small>}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {editing && <ExerciseForm exercise={exercise} onClose={() => setEditing(false)} />}
    </article>
  )
}

function ExerciseHeading({ exercise, past }: { exercise: Exercise; past: { session: Session; entries: Entry[] }[] }) {
  if (!past.length) return null
  const { session, entries } = past[0]
  return (
    <a className="last-result" href={linkTo('session', session.id)}>
      <span className="eyebrow">
        <Dumbbell />
        Last session · {formatDay(session.startedAt)}
      </span>
      <strong>{formatSet(entries[0].sets[0], exercise)}</strong>
      <small>
        First of {entries.reduce((n, e) => n + e.sets.length, 0)} sets · {past.length} sessions recorded <ArrowUpRight />
      </small>
    </a>
  )
}
