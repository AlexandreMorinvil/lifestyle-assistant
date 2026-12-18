import { useData } from '../../db/DataProvider'
import type { Session } from '../../db/types'
import { formatDay, formatDuration } from '../../domain/format'
import { durationMs } from '../../domain/time'
import { t } from '../../i18n'
import { Plate } from '../../ui/Plate'
import { linkTo } from '../../ui/router'

/** One session in a list: type, date, place, duration and exercises, or the doubts about it. */
export function SessionRow({ session, showReview }: { session: Session; showReview?: boolean }) {
  const { typeById, exerciseById } = useData()
  const type = typeById.get(session.typeId)
  const duration =
    session.endedAt === null
      ? t.session.inProgress
      : session.timeKnown
        ? formatDuration(durationMs(session.startedAt, session.endedAt))
        : ''
  return (
    <a className="session-row" href={linkTo('session', session.id)}>
      <Plate type={type} size={34} />
      <span className="session-row-title">
        {type?.name ?? t.errors.unknownType}
        {session.review.length > 0 && !showReview && <span className="badge">{t.review.title}</span>}
      </span>
      <span className="session-row-meta">
        {[formatDay(session.startedAt), session.place, duration].filter(Boolean).join(' · ')}
      </span>
      <span className="session-row-exercises">
        {showReview
          ? session.review.join(' ')
          : session.entries.map((entry) => exerciseById.get(entry.exerciseId)?.name ?? t.errors.unknownExercise).join(', ')}
      </span>
    </a>
  )
}
