import { formatDay, formatSet } from '../../domain/format'
import { linkTo } from '../../ui/router'
import type { NewBest } from '../../domain/stats'

export function Records({ items, full = false }: { items: NewBest[]; full?: boolean }) {
  return items.length ? (
    <ol className="record-list">
      {items.slice(0, full ? items.length : 5).map(({ exercise, session, set }) => (
        <li key={set.id}>
          <a href={linkTo('session', session.id)}>
            <span>
              <strong>{exercise.name}</strong>
              <small>{formatSet(set, exercise)}</small>
            </span>
            <small>{formatDay(session.startedAt)}</small>
          </a>
        </li>
      ))}
    </ol>
  ) : (
    <p className="muted">No new bests in this period.</p>
  )
}
