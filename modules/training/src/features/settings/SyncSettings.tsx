import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { db } from '../../db/db'
import type { BodyWeight, Exercise, Plan, Routine, Session, SessionType, Settings } from '../../db/types'
import { formatDay, formatSeconds, formatSet, formatTime } from '../../domain/format'
import { noonOf } from '../../domain/plans'
import { t } from '../../i18n'
import { bringBack, usefulVersions } from '../../sync/bringBack'
import { keyOf } from '../../sync/outbox'
import type { AnyRecord, Replaced } from '../../sync/protocol'
import { remote } from '../../sync/remote'
import { syncFromButton, useSyncStatus, type SyncStatus } from '../../sync/sync'
import { attempt, showToast } from '../../ui/toast'

const ICONS: Record<SyncStatus, typeof RefreshCw> = {
  waiting: RefreshCw,
  syncing: RefreshCw,
  synced: CircleCheck,
  unreachable: CloudOff,
  outdated: TriangleAlert,
  ahead: TriangleAlert,
  failed: TriangleAlert,
}

const moment = (iso: string) => `${formatDay(iso)}, ${formatTime(iso)}`

export function SyncSettings() {
  const status = useSyncStatus()
  const state = useLiveQuery(() => db.syncState.get('state'))
  const waiting = useLiveQuery(() => db.outbox.count()) ?? 0
  const Icon = ICONS[status]
  return (
    <section>
      <h2>{t.sync.title}</h2>
      <p>{t.sync.text}</p>
      <p className="sync-status" data-status={status} role="status">
        <Icon aria-hidden />
        {t.sync.status[status]}
      </p>
      <p className="muted">
        {state?.lastSyncAt ? t.sync.last(moment(state.lastSyncAt)) : t.sync.never}.{' '}
        {waiting ? t.sync.toSend(waiting) : t.sync.nothingToSend}.
      </p>
      <button type="button" className="button" disabled={status === 'syncing'} onClick={() => void syncFromButton()}>
        <RefreshCw aria-hidden />
        {t.sync.now}
      </button>
      <ReplacedVersions status={status} lastSyncAt={state?.lastSyncAt ?? null} />
    </section>
  )
}

const PAGE = 5

/** Versions that lost against another one. The list is on the server, so it needs a connection. */
function ReplacedVersions({ status, lastSyncAt }: { status: SyncStatus; lastSyncAt: string | null }) {
  const { typeById, exerciseById, sessions, routines, bodyWeights, plans } = useData()
  const settings = useLiveQuery(() => db.settings.toArray())
  const [list, setList] = useState<Replaced[] | null>(null)
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => {
    let current = true
    if (status === 'unreachable') setList(null)
    else
      remote.replaced().then(
        (found) => current && setList(found),
        () => undefined, // the status above already says what is wrong
      )
    return () => {
      current = false
    }
  }, [status, lastSyncAt])

  const now = ({ kind, record: { id } }: Replaced) => {
    if (kind === 'exercises') return exerciseById.get(id)
    if (kind === 'sessionTypes') return typeById.get(id)
    const list: AnyRecord[] = { sessions, routines, settings: settings ?? [], bodyWeights, plans }[kind]
    return list.find((record) => record.id === id)
  }
  const versions = list && usefulVersions(list, now)

  const restore = async (replaced: Replaced) => {
    const undo = await attempt(bringBack(db, replaced))
    if (undo) showToast(t.sync.broughtBack, { undo })
  }

  return (
    <div className="replaced">
      <h3>{t.sync.replaced}</h3>
      {!versions && <p className="muted">{t.sync.replacedUnavailable}</p>}
      {versions?.length === 0 && <p className="muted">{t.sync.noReplaced}</p>}
      {versions && versions.length > 0 && (
        <>
          <p className="muted">{t.sync.replacedText}</p>
          <ul className="replaced-list">
            {versions.slice(0, limit).map((replaced) => (
              <ReplacedRow
                key={`${keyOf(replaced.kind, replaced.record.id)}/${replaced.number}`}
                replaced={replaced}
                deleted={!now(replaced)}
                onBringBack={() => void restore(replaced)}
              />
            ))}
          </ul>
          {versions.length > limit && (
            <button type="button" className="text-button" onClick={() => setLimit(limit + 20)}>
              {t.sync.more(Math.min(20, versions.length - limit))}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function ReplacedRow({ replaced, deleted, onBringBack }: { replaced: Replaced; deleted: boolean; onBringBack: () => void }) {
  const { typeById, exerciseById } = useData()
  const { kind, record, changedAt } = replaced
  const session = kind === 'sessions' ? (record as Session) : null
  const weighing = kind === 'bodyWeights' ? (record as BodyWeight) : null
  const plan = kind === 'plans' ? (record as Plan) : null
  const list = kind === 'routines' ? (record as Routine) : plan
  const name = session
    ? `${typeById.get(session.typeId)?.name ?? t.errors.unknownType}, ${formatDay(session.startedAt)}`
    : kind === 'settings'
      ? `${t.rest.usual}: ${formatSeconds((record as Settings).rest)}`
      : weighing
        ? `${t.format.weight(weighing.weight, weighing.unit, 'total')}, ${formatDay(weighing.at)}`
        : plan
          ? `${typeById.get(plan.typeId)?.name ?? t.errors.unknownType}, ${formatDay(noonOf(plan.day).toISOString())}`
          : (record as Exercise | SessionType | Routine).name
  const entries = session?.entries.filter((entry) => entry.sets.length) ?? []
  return (
    <li>
      <div>
        <p className="replaced-name">
          {name} <span className="badge">{t.sync.kinds[kind]}</span>
        </p>
        <p className="muted">
          {[
            t.sync.changedAt(moment(changedAt)),
            session?.place,
            list?.items.map((item) => exerciseById.get(item.exerciseId)?.name ?? t.errors.unknownExercise).join(', '),
            plan?.note,
            session &&
              t.session.summary(
                entries.length,
                entries.reduce((sum, entry) => sum + entry.sets.length, 0),
              ),
            session?.endedAt === null && t.session.inProgress,
            deleted && t.sync.nowDeleted,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {entries.length > 0 && (
          <details>
            <summary>{t.sync.showSets}</summary>
            {entries.map((entry) => {
              const exercise = exerciseById.get(entry.exerciseId)
              return (
                <p key={entry.id}>
                  <strong>{exercise?.name ?? t.errors.unknownExercise}</strong>
                  {entry.sets.map((set) => (
                    <span key={set.id}>{formatSet(set, exercise)}</span>
                  ))}
                </p>
              )
            })}
          </details>
        )}
      </div>
      <button type="button" className="button button-small" aria-label={t.sync.bringBackLabel(name)} onClick={onBringBack}>
        {t.sync.bringBack}
      </button>
    </li>
  )
}
