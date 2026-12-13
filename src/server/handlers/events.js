// @ts-check

/** @import { HandlerArgs } from './context.js' */

/**
 * `GET /api/v1/events`: a Server-Sent Events stream. Writes the response itself.
 * @param {HandlerArgs} args
 * @returns {undefined}
 */
export function subscribeEvents({ req, res, url, ctx }) {
  const clientId = url.searchParams.get('clientId') || req.headers['x-client-id'] || null;
  ctx.events.subscribe(req, res, { clientId, currentRev: ctx.repo.getCurrentRev() });
  return undefined;
}
