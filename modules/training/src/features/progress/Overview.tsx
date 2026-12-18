import { useData } from '../../db/DataProvider'
import { formatDay, formatSet } from '../../domain/format'
import { linkTo } from '../../ui/router'
import { plateColor } from '../../ui/Plate'
import type { Session } from '../../db/types'
import type { NewBest } from '../../domain/stats'
import { ArrowUpRight } from 'lucide-react'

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

export function Mix({ own }: { own: Session[] }) {
  const { typesAndNone } = useData()
  const groups = typesAndNone
    .map((type) => ({ type, n: own.filter((s) => s.typeId === type.id).length }))
    .filter((g) => g.n)
    .sort((a, b) => b.n - a.n)
  let offset = 0
  const segments = groups.map(({ type, n }) => {
    const start = offset
    offset += (100 * n) / own.length
    return (
      plateColor(type) + ' ' + start + '% ' + (offset - Math.min(0.6, (offset - start) / 8)) + '%,var(--surface) 0 ' + offset + '%'
    )
  })
  return (
    <section className="mix-board">
      <div className="block-head">
        <h2>Session mix</h2>
        <span>{own.length} total</span>
      </div>
      <div className="mix-content">
        <div
          className="mix-ring"
          style={{ background: segments.length ? 'conic-gradient(' + segments.join(',') + ')' : 'var(--line)' }}
        >
          <div>
            <strong>{own.length}</strong>
            <small>sessions</small>
          </div>
        </div>
        <div className="mix-details">
          {groups.map(({ type, n }) => (
            <a href={linkTo('progress', type.id)} key={type.id}>
              <i style={{ background: plateColor(type) }} />
              {type.name}
              <b>{n}</b>
              <small>{Math.round((100 * n) / own.length)}%</small>
              <ArrowUpRight />
            </a>
          ))}
        </div>
      </div>
    </section>
  )
}
