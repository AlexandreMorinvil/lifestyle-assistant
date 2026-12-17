import { findNameConflict, normalize } from '../domain/search'
import { daysBetween } from '../domain/time'
import { t } from '../i18n'
import { recordChange } from '../sync/outbox'
import type { Backup } from './backup'
import type { TrackerDb } from './db'
import type { Exercise, Session, SessionType } from './types'

export interface ImportPlan {
  sessions: Session[]
  exercises: Exercise[]
  sessionTypes: SessionType[]
  /** Sessions of the file that the app already has. They are left as they are. */
  alreadyThere: number
  /** Exercises that count weight or sides differently in the app than in the file. */
  different: string[]
}

/**
 * Works out what a file would add. Nothing already in the app is changed: not a session that
 * was corrected since an earlier import, nor an exercise that was renamed.
 */
export async function planImport(db: TrackerDb, { data }: Backup): Promise<ImportPlan> {
  const [knownSessions, knownExercises, knownTypes] = await Promise.all([
    db.sessions.toArray(),
    db.exercises.toArray(),
    db.sessionTypes.toArray(),
  ])
  const knownIds = new Set(knownSessions.map((session) => session.id))
  // Only one session can be active, so one that was still running in the file is left out.
  const finished = data.sessions.filter((session) => session.endedAt !== null)
  const added = finished.filter((session) => !knownIds.has(session.id))

  const exercises = matchRecords(
    data.exercises,
    new Set(added.flatMap((session) => session.entries.map((entry) => entry.exerciseId))),
    knownExercises,
    (exercise) => findNameConflict(knownExercises, [exercise.name, ...exercise.aliases]),
  )
  const types = matchRecords(
    data.sessionTypes,
    new Set(added.map((session) => session.typeId)),
    knownTypes,
    (type) => knownTypes.find((known) => normalize(known.name) === normalize(type.name)),
  )

  const sessions = added.map((session) => {
    const typeId = types.idFor(session.typeId)
    const twin = knownSessions.some(
      (known) => known.typeId === typeId && daysBetween(new Date(known.startedAt), new Date(session.startedAt)) === 0,
    )
    return {
      ...session,
      typeId,
      entries: session.entries.map((entry) => ({ ...entry, exerciseId: exercises.idFor(entry.exerciseId) })),
      review: twin ? [...session.review, t.importing.twin] : session.review,
    }
  })

  return {
    sessions,
    exercises: exercises.missing,
    sessionTypes: types.missing,
    alreadyThere: finished.length - added.length,
    different: exercises.matched
      .filter(([a, b]) => a.weightMode !== b.weightMode || a.repsPerSide !== b.repsPerSide)
      .map(([, known]) => known.name),
  }
}

/** Finds each used record in the app, first by id and then by name. What is not found has to be added. */
function matchRecords<T extends { id: string }>(
  fromFile: T[],
  used: Set<string>,
  known: T[],
  findByName: (record: T) => T | undefined,
) {
  const byId = new Map(known.map((record) => [record.id, record]))
  const ids = new Map<string, string>()
  const matched: [T, T][] = []
  const missing: T[] = []
  for (const record of fromFile) {
    if (!used.has(record.id)) continue
    const match = byId.get(record.id) ?? findByName(record)
    if (match) matched.push([record, match])
    else missing.push(record)
    ids.set(record.id, (match ?? record).id)
  }
  return { matched, missing, idFor: (id: string) => ids.get(id) ?? id }
}

const ids = (records: { id: string }[]) => records.map((record) => record.id)

/** Adds the sessions of a file in one transaction. The returned function takes them out again. */
export async function importSessions(db: TrackerDb, backup: Backup): Promise<{ added: number; undo: () => Promise<void> }> {
  const tables = [db.sessionTypes, db.exercises, db.sessions, db.routines, db.plans, db.outbox]
  // Planned again inside the transaction: another tab may have changed something since the question was shown.
  const plan = await db.transaction('rw', tables, async () => {
    const current = await planImport(db, backup)
    await db.sessionTypes.bulkAdd(current.sessionTypes)
    await db.exercises.bulkAdd(current.exercises)
    await db.sessions.bulkAdd(current.sessions)
    await recordChange(db, 'sessionTypes', ids(current.sessionTypes), 'add')
    await recordChange(db, 'exercises', ids(current.exercises), 'add')
    await recordChange(db, 'sessions', ids(current.sessions), 'add')
    return current
  })
  return {
    added: plan.sessions.length,
    undo: () =>
      db.transaction('rw', tables, async () => {
        await db.sessions.bulkDelete(ids(plan.sessions))
        await recordChange(db, 'sessions', ids(plan.sessions))
        // Keep what another session, a routine or a plan has started to use in the meantime.
        const rest = await db.sessions.toArray()
        const saved = [...(await db.routines.toArray()), ...(await db.plans.toArray())]
        const lists = [...rest.map((session) => session.entries), ...saved.map(({ items }) => items)]
        const usedExercises = new Set(lists.flat().map((entry) => entry.exerciseId))
        const usedTypes = new Set([...rest, ...saved].map(({ typeId }) => typeId))
        const exercises = ids(plan.exercises).filter((id) => !usedExercises.has(id))
        const types = ids(plan.sessionTypes).filter((id) => !usedTypes.has(id))
        await db.exercises.bulkDelete(exercises)
        await db.sessionTypes.bulkDelete(types)
        await recordChange(db, 'exercises', exercises)
        await recordChange(db, 'sessionTypes', types)
      }),
  }
}
