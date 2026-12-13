// @ts-check

/** @import { HandlerArgs } from './context.js' */

/**
 * `GET /api/v1/settings`: every stored section, by name.
 * @param {HandlerArgs} args
 */
export function getSettings({ ctx }) {
  return { serverRev: ctx.repo.getCurrentRev(), settings: ctx.repo.getFullSettingsObject() };
}

/**
 * `PATCH /api/v1/settings`: property-level last-write-wins merge. The body is `{ sections, clientUpdatedAt }`, or
 * the sections themselves.
 * @param {HandlerArgs} args
 */
export function patchSettings({ req, body, ctx }) {
  const sections =
    body.sections && typeof body.sections === 'object' && !Array.isArray(body.sections) ? body.sections : body;
  const result = ctx.repo.patchSettings(sections, body.clientUpdatedAt);
  if (result.changed) ctx.afterWrite(result.rev, req);
  return {
    ok: true,
    changed: result.changed,
    serverRev: ctx.repo.getCurrentRev(),
    settings: ctx.repo.getFullSettingsObject(),
  };
}
