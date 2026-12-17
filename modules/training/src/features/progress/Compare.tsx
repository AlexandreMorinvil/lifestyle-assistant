import { ArrowDown, ArrowUp, Award, Equal } from 'lucide-react'
import type { Exercise } from '../../db/types'
import type { Comparison } from '../../domain/compare'
import { formatFacts } from '../../domain/format'
import type { Mark } from '../../domain/progress'
import { t } from '../../i18n'

interface CompareProps {
  comparison: Comparison
  sinceLastTime?: boolean
  /** The difference is written, but too small to be better or lower. */
  minor?: boolean
}

/** What changed, with an arrow. A lower result has no alarming color: it often has a good reason. */
export function Compare({ comparison, sinceLastTime, minor }: CompareProps) {
  const { order } = comparison
  if (order === null) return <span className="comparison">{t.progress.notComparable}</span>
  const facts = formatFacts(comparison)
  const Icon = !facts || minor ? Equal : order > 0 ? ArrowUp : ArrowDown
  const text = sinceLastTime
    ? facts
      ? t.progress.thanLastTime(facts)
      : t.progress.sameAsLastTime
    : facts || t.progress.same
  return (
    <span className="comparison" data-better={(facts && order > 0 && !minor) || undefined}>
      <Icon aria-hidden />
      <span>{text}</span>
    </span>
  )
}

export function MarkBadge({ mark, exercise }: { mark: Mark; exercise: Exercise }) {
  const name = mark === 'bestAtLoad' && !exercise.measures.includes('weight') ? 'bestWithHelp' : mark
  return (
    <span className="mark">
      <Award aria-hidden />
      {t.progress.marks[name]}
    </span>
  )
}
