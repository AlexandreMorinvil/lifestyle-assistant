import { API, type Replaced, type SyncAnswer, type SyncRequest } from './protocol'

export interface Remote {
  exchange(request: SyncRequest): Promise<SyncAnswer>
  replaced(): Promise<Replaced[]>
}

/** No usable answer: stopped, out of reach, or not a sync server at all. */
export class UnreachableError extends Error {}
/** The app and the server speak different versions. */
export class VersionError extends Error {
  constructor(readonly appIsOlder: boolean) {
    super('Different versions')
  }
}

export type Request = (path: string, body?: unknown) => Promise<unknown>
let request: Request
export function connect(send: Request) {
  request = send
}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  try {
    return (await request(path, body)) as T
  } catch (error) {
    const { status, api } = error as {status?: number, api?: number}
    if (status === 409 && typeof api === 'number') throw new VersionError(API < api)
    if (!status) throw new UnreachableError(String(error))
    throw error
  }
}

export const remote: Remote = {
  exchange: (request) => ask('sync', request),
  replaced: () => ask(`replaced?api=${API}`),
}
