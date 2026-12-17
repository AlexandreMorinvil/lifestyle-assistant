import type { SessionType } from '../db/types'
import { t } from '../i18n'

/**
 * What a session or a routine without a type refers to. It is never stored as a session type, so it
 * cannot be renamed, archived or deleted. Its id is in the stored sessions: never change it.
 */
export const NO_TYPE: SessionType = {
  id: 'no-type',
  name: t.common.noType,
  color: 'gray',
  order: Number.MAX_SAFE_INTEGER,
  archived: false,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
}
