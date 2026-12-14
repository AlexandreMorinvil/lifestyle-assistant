// @ts-check
import { isValidDateKey } from '../../../public/shared/dates.js';
import { HttpError, ValidationError } from '../errors.js';
import { toPrecisionDayDto } from '../dto.js';

/** @import { HandlerArgs } from './context.js' */

/**
 * Checks that `:dateKey` is a real calendar date.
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
 * `GET /api/v1/precision/:dateKey`: lazy-reads a single day's sparse 1-minute and 24-hour measured detail.
 * Returns 404 when no active detail exists for that date (legacy total-only or cleared day).
 * @param {HandlerArgs} args
 */
export function getPrecision({ params, ctx }) {
  const precision = ctx.repo.getPrecisionDay(dateKeyParam(params));
  if (!precision || precision.deletedAt) {
    throw new HttpError(404, 'Precision detail not found');
  }
  return toPrecisionDayDto(precision);
}

/**
 * `PUT /api/v1/precision/:dateKey`: validates and stores sparse 1-minute / 24-hour measured detail for one date.
 * Enforces generation guards and bucket size/value limits.
 * @param {HandlerArgs} args
 */
export function putPrecision({ req, params, body, ctx }) {
  const dateKey = dateKeyParam(params);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Precision body must be a JSON object');
  }
  const result = ctx.repo.putPrecisionDay({ ...body, dateKey });
  if (result.changed && result.rev != null) {
    ctx.afterWrite(result.rev, req);
  }
  return {
    ok: true,
    changed: result.changed,
    applied: result.applied,
    ...(result.reason ? { reason: result.reason } : {}),
    serverRev: ctx.repo.getCurrentRev(),
    precision: result.precision && !result.precision.deletedAt ? toPrecisionDayDto(result.precision) : null,
  };
}
