// @ts-check
import { SERVER_CAPABILITIES } from '../../../public/shared/move-reconcile.js';
import { verifyBearerToken } from '../middleware.js';

/** @import { HandlerArgs } from './context.js' */

/**
 * `GET /api/v1/health`. Reachable without the token, so clients can find out whether one is required.
 * @param {HandlerArgs} args
 */
export function health({ req, ctx }) {
  const authenticated = verifyBearerToken(req, ctx.config.apiToken);
  return {
    ok: true,
    version: ctx.config.appVersion,
    authRequired: Boolean(ctx.config.apiToken),
    authenticated,
    ...(authenticated ? { serverRev: ctx.repo.getCurrentRev(), capabilities: SERVER_CAPABILITIES } : {}),
  };
}
