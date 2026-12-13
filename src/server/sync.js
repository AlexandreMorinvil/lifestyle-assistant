// @ts-check
import { isValidDateKey } from '../../public/shared/dates.js';
import { ValidationError } from './errors.js';
import { toEntryDto, toSettingsDto } from './dto.js';
import { createLogger } from './log.js';

/** @import { Repository } from './storage/repository.js' */
/** @import { SyncResponse } from '../../public/shared/types.js' */
/** @import { Logger } from './log.js' */

/**
 * Atomically applies a batch of client outbox mutations (idempotently via mutation.id)
 * and returns all entry & settings changes strictly newer than `lastSyncedRev`.
 * @param {Repository} repo
 * @param {Record<string, any>} [payload] Parsed request body (see SyncRequest); validated here.
 * @param {{ log?: Logger }} [options] `log` receives unexpected mutation errors.
 * @returns {SyncResponse & { anyChange: boolean }} `anyChange` tells whether any mutation changed data.
 */
export function processSync(repo, payload = {}, { log = createLogger() } = {}) {
  const clientId =
    typeof payload.clientId === 'string' && payload.clientId.trim()
      ? payload.clientId.trim().slice(0, 128)
      : 'anonymous';
  const lastSyncedRev =
    Number.isFinite(Number(payload.lastSyncedRev)) && Number(payload.lastSyncedRev) >= 0
      ? Math.floor(Number(payload.lastSyncedRev))
      : 0;
  const mutations = Array.isArray(payload.mutations) ? payload.mutations : [];

  return repo.transaction(() => {
    /** @type {SyncResponse['appliedMutationIds']} */
    const appliedMutationIds = [];
    /** @type {SyncResponse['rejectedMutations']} */
    const rejectedMutations = [];
    let anyChange = false;

    for (const m of mutations) {
      if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id.trim()) {
        rejectedMutations.push({ id: m?.id ?? null, error: 'Missing mutation id' });
        continue;
      }

      if (repo.hasMutation(m.id)) {
        appliedMutationIds.push(m.id);
        continue;
      }

      try {
        let result;
        if (m.type === 'entry.patch') {
          if (!isValidDateKey(m.dateKey)) {
            throw new ValidationError(`Invalid dateKey: ${m.dateKey}`);
          }
          result = repo.patchEntryFields(m.dateKey, m.fields || {}, m.clientUpdatedAt);
        } else if (m.type === 'entry.delete') {
          if (!isValidDateKey(m.dateKey)) {
            throw new ValidationError(`Invalid dateKey: ${m.dateKey}`);
          }
          if (m.category != null && m.fields != null) {
            throw new ValidationError('Specify either category or fields, not both');
          }
          if (m.fields != null) {
            result = repo.deleteEntryFields(m.dateKey, m.fields, m.clientUpdatedAt);
          } else if (m.category != null) {
            if (typeof m.category !== 'string') {
              throw new ValidationError(`Unknown category: ${m.category}`);
            }
            result = repo.deleteEntryCategory(m.dateKey, m.category, m.clientUpdatedAt);
          } else {
            result = repo.deleteEntryCategory(m.dateKey, 'sleep', m.clientUpdatedAt);
          }
        } else if (m.type === 'settings.patch') {
          result = repo.patchSettings(m.sections || {}, m.clientUpdatedAt);
        } else {
          throw new ValidationError(`Unknown mutation type: ${m.type}`);
        }

        if (result?.changed) anyChange = true;
        repo.recordMutation(m.id, clientId);
        appliedMutationIds.push(m.id);
      } catch (err) {
        if (err instanceof ValidationError) {
          rejectedMutations.push({ id: m.id, error: err.message });
        } else {
          log.error('Sync mutation failed', { mutationId: m.id, err });
          rejectedMutations.push({ id: m.id, error: 'Internal server error' });
        }
      }
    }

    const serverRev = repo.getCurrentRev();
    const entries = repo.listEntries({ sinceRev: lastSyncedRev }).map(toEntryDto);
    const settings = repo.listSettings({ sinceRev: lastSyncedRev }).map(toSettingsDto);

    return {
      serverRev,
      anyChange,
      appliedMutationIds,
      rejectedMutations,
      changes: { entries, settings },
    };
  });
}
