// @ts-check
import { isValidDateKey } from '../../../public/shared/dates.js';
import { HttpError, ValidationError } from '../errors.js';
import { toEntryDto } from '../dto.js';

/** @import { HandlerArgs } from './context.js' */

/**
 * `GET /api/v1/entries`, filtered by `from`, `to` and `sinceRev`. `sinceRev` (or `includeDeleted=true`) also returns
 * deleted entries, so a client can remove them.
 * @param {HandlerArgs} args
 */
export function listEntries({ url, ctx }) {
  const sinceParam = url.searchParams.get('sinceRev');
  const sinceRev = sinceParam != null && sinceParam !== '' ? Number(sinceParam) : null;
  if (sinceRev != null && (!Number.isFinite(sinceRev) || sinceRev < 0)) {
    throw new ValidationError('Invalid sinceRev parameter');
  }
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const includeDeleted = url.searchParams.get('includeDeleted') === 'true' || sinceRev != null;
  const entries = ctx.repo.listEntries({ sinceRev, from, to, includeDeleted }).map(toEntryDto);
  return { serverRev: ctx.repo.getCurrentRev(), entries };
}

/**
 * The `:dateKey` path parameter, checked to be a real calendar day (the route only checks its shape).
 * @param {Record<string, string>} params
 * @returns {string}
 */
function dateKeyParam(params) {
  const { dateKey } = params;
  if (!isValidDateKey(dateKey)) {
    throw new ValidationError(`Invalid date: ${dateKey}`);
  }
  return dateKey;
}

/**
 * `GET /api/v1/entries/:dateKey`. 404 when the entry does not exist or was deleted.
 * @param {HandlerArgs} args
 */
export function getEntry({ params, ctx }) {
  const entry = ctx.repo.getEntry(dateKeyParam(params));
  if (!entry || entry.deletedAt) throw new HttpError(404, 'Entry not found');
  return toEntryDto(entry);
}

/**
 * `PATCH /api/v1/entries/:dateKey`: field-level last-write-wins merge. The body is `{ fields, clientUpdatedAt }`, or
 * the fields themselves.
 * @param {HandlerArgs} args
 */
export function patchEntry({ req, params, body, ctx }) {
  const dateKey = dateKeyParam(params);
  const fields = body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields) ? body.fields : body;
  const result = ctx.repo.patchEntryFields(dateKey, fields, body.clientUpdatedAt);
  if (result.changed && result.entry) ctx.afterWrite(result.entry.rev, req);
  return {
    ok: true,
    changed: result.changed,
    serverRev: ctx.repo.getCurrentRev(),
    entry: result.entry ? toEntryDto(result.entry) : null,
  };
}

/**
 * `DELETE /api/v1/entries/:dateKey`. Clears one category's fields (`?category=<id>`) or specific fields
 * (`?fields=a,b`). Calling without either parameter clears `sleep` fields (deprecated, kept for backwards
 * compatibility). Other fields stay, and the entry is marked deleted only when nothing is left.
 * @param {HandlerArgs} args
 */
export function deleteEntry({ req, url, params, ctx }) {
  const dateKey = dateKeyParam(params);
  const clientUpdatedAt = url.searchParams.get('clientUpdatedAt') || undefined;
  const hasCategory = url.searchParams.has('category');
  const hasFields = url.searchParams.has('fields');
  if (hasCategory && hasFields) {
    throw new ValidationError('Specify either category or fields, not both');
  }
  let result;
  if (hasFields) {
    const raw = url.searchParams.get('fields') ?? '';
    const fields = raw
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
    if (!fields.length) throw new ValidationError('Invalid fields parameter');
    result = ctx.repo.deleteEntryFields(dateKey, fields, clientUpdatedAt);
  } else {
    const category = hasCategory ? (url.searchParams.get('category') ?? '') : 'sleep';
    result = ctx.repo.deleteEntryCategory(dateKey, category, clientUpdatedAt);
  }
  if (result.changed && result.entry) ctx.afterWrite(result.entry.rev, req);
  return {
    ok: true,
    changed: result.changed,
    serverRev: ctx.repo.getCurrentRev(),
    entry: result.entry ? toEntryDto(result.entry) : null,
  };
}
