// @ts-check
import { isValidDateKey } from '../../public/shared/dates.js';
import { SERVER_CAPABILITIES } from '../../public/shared/move-reconcile.js';
import { ValidationError } from './errors.js';
import { toEntryDto, toMoveDayDto, toMoveSourceDto, toSettingsDto } from './dto.js';
import { createLogger } from './log.js';

/** @import { Repository } from './storage/repository.js' */
/** @import { SyncResponse } from '../../public/shared/types.js' */
/** @import { Logger } from './log.js' */

/** @type {Record<string, string>} */
const CONFLICT_MESSAGES = {
  edit_rev_conflict: 'Another edit was saved first; review the current step count before applying.',
  source_epoch_conflict: 'The active counting phone changed; review the current step count before applying.',
  generation_conflict: 'This day was cleared on another device; review before applying.',
  epoch_mismatch: 'The active counting phone already changed; refresh before transferring.',
};

/**
 * Atomically applies a batch of client outbox mutations (idempotently via mutation.id, with per-mutation
 * SQLite savepoint isolation) and returns all entry, settings, and Move changes strictly newer than `lastSyncedRev`.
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
        // Each mutation runs in its own nested SAVEPOINT so a mid-mutation failure rolls back cleanly
        // without leaving partial companion-table or entry state behind.
        const outcome = repo.transaction(() => {
          /** @type {any} */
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
          } else if (m.type === 'move.snapshot') {
            result = repo.applyMoveSnapshot(m);
          } else if (m.type === 'move.correct') {
            result = repo.applyMoveCorrection(m);
          } else if (m.type === 'move.clear') {
            result = repo.applyMoveClear(m);
          } else if (m.type === 'move.transfer') {
            result = repo.applyMoveTransfer(m);
          } else if (m.type === 'move.precisionPut') {
            result = repo.putPrecisionDay(m);
          } else {
            throw new ValidationError(`Unknown mutation type: ${m.type}`);
          }

          if (result?.conflict) {
            return { conflict: true, result };
          }

          repo.recordMutation(m.id, clientId);
          return { conflict: false, changed: Boolean(result?.changed) };
        });

        if (outcome.conflict) {
          const reason = outcome.result.reason || 'edit_rev_conflict';
          rejectedMutations.push({
            id: m.id,
            error: CONFLICT_MESSAGES[reason] || 'Walk conflict; refresh and review before retrying.',
            conflict: true,
            reason,
            serverState: outcome.result.serverState ?? null,
            ...(outcome.result.currentEpoch != null ? { currentEpoch: outcome.result.currentEpoch } : {}),
          });
        } else {
          if (outcome.changed) anyChange = true;
          appliedMutationIds.push(m.id);
        }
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
    const moveDays = repo.listMoveDays({ sinceRev: lastSyncedRev }).map(toMoveDayDto);
    const changedPrecisionDates = repo.listChangedPrecisionDates({ sinceRev: lastSyncedRev });
    const moveSource = toMoveSourceDto(repo.getMoveSource());

    return {
      serverRev,
      anyChange,
      capabilities: SERVER_CAPABILITIES,
      moveSource,
      appliedMutationIds,
      rejectedMutations,
      changes: { entries, settings, moveDays, changedPrecisionDates },
    };
  });
}
