import type { Session, SetDraft } from '../../db/types'
import { readLocal, writeLocal } from '../../ui/storage'

/**
 * Values typed for a set that is not logged yet, and the exercise that is open. A phone
 * may close the page between two sets, so they are kept on the device, apart from the
 * training data.
 */
interface SavedDraft {
  setIndex: number
  draft: SetDraft
}

const PREFIX = 'draft:'
const OPEN = 'open-entry'

export function readDraft(entryId: string, setIndex: number): SetDraft | undefined {
  const saved = readLocal<SavedDraft>(PREFIX + entryId)
  return saved?.setIndex === setIndex ? saved.draft : undefined
}

export const saveDraft = (entryId: string, setIndex: number, draft: SetDraft) =>
  writeLocal(PREFIX + entryId, { setIndex, draft } satisfies SavedDraft)

export const clearDraft = (entryId: string) => writeLocal(PREFIX + entryId, undefined)

export const readOpenEntry = () => readLocal<string>(OPEN)
export const saveOpenEntry = (entryId: string | null) => writeLocal(OPEN, entryId ?? undefined)

/** Called when a session ends: another one may still be in progress. */
export function clearSessionDrafts(session: Session) {
  saveOpenEntry(null)
  for (const entry of session.entries) clearDraft(entry.id)
}

/** Called when no session is in progress, or when everything was replaced. */
export function clearSessionState() {
  saveOpenEntry(null)
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('la.training.' + PREFIX)) localStorage.removeItem(key)
  } catch {
    // Nothing to clear when storage is blocked.
  }
}
