import { ArrowLeft, ListPlus, Pencil, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { updateExercise } from '../../db/library'
import { addEntry, deleteSession, setEntries } from '../../db/sessions'
import type { Session } from '../../db/types'
import { moveEntry, setSuperset } from '../../domain/entries'
import { formatDay, formatDuration, formatLongDay, formatTime } from '../../domain/format'
import { newId } from '../../domain/id'
import { NO_TYPE } from '../../domain/noType'
import { marksOf } from '../../domain/progress'
import { durationMs, formatClock } from '../../domain/time'
import { usualExercises } from '../../domain/usual'
import { t } from '../../i18n'
import { EmptyState, Segmented } from '../../ui/controls'
import { useNow, useWide } from '../../ui/hooks'
import { Plate } from '../../ui/Plate'
import { linkTo, replaceRoute } from '../../ui/router'
import { attempt, showToast } from '../../ui/toast'
import { RoutineDialog } from '../routines/RoutineDialog'
import { DetailsDialog } from './DetailsDialog'
import { readOpenEntry, saveOpenEntry } from './drafts'
import { EndDialog } from './EndDialog'
import { EntryPanel } from './EntryPanel'
import { EntryRow, supersetClass } from './EntryRow'
import { ExercisePicker } from './ExercisePicker'
import { RestBar } from './Rest'
import { OriginalText, ReviewCard } from './Review'

const QUICK_PICKS = 6

export function SessionScreen({ id }: { id: string }) {
  const session = useData().sessions.find((candidate) => candidate.id === id)
  return session ? (
    <SessionView session={session} key={id} />
  ) : (
    <main className="page">
      <EmptyState title={t.session.notFound} />
      <a className="button" href={linkTo()}>
        {t.nav.today}
      </a>
    </main>
  )
}

type Open = 'end' | 'details' | 'routine' | { picker: true; supersetWith?: string } | null

/** The active session, or a past one: the same screen, where a past session has an end time and no clock. */
function SessionView({ session }: { session: Session }) {
  const { exercises, sessions, typeById, exerciseById } = useData()
  const wide = useWide()
  const live = session.endedAt === null
  const type = typeById.get(session.typeId)
  const typeName = type?.name ?? t.errors.unknownType
  const { entries } = session

  const [open, setOpen] = useState<Open>(null)
  const [reordering, setReordering] = useState(false)
  const [chosenId, setChosenId] = useState<string | null>(() => (live ? (readOpenEntry() ?? null) : null))
  const close = () => setOpen(null)
  // Imported sessions keep the text they come from. It opens first while there is something to check, or nothing else to show.
  const { original } = session
  const inReview = session.review.length > 0
  const [showOriginal, setShowOriginal] = useState(inReview || !entries.length)

  // A wide screen always has room for one exercise. A session just started from a routine begins with the first.
  const started = entries.some((entry) => entry.sets.length > 0)
  const fallback = wide ? (live && started ? entries.at(-1) : entries[0]) : undefined
  const current = entries.find((entry) => entry.id === chosenId) ?? fallback
  const currentExercise = current && exerciseById.get(current.exerciseId)

  const choose = (entryId: string | null) => {
    setChosenId(entryId)
    setShowOriginal(false)
    if (live) saveOpenEntry(entryId)
  }

  // On a phone, bring the exercise that was just opened to the top, and again for its next set.
  const setCount = current?.sets.length
  const currentRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!wide && chosenId) currentRef.current?.scrollIntoView({ block: 'start' })
  }, [chosenId, wide, setCount])

  const pick = async (exerciseId: string, supersetWith?: string) => {
    close()
    const existing = entries.find((entry) => entry.exerciseId === exerciseId)
    if (existing) {
      const partner = entries.find((entry) => entry.id === supersetWith)
      if (partner && partner !== existing) {
        const linked = entries.filter((e) => partner.supersetId && e.supersetId === partner.supersetId && e !== partner)
        const ids = [...linked.map((entry) => entry.id), existing.id]
        await attempt(setEntries(session.id, (list) => setSuperset(list, partner.id, ids, newId())))
      }
      choose(existing.id)
      return
    }
    if (exerciseById.get(exerciseId)?.archived) await attempt(updateExercise(exerciseId, { archived: false }))
    const entryId = await attempt(addEntry(session.id, exerciseId, supersetWith))
    if (entryId) choose(entryId)
  }

  const remove = async () => {
    close()
    const undo = await attempt(deleteSession(session.id))
    if (!undo) return
    if (live) saveOpenEntry(null)
    replaceRoute(...(live ? [] : ['history']))
    showToast(live ? t.session.discarded : t.session.deleted, { undo })
  }

  const marks = useMemo(() => marksOf(session, sessions, exerciseById), [session, sessions, exerciseById])

  const added = new Set(entries.map((entry) => entry.exerciseId))
  const quickPicks = live
    ? usualExercises(exercises, sessions, session.typeId)
        .filter((exercise) => !added.has(exercise.id))
        .slice(0, QUICK_PICKS)
    : []

  const panel = current && currentExercise && (
    <EntryPanel
      key={`${current.id}:${live}`}
      session={session}
      entry={current}
      exercise={currentExercise}
      marks={marks}
      onOpen={choose}
      onAddToSuperset={() => setOpen({ picker: true, supersetWith: current.id })}
      collapsible={!wide}
    />
  )

  const subtitle = [live ? t.session.started(formatTime(session.startedAt)) : formatDay(session.startedAt), session.place]

  return (
    <>
      <header className="session-bar">
        <a className="icon-button" href={linkTo(...(live ? [] : inReview ? ['history', 'review'] : ['history']))} aria-label={t.common.back}>
          <ArrowLeft aria-hidden />
        </a>
        <Plate type={type} size={34} />
        <h1>
          <button type="button" className="session-title" onClick={() => setOpen('details')} title={t.session.details}>
            <span className="session-name">
              {typeName}
              <Pencil aria-hidden />
            </span>
            <span>{subtitle.filter(Boolean).join(' · ')}</span>
          </button>
        </h1>
        {live && (
          <>
            <Elapsed startedAt={session.startedAt} />
            <button type="button" className="button button-end" onClick={() => setOpen('end')}>
              {t.session.end}
            </button>
          </>
        )}
      </header>
      {live && <RestBar session={session} exercise={currentExercise} />}

      <main className="page session-page">
        {!live && <PastSummary session={session} />}
        {inReview && <ReviewCard session={session} />}
        {original && !wide && (
          <details className="original-fold" open={inReview}>
            <summary>{t.review.original}</summary>
            <OriginalText text={original} />
          </details>
        )}

        <div className={wide ? 'session-columns' : undefined}>
          <div className="session-list">
            {entries.length > 1 && (
              <button type="button" className="text-button reorder" onClick={() => setReordering(!reordering)}>
                {reordering ? t.session.reorderDone : t.session.reorder}
              </button>
            )}
            {!entries.length && (
              <EmptyState title={live ? t.session.emptyTitle : undefined}>
                {live ? t.session.emptyText : t.session.emptyPast}
              </EmptyState>
            )}
            <ol className="entries">
              {entries.map((entry, index) => (
                <li
                  key={entry.id}
                  ref={entry === current ? currentRef : undefined}
                  className={supersetClass(entries, index)}
                >
                  {entry === current && panel && !wide && !reordering ? (
                    panel
                  ) : (
                    <EntryRow
                      entry={entry}
                      exercise={exerciseById.get(entry.exerciseId)}
                      marks={marks}
                      current={entry === current && wide && !(original && showOriginal)}
                      onOpen={() => {
                        setReordering(false)
                        choose(entry.id)
                      }}
                      onMove={
                        reordering
                          ? (direction) =>
                              void attempt(setEntries(session.id, (list) => moveEntry(list, entry.id, direction)))
                          : undefined
                      }
                    />
                  )}
                </li>
              ))}
            </ol>

            <button type="button" className="button button-wide" onClick={() => setOpen({ picker: true })}>
              <Plus aria-hidden />
              {t.session.addExercise}
            </button>
            {quickPicks.length > 0 && (
              <section className="quick-picks">
                <h2>{type === NO_TYPE ? t.session.usualWithoutType : t.session.usualFor(typeName)}</h2>
                <div className="chip-row">
                  {quickPicks.map((exercise) => (
                    <button key={exercise.id} type="button" className="chip" onClick={() => void pick(exercise.id)}>
                      {exercise.name}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {entries.length > 0 && (
              <button type="button" className="text-button save-routine" onClick={() => setOpen('routine')}>
                <ListPlus aria-hidden />
                {t.session.saveAsRoutine}
              </button>
            )}
          </div>
          {wide && (
            <div className="session-detail" key={current?.id}>
              {original && (
                <Segmented
                  label={t.review.view}
                  value={showOriginal ? 'original' : 'exercise'}
                  options={[
                    { value: 'original', label: t.review.original },
                    { value: 'exercise', label: t.review.exercise },
                  ]}
                  onChange={(value) => setShowOriginal(value === 'original')}
                />
              )}
              {original && showOriginal ? (
                <OriginalText text={original} />
              ) : (
                (panel ?? <EmptyState>{t.session.selectExercise}</EmptyState>)
              )}
            </div>
          )}
        </div>
      </main>

      {open === 'end' && (
        <EndDialog
          session={session}
          onClose={close}
          onDiscard={() => void remove()}
          onEnded={() => {
            // Show the summary at the top, with every exercise closed.
            setChosenId(null)
            window.scrollTo(0, 0)
          }}
        />
      )}
      {open === 'details' && <DetailsDialog session={session} onClose={close} onDelete={() => void remove()} />}
      {open !== null && typeof open === 'object' && (
        <ExercisePicker
          typeId={session.typeId}
          used={entries.map((entry) => entry.exerciseId)}
          usedLabel={t.picker.inSession}
          onClose={close}
          onPick={(id) => void pick(id, open.supersetWith)}
        />
      )}
      {open === 'routine' && <RoutineDialog from={session} onClose={close} />}
    </>
  )
}

function Elapsed({ startedAt }: { startedAt: string }) {
  const now = useNow(1000)
  return (
    <span className="elapsed" role="timer" aria-label={t.session.elapsed}>
      {formatClock(now.getTime() - Date.parse(startedAt))}
    </span>
  )
}

function PastSummary({ session }: { session: Session }) {
  const { startedAt, endedAt, timeKnown } = session
  const done = session.entries.filter((entry) => entry.sets.length > 0)
  const time =
    timeKnown && endedAt
      ? `${formatTime(startedAt)} – ${formatTime(endedAt)} (${formatDuration(durationMs(startedAt, endedAt))})`
      : t.session.durationUnknown
  return (
    <div className="past-summary">
      <p className="past-date">{formatLongDay(startedAt)}</p>
      <p>
        {time} ·{' '}
        {t.session.summary(
          done.length,
          done.reduce((sum, entry) => sum + entry.sets.length, 0),
        )}
      </p>
      {session.note && <p className="session-note">{session.note}</p>}
    </div>
  )
}
