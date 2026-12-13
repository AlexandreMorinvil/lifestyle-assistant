// @ts-check
import { isValidDateKey } from '../../../public/shared/dates.js';
import { backupBeforeReplace } from '../storage/backup.js';
import { HttpError, ValidationError } from '../errors.js';

/** @import { HandlerArgs } from './context.js' */

/**
 * True for an object whose `entries` is an object keyed by valid date keys (an export or legacy data.json document).
 * @param {any} doc
 * @returns {boolean}
 */
export function isValidLegacyDoc(doc) {
  return (
    Boolean(doc) &&
    typeof doc === 'object' &&
    !Array.isArray(doc) &&
    Boolean(doc.entries) &&
    typeof doc.entries === 'object' &&
    !Array.isArray(doc.entries) &&
    Object.keys(doc.entries).every(isValidDateKey)
  );
}

/**
 * `GET /api/v1/export`: all live data as one document.
 * @param {HandlerArgs} args
 */
export function exportData({ ctx }) {
  return ctx.repo.getFullDocument();
}

/**
 * `POST /api/v1/import`: merges or replaces all data with a document. A `replace` import first writes a backup of
 * the current data, and is cancelled if that fails.
 * @param {HandlerArgs} args
 */
export function importData({ req, body, ctx }) {
  const doc = body.document && typeof body.document === 'object' ? body.document : body;
  const mode = body.mode === 'replace' ? 'replace' : 'merge';
  const importSettings = body.importSettings !== false;
  if (!isValidLegacyDoc(doc)) {
    throw new ValidationError('Invalid data document');
  }
  /** @type {string | null} */
  let backup = null;
  if (mode === 'replace') {
    try {
      backup = backupBeforeReplace(ctx.repo, { backupDir: ctx.config.backupDir });
    } catch (err) {
      ctx.log.error('Pre-import backup failed', { err });
      throw new HttpError(500, 'Could not back up the current data, so the import was cancelled');
    }
  }
  const result = ctx.repo.importDocument(doc, { mode, importSettings });
  ctx.afterWrite(result.rev, req);
  return {
    ok: true,
    serverRev: result.rev,
    updatedAt: result.updatedAt,
    importedEntries: result.importedEntries,
    ...(backup ? { backup } : {}),
  };
}
