export { createSchema, SyncStore } from './store'
export { BackupError } from '../src/db/validation'
import { checkRecord, isDate } from '../src/db/validation'
import { API, KINDS, type Change, type SyncRequest } from '../src/sync/protocol'
export class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: object = {},
  ) {
    super(message)
  }
}

export function checkVersion(api: unknown) {
  if (api !== API) throw new Refused(409, 'The app and the sync server have different versions', { api: API })
}

/** Checked as strictly as a backup file: a damaged record must never reach the other devices. */
export function readRequest(value: unknown): SyncRequest {
  const request = value as SyncRequest
  if (typeof request !== 'object' || request === null) throw new Refused(400, 'Expected an object')
  checkVersion(request.api)
  const { device, server, since, changes } = request
  const valid =
    isFilled(device) && (server === null || isFilled(server)) && isVersion(since) && Array.isArray(changes)
  if (!valid) throw new Refused(400, 'Incomplete request')
  changes.forEach(checkChange)
  return { api: API, device, server, since, changes }
}

function checkChange(change: Change, index: number) {
  const where = `changes[${index}]`
  const valid =
    typeof change === 'object' &&
    change !== null &&
    KINDS.includes(change.kind) &&
    isFilled(change.id) &&
    isVersion(change.base) &&
    isDate(change.changedAt) &&
    ['edit', 'add', 'replace'].includes(change.mode)
  if (!valid) throw new Refused(400, `Incomplete change (${where})`)
  if (change.record === null) return
  checkRecord(change.kind, change.record, where)
  if (change.record.id !== change.id) throw new Refused(400, `Wrong id (${where})`)
}

const isFilled = (value: unknown) => typeof value === 'string' && value.length > 0
const isVersion = (value: unknown) => Number.isInteger(value) && (value as number) >= 0

export { parseBackup } from '../src/db/format'
export { KINDS } from '../src/sync/protocol'
