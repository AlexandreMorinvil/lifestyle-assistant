/** The server's version of a record, as this device last saw it. */
export interface KnownVersion {
  key: string
  version: number
}

/** One row: where this device stands with the server. */
export interface SyncState {
  key: 'state'
  device: string
  server: string | null
  /** Everything up to this version has been received. */
  cursor: number
  /** False until the first exchange with a server has combined both sides. */
  joined: boolean
  lastSyncAt: string | null
}
