// @ts-check
// Every API endpoint. To add one: write a handler in handlers/, add a line here, and document it in
// docs/openapi.yaml (tests/unit/openapi-parity.test.mjs fails until the two agree).
import { trainingSummary, syncTraining, replacedTraining } from './handlers/training.js';
import { health } from './handlers/health.js';
import { subscribeEvents } from './handlers/events.js';
import { sync } from './handlers/sync.js';
import { deleteEntry, getEntry, listEntries, patchEntry } from './handlers/entries.js';
import { getSettings, patchSettings } from './handlers/settings.js';
import { getPrecision, putPrecision } from './handlers/precision.js';
import { exportData, importData } from './handlers/transfer.js';

/** @import { Handler } from './handlers/context.js' */

/**
 * @typedef {object} Route
 * @property {'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} method
 * @property {string} path `:name` segments are path parameters; their shape is set in `PARAM_PATTERNS` (router.js).
 * @property {boolean} [auth] False for routes reachable without the API token. Default true.
 * @property {boolean} [body] True for routes that take a JSON body: requires `Content-Type: application/json` and
 *   passes the parsed body to the handler.
 * @property {Handler} handler
 */

/** @type {Route[]} */
export const routes = [
  { method: 'GET', path: '/api/v1/training/summary', handler: trainingSummary },
  { method: 'POST', path: '/api/v1/training/sync', body: true, handler: syncTraining },
  { method: 'GET', path: '/api/v1/training/replaced', handler: replacedTraining },
  { method: 'GET', path: '/api/v1/health', auth: false, handler: health },
  { method: 'GET', path: '/api/v1/events', handler: subscribeEvents },
  { method: 'POST', path: '/api/v1/sync', body: true, handler: sync },
  { method: 'GET', path: '/api/v1/entries', handler: listEntries },
  { method: 'GET', path: '/api/v1/entries/:dateKey', handler: getEntry },
  { method: 'PATCH', path: '/api/v1/entries/:dateKey', body: true, handler: patchEntry },
  { method: 'DELETE', path: '/api/v1/entries/:dateKey', handler: deleteEntry },
  { method: 'GET', path: '/api/v1/precision/:dateKey', handler: getPrecision },
  { method: 'PUT', path: '/api/v1/precision/:dateKey', body: true, handler: putPrecision },
  { method: 'GET', path: '/api/v1/settings', handler: getSettings },
  { method: 'PATCH', path: '/api/v1/settings', body: true, handler: patchSettings },
  { method: 'GET', path: '/api/v1/export', handler: exportData },
  { method: 'POST', path: '/api/v1/import', body: true, handler: importData },
];
