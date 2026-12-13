// @ts-check
import { readJsonBody, sendJson, verifyBearerToken } from './middleware.js';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Route } from './routes.js' */
/** @import { HandlerContext } from './handlers/context.js' */

/**
 * The shape of each path parameter. A path whose parameter does not match is not found (404); the handler still
 * checks the value itself (for example that a date exists in the calendar).
 * @type {Record<string, string>}
 */
export const PARAM_PATTERNS = {
  dateKey: String.raw`\d{4}-\d{2}-\d{2}`,
};

/**
 * @typedef {Route & { pattern: RegExp, paramNames: string[] }} CompiledRoute
 */

/**
 * Turns `/api/v1/entries/:dateKey` into an anchored regular expression with one group per parameter.
 * @param {Route} route
 * @returns {CompiledRoute}
 */
export function compileRoute(route) {
  /** @type {string[]} */
  const paramNames = [];
  const source = route.path
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const name = segment.slice(1);
      const shape = PARAM_PATTERNS[name];
      if (!shape) throw new Error(`No PARAM_PATTERNS entry for :${name} in ${route.path}`);
      paramNames.push(name);
      return `(${shape})`;
    })
    .join('/');
  return { ...route, pattern: new RegExp(`^${source}$`), paramNames };
}

/**
 * Requiring `application/json` on writes means a browser can only send them cross-origin after a
 * successful CORS preflight. Without it, any web page could fire a "simple" `text/plain` POST at the
 * server (e.g. a replace-mode import that wipes all data) when no API_TOKEN is configured.
 * @param {IncomingMessage} req
 * @returns {boolean}
 */
function isJsonRequest(req) {
  const type = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return type === 'application/json';
}

/**
 * Builds the handler for every `/api/` request from the route table. In order: OPTIONS gets 204; a request that
 * matches no public route needs the token (401), so callers without it learn nothing about the API; then an unknown
 * path is 404, a known path with another method 405 (with `Allow`), and a body route without a JSON content type
 * 415. Handlers and body parsing throw HttpError for expected failures; the caller turns errors into responses.
 * @param {Route[]} routeTable
 * @param {HandlerContext} ctx
 * @returns {(req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>}
 */
export function createApiRouter(routeTable, ctx) {
  const compiled = routeTable.map(compileRoute);

  return async function handleApiRequest(req, res, url) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const pathMatches = compiled.flatMap((route) => {
      const m = route.pattern.exec(url.pathname);
      return m ? [{ route, match: m }] : [];
    });
    const found = pathMatches.find(({ route }) => route.method === req.method);

    if (found?.route.auth !== false && !verifyBearerToken(req, ctx.config.apiToken)) {
      return sendJson(res, 401, { error: 'Unauthorized: valid Bearer token required' });
    }
    if (pathMatches.length === 0) {
      return sendJson(res, 404, { error: 'API endpoint not found' });
    }
    if (!found) {
      const allow = [...new Set([...pathMatches.map(({ route }) => route.method), 'OPTIONS'])].join(', ');
      return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: allow });
    }

    const { route, match } = found;
    if (route.body && !isJsonRequest(req)) {
      return sendJson(res, 415, { error: 'Content-Type must be application/json' });
    }

    /** @type {Record<string, string>} */
    const params = Object.fromEntries(route.paramNames.map((name, i) => [name, match[i + 1]]));
    const body = route.body ? await readJsonBody(req, ctx.config.maxBodyBytes) : undefined;
    const result = await route.handler({ req, res, url, params, body, ctx });
    if (result !== undefined) sendJson(res, 200, result);
  };
}
