// @ts-check
import { backupOncePerDay } from '../storage/backup.js';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Config } from '../config.js' */
/** @import { EventHub } from '../events.js' */
/** @import { Logger } from '../log.js' */
/** @import { Repository } from '../storage/repository.js' */

/**
 * What every handler can use.
 * @typedef {object} HandlerContext
 * @property {Repository} repo
 * @property {EventHub} events
 * @property {Config} config
 * @property {Logger} log
 * @property {(rev: number, req: IncomingMessage) => void} afterWrite Call after a committed write: takes the daily
 *   backup and notifies connected clients.
 */

/**
 * The argument of a handler. `body` is the parsed JSON body for routes declared with `body: true`, else undefined.
 * A handler returns the value to send as JSON with status 200, throws an HttpError for an expected failure, or
 * returns undefined when it wrote the response itself (the event stream).
 * @typedef {object} HandlerArgs
 * @property {IncomingMessage} req
 * @property {ServerResponse} res
 * @property {URL} url
 * @property {Record<string, string>} params Path parameters, such as `dateKey`.
 * @property {any} body
 * @property {HandlerContext} ctx
 */

/** @typedef {(args: HandlerArgs) => unknown} Handler */

/**
 * @param {{ repo: Repository, events: EventHub, config: Config, log: Logger }} deps
 * @returns {HandlerContext}
 */
export function createHandlerContext({ repo, events, config, log }) {
  return {
    repo,
    events,
    config,
    log,
    afterWrite(rev, req) {
      try {
        backupOncePerDay(repo, { backupDir: config.backupDir, keepBackups: config.keepBackups });
      } catch {
        // Backup failure should never fail a committed SQLite write
      }
      const sourceClientId = typeof req.headers['x-client-id'] === 'string' ? req.headers['x-client-id'] : null;
      events.broadcastSync(rev, sourceClientId);
    },
  };
}
