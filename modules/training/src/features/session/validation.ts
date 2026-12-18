import type { Exercise, SetDraft } from '../../db/types'
import { incompletePart } from '../../domain/setRules'
import { t } from '../../i18n'

/** What is still missing before the set can be logged, or null. */
export function missingMessage(draft: SetDraft, exercise: Exercise): string | null {
  const index = incompletePart(draft)
  if (index < 0) return null
  if (index > 0) return t.set.missingDrop(index)
  const { measures } = exercise
  if (measures.includes('reps')) return t.set.missing.reps
  return measures.includes('distance') ? t.set.missing.distance : t.set.missing.time
}
