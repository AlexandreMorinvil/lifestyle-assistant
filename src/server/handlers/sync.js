// @ts-check
import { processSync } from '../sync.js';

/** @import { HandlerArgs } from './context.js' */

/**
 * `POST /api/v1/sync`: applies the client's queued mutations and returns everything newer than its revision.
 * @param {HandlerArgs} args
 */
export function sync({ req, body, ctx }) {
  const result = processSync(ctx.repo, body, { log: ctx.log });
  if (result.anyChange) {
    ctx.afterWrite(result.serverRev, req);
  }
  return {
    serverRev: result.serverRev,
    capabilities: result.capabilities,
    moveSource: result.moveSource,
    appliedMutationIds: result.appliedMutationIds,
    rejectedMutations: result.rejectedMutations,
    changes: result.changes,
  };
}
