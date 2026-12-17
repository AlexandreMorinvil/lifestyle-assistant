import { Check, ChevronUp, CircleCheck, History, Link2, Pencil, Plus, SquarePen, StickyNote, Trash2, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { logSet, removeEntry, removeSet, setEntryNote } from '../../db/sessions'
import type { Entry, Exercise, Session, SetRecord } from '../../db/types'
import { compareLoad, compareSets, isResult } from '../../domain/compare'
import { nextInSuperset } from '../../domain/entries'
import { formatAgo, formatDay, formatEarlier, formatSet } from '../../domain/format'
import { findLastTime, prefillSet, type LastTime } from '../../domain/prefill'
import { bestOf, resultsOf, type Done, type Mark } from '../../domain/progress'
import { cleanDraft } from '../../domain/setRules'
import { daysBetween } from '../../domain/time'
import { t } from '../../i18n'
import { NoteField } from '../../ui/controls'
import { hasMouse } from '../../ui/hooks'
import { attempt, showToast } from '../../ui/toast'
import { Compare, MarkBadge } from '../progress/Compare'
import { ExerciseProgress } from '../progress/ExerciseProgress'
import { ExerciseForm } from '../exercises/ExerciseForm'
import { clearDraft, readDraft, saveDraft } from './drafts'
import { EditSetDialog } from './EditSetDialog'
import { SetForm } from './SetForm'
import { SupersetDialog } from './SupersetDialog'
import { missingMessage } from './validation'

interface Props {
  session: Session
  entry: Entry
  exercise: Exercise
  marks: Map<string, Mark>
  onOpen: (entryId: string | null) => void
  onAddToSuperset: () => void
  /** Shown when the panel sits inside the list, on a phone. */
  collapsible: boolean
}

/** From this many days on, a lower result is expected. */
const BREAK_DAYS = 14

type Open = 'edit-exercise' | 'superset' | { set: SetRecord; number: number } | null

/** One exercise of a session: what was done last time, the sets so far, and the next set. */
export function EntryPanel({ session, entry, exercise, marks, onOpen, onAddToSuperset, collapsible }: Props) {
  const { sessions } = useData()
  const live = session.endedAt === null
  const lastTime = findLastTime(sessions, exercise.id, session)
  const best = useMemo(() => bestOf(resultsOf(sessions, exercise.id, session), exercise), [sessions, exercise, session])
  const away = lastTime ? daysBetween(new Date(lastTime.session.startedAt), new Date(session.startedAt)) : 0
  const [open, setOpen] = useState<Open>(null)
  // An exercise just added to a past session: its sets are written down one after the other.
  const [writing] = useState(!live && !entry.sets.length)
  const [editing, setEditing] = useState(live || writing)
  const [noteOpen, setNoteOpen] = useState(false)
  const [adding, setAdding] = useState(writing)
  const close = () => setOpen(null)

  const remove = async () => {
    const undo = await attempt(removeEntry(session.id, entry.id))
    if (undo) showToast(t.entry.removed(exercise.name), { undo })
  }

  return (
    <section className="panel" aria-label={exercise.name}>
      <header className="panel-header">
        <h2>{exercise.name}</h2>
        <button
          type="button"
          className="text-button edit-entry"
          onClick={() => {
            setNoteOpen(false)
            setEditing(!editing)
          }}
        >
          {editing ? <Check aria-hidden /> : <Pencil aria-hidden />}
          {editing ? t.entry.done : t.common.edit}
        </button>
        {collapsible && (
          <button type="button" className="icon-button" onClick={() => onOpen(null)} aria-label={t.entry.collapse}>
            <ChevronUp aria-hidden />
          </button>
        )}
      </header>
      {exercise.note && <p className="permanent-note">{exercise.note}</p>}

      {live || adding ? (
        <Composer
          // A new set, or a changed exercise, starts from fresh values.
          key={`${entry.sets.length}:${exercise.updatedAt}`}
          editing={editing}
          session={session}
          entry={entry}
          exercise={exercise}
          lastTime={lastTime?.sets ?? []}
          onLogged={() => {
            if (live) onOpen(nextInSuperset(session.entries, entry.id))
            else if (!writing) setAdding(false)
          }}
        />
      ) : editing && (
        <button type="button" className="button" onClick={() => setAdding(true)}>
          {t.entry.addSet}
        </button>
      )}

      {!editing ? (
        entry.note && (
          <div className="note-field">
            <h3><StickyNote aria-hidden />{t.entry.note}</h3>
            <p>{entry.note}</p>
          </div>
        )
      ) : entry.note || noteOpen ? (
        <NoteField
          label={t.entry.note}
          value={entry.note}
          autoFocus={noteOpen}
          onSave={(note) => void attempt(setEntryNote(session.id, entry.id, note))}
        />
      ) : (
        <button type="button" className="text-button session-note-button" onClick={() => setNoteOpen(true)}>
          <StickyNote aria-hidden />
          {t.entry.note}
          <Plus aria-hidden />
        </button>
      )}

      {entry.sets.length > 0 && (
        <div className="today-sets">
          <h3><CircleCheck aria-hidden />{t.entry.today}</h3>
          <ol>
            {entry.sets.map((set, index) => {
              const content = (
                <>
                  <span className="set-number">{index + 1}</span>
                  <span className="set-text">
                    {formatSet(set, exercise)}
                    {set.note && <small>{set.note}</small>}
                    <SetProgress
                      set={set}
                      index={index}
                      exercise={exercise}
                      // For the only set of a past session, the comparison below says the same.
                      lastTime={!live && entry.sets.length === 1 ? [] : (lastTime?.sets ?? [])}
                      mark={marks.get(set.id)}
                    />
                  </span>
                </>
              )
              return (
                <li key={set.id}>
                  {editing ? (
                    <button
                      type="button"
                      className="logged-set"
                      onClick={() => setOpen({ set, number: index + 1 })}
                      aria-label={`${t.entry.editSet(index + 1)}: ${formatSet(set, exercise)}`}
                    >
                      {content}
                      <Pencil aria-hidden />
                    </button>
                  ) : (
                    <div className="logged-set">{content}</div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}

      <BestSet
        entry={entry}
        exercise={exercise}
        lastTime={lastTime}
        best={best}
        // In the middle of an exercise, a lower result may only mean that the heavy set is still to come.
        complete={!live || entry.sets.length >= (lastTime?.sets.length ?? 0)}
      />

      <div className="exercise-history">
        <div className="last-time">
          {lastTime ? (
            <>
              <h3>
                <History aria-hidden />
                {t.entry.lastTime(formatDay(lastTime.session.startedAt))}
                {' · '}
                {live ? formatAgo(lastTime.session.startedAt) : formatEarlier(lastTime.session.startedAt, session.startedAt)}
              </h3>
              <ol>
                {lastTime.sets.map((set, index) => (
                  <li key={set.id} data-current={((live || adding) && index === entry.sets.length) || undefined}>
                    {formatSet(set, exercise)}
                    {set.id === best?.set.id && <span className="badge">{t.entry.bestBadge}</span>}
                    {set.note && <small>{set.note}</small>}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="hint">{t.entry.firstTime}</p>
          )}
        </div>
        {best && best.session.id !== lastTime?.session.id && (
          <div className="last-time">
            <h3><Trophy aria-hidden />{t.entry.best(formatDay(best.session.startedAt))}</h3>
            <p>
              {formatSet(best.set, exercise)}
              {best.set.note && <small>{best.set.note}</small>}
            </p>
          </div>
        )}
        {away >= BREAK_DAYS && <p className="hint">{t.entry.afterBreak(t.format.gap(away))}</p>}
      </div>

      {editing && (
        <footer className="panel-actions">
          <button type="button" className="text-button" onClick={() => setOpen('superset')}>
            <Link2 aria-hidden />
            {t.entry.superset}
          </button>
          <button type="button" className="text-button" onClick={() => setOpen('edit-exercise')}>
            <Pencil aria-hidden />
            {t.entry.editExercise}
          </button>
          <button type="button" className="text-button text-danger" onClick={() => void remove()}>
            <Trash2 aria-hidden />
            {t.entry.remove}
          </button>
        </footer>
      )}

      <ExerciseProgress exercise={exercise} sessionId={session.id} />

      {open === 'edit-exercise' && <ExerciseForm exercise={exercise} onClose={close} />}
      {open === 'superset' && (
        <SupersetDialog session={session} entry={entry} name={exercise.name} onClose={close} onAddOther={onAddToSuperset} />
      )}
      {open !== null && typeof open === 'object' && (
        <EditSetDialog
          sessionId={session.id}
          entryId={entry.id}
          exercise={exercise}
          set={open.set}
          number={open.number}
          onClose={close}
        />
      )}
    </section>
  )
}

interface SetProgressProps {
  set: SetRecord
  index: number
  exercise: Exercise
  lastTime: SetRecord[]
  mark: Mark | undefined
}

/** A set against one with the same weight last time. With another weight, only the best sets are compared. */
function SetProgress({ set, index, exercise, lastTime, mark }: SetProgressProps) {
  const alike = (other: SetRecord | undefined) =>
    other !== undefined && isResult(other) && isResult(set) && compareLoad(set, other, exercise).order === 0
  const other = alike(lastTime[index]) ? lastTime[index] : lastTime.find(alike)
  if (!other && !mark) return null
  return (
    <span className="set-progress">
      {other && <Compare comparison={compareSets(set, other, exercise)} sinceLastTime />}
      {mark && <MarkBadge mark={mark} exercise={exercise} />}
    </span>
  )
}

interface BestSetProps {
  entry: Entry
  exercise: Exercise
  lastTime: LastTime | undefined
  best: Done | undefined
  complete: boolean
}

/** The best set of this session against the best one of last time, and the best one ever before. */
function BestSet({ entry, exercise, lastTime, best, complete }: BestSetProps) {
  const pickBest = (sets: SetRecord[]) => bestOf(sets.filter(isResult).map((set) => ({ set })), exercise)?.set
  const own = pickBest(entry.sets)
  if (!own || !best) return null
  const last = lastTime && pickBest(lastTime.sets)
  const isBoth = last?.id === best.set.id
  const rows: [string, SetRecord][] = []
  if (last) rows.push([isBoth ? t.entry.withBoth : t.entry.withLastTime, last])
  if (!isBoth) rows.push([t.entry.withBest(formatDay(best.session.startedAt)), best.set])
  const shown = rows
    .map(([label, other]) => ({ label, comparison: compareSets(own, other, exercise) }))
    .filter(({ comparison: { order } }) => complete || (order !== null && order >= 0))
  if (!shown.length) return null
  return (
    <div className="best-set">
      <h3><Trophy aria-hidden />{t.entry.bestSet}</h3>
      <dl>
        {shown.map(({ label, comparison }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Compare comparison={comparison} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** A second press this soon is a double tap, and would log a set that was never done. */
const DOUBLE_TAP = 600
let lastLogAt = 0

interface ComposerProps {
  editing: boolean
  session: Session
  entry: Entry
  exercise: Exercise
  lastTime: SetRecord[]
  onLogged: () => void
}

/** The next set, ready to log with the values from last time. */
function Composer({ editing, session, entry, exercise, lastTime, onLogged }: ComposerProps) {
  const setIndex = entry.sets.length
  const live = session.endedAt === null
  const [draft, setDraft] = useState(() => readDraft(entry.id, setIndex) ?? prefillSet(exercise, lastTime, entry.sets))
  const [error, setError] = useState<string | null>(null)

  if (!editing) {
    if (!live) return null
    const summary = formatSet(draft, exercise)
    return (
      <div className="next-set">
        <h3>{t.entry.nextSet(setIndex + 1)}</h3>
        <p>{summary || t.entry.emptySet}</p>
        {draft.note && <small>{draft.note}</small>}
      </div>
    )
  }

  const log = async () => {
    const missing = missingMessage(draft, exercise)
    if (missing) return setError(missing)
    if (Date.now() - lastLogAt < DOUBLE_TAP) return
    lastLogAt = Date.now()

    const setId = await attempt(logSet(session.id, entry.id, cleanDraft(draft, exercise), live))
    if (!setId) return
    clearDraft(entry.id)
    showToast(t.entry.setLogged(exercise.name, setIndex + 1), {
      undo: async () => {
        await removeSet(session.id, entry.id, setId)
      },
    })
    onLogged()
  }

  return (
    <form
      className="composer"
      aria-label={t.entry.set(setIndex + 1)}
      onSubmit={(event) => {
        event.preventDefault()
        void log()
      }}
      onKeyDown={(event) => {
        // On a screen keyboard, Enter means "done typing". It must not log a set.
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement) || hasMouse()) return
        event.preventDefault()
        event.target.blur()
      }}
    >
      <div className="composer-heading">
        <h3><SquarePen aria-hidden />{t.entry.set(setIndex + 1)}</h3>
        {lastTime[setIndex] && (
          <p>{t.entry.withLastTime} · {formatSet(lastTime[setIndex], exercise)}</p>
        )}
      </div>
      <SetForm
        exercise={exercise}
        draft={draft}
        lastTime={lastTime[setIndex]}
        onChange={(next) => {
          setDraft(next)
          setError(null)
          if (live) saveDraft(entry.id, setIndex, next)
        }}
      />
      <div className="log-bar">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button-primary button-log">
          {t.entry.logSet(setIndex + 1)}
        </button>
      </div>
    </form>
  )
}
