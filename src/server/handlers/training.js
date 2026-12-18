// @ts-check
// Host boundary for Training. The router handles authentication, JSON limits and CORS.
import { BackupError, Refused, SyncStore, checkVersion, readRequest } from '../../../modules/training/dist/server.js';
import { ValidationError } from '../errors.js';
import { sendJson } from '../middleware.js';

/** @import { HandlerArgs } from './context.js' */

/** @param {HandlerArgs} args */
export function trainingSummary({ ctx }) {
  return new SyncStore(ctx.repo.db).summary();
}

/** @param {HandlerArgs} args */
export function syncTraining({ ctx, req, res, body }) {
  try {
    const request = readRequest(body);
    const answer = new SyncStore(ctx.repo.db).sync(request);
    if (request.changes.length && !answer.reset) ctx.afterWrite(ctx.repo.getCurrentRev(), req);
    return answer;
  } catch (error) {
    if (error instanceof BackupError) throw new ValidationError(error.message);
    if (error instanceof Refused) return sendJson(res, error.status, { error: error.message, ...error.details });
    throw error;
  }
}

/** @param {HandlerArgs} args */
export function replacedTraining({ ctx, res, url }) {
  try {
    checkVersion(Number(url.searchParams.get('api')));
    return new SyncStore(ctx.repo.db).replaced();
  } catch (error) {
    if (error instanceof Refused) return sendJson(res, error.status, { error: error.message, ...error.details });
    throw error;
  }
}
