import { BackupError, check, checkRecords, isDate, isObject } from './validation'

export { BackupError, checkRecord, isDate } from './validation'
import { t } from '../i18n'
import type { BodyWeight, Exercise, Plan, Routine, Session, SessionType, Settings } from './types'
import { addConfirmedBars, addSquatBar } from './upgrades'

export const APP = 'sports-tracker'
/**
 * 2 added the bar of squats, 3 the bars of the other exercises. Older files are upgraded when they are read.
 * 4 added routines and settings, 5 body weights, 6 plans.
 */
export const FORMAT = 6

export interface BackupData {
  sessionTypes: SessionType[]
  exercises: Exercise[]
  sessions: Session[]
  // Missing in a file from before they existed: it says nothing about them, so restoring it keeps them.
  routines?: Routine[]
  settings?: Settings[]
  bodyWeights?: BodyWeight[]
  plans?: Plan[]
}

export interface Backup {
  app: typeof APP
  format: number
  exportedAt: string
  data: BackupData
}

/** Reads a backup file and checks it fully, because restoring replaces the user's data. */
export function parseBackup(text: string): Backup {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new BackupError(t.settings.backupErrors.notJson)
  }
  if (!isObject(value) || value.app !== APP || typeof value.format !== 'number')
    throw new BackupError(t.settings.backupErrors.wrongApp)
  if (value.format > FORMAT) throw new BackupError(t.settings.backupErrors.newer)

  check(isDate(value.exportedAt), 'exportedAt')
  check(isObject(value.data), 'data')
  const { sessionTypes, exercises, sessions, routines, settings, bodyWeights, plans } = value.data
  checkRecords(sessionTypes, 'sessionTypes')
  checkRecords(exercises, 'exercises')
  checkRecords(sessions, 'sessions')
  if (routines !== undefined) checkRecords(routines, 'routines')
  if (settings !== undefined) checkRecords(settings, 'settings')
  if (bodyWeights !== undefined) checkRecords(bodyWeights, 'bodyWeights')
  if (plans !== undefined) checkRecords(plans, 'plans')
  const backup = value as unknown as Backup
  let { data } = backup
  if (backup.format < 2) data = addSquatBar(data)
  if (backup.format < 3) data = addConfirmedBars(data)
  return { ...backup, format: FORMAT, data }
}
