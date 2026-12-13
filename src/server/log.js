// @ts-check
// Minimal leveled logger: one line per message, with a timestamp and a level. `LOG_LEVEL` and `LOG_FORMAT` are read
// by config.js; this module never reads the environment itself.
//
// Text:  2026-12-13T09:30:00.000Z INFO  Lifestyle Assistant v2.1.0 running at http://localhost:4321
// JSON:  {"time":"2026-12-13T09:30:00.000Z","level":"info","msg":"Lifestyle Assistant v2.1.0 running at …"}
//
// An `err` field holds an Error: text output prints its stack on the following lines, JSON output puts it in the same
// line. Never pass request bodies or headers (the Authorization header holds the API token).

export const LOG_LEVELS = /** @type {const} */ (['error', 'warn', 'info', 'debug']);
export const LOG_FORMATS = /** @type {const} */ (['text', 'json']);

/** @typedef {(typeof LOG_LEVELS)[number]} LogLevel */
/** @typedef {(typeof LOG_FORMATS)[number]} LogFormat */
/** @typedef {Record<string, unknown> & { err?: unknown }} LogFields */

/**
 * @typedef {object} Logger
 * @property {(message: string, fields?: LogFields) => void} error
 * @property {(message: string, fields?: LogFields) => void} warn
 * @property {(message: string, fields?: LogFields) => void} info
 * @property {(message: string, fields?: LogFields) => void} debug
 * @property {(level: LogLevel) => boolean} isEnabled True when messages of this level are written.
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
function formatValue(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return /^[^\s"=]+$/.test(text ?? '') ? String(text) : JSON.stringify(String(text));
}

/**
 * @param {unknown} err
 * @returns {{ message: string, stack?: string }}
 */
function serializeError(err) {
  if (err instanceof Error) return { message: err.message, stack: err.stack };
  return { message: String(err) };
}

/**
 * @param {{ level?: LogLevel | string, format?: LogFormat | string, now?: () => Date,
 *   stdout?: (line: string) => void, stderr?: (line: string) => void }} [options]
 *   `error` and `warn` go to `stderr`, `info` and `debug` to `stdout` (by default `console.error` and `console.log`,
 *   looked up on each call). An unknown level or format throws (validateConfig reports them first).
 * @returns {Logger}
 */
export function createLogger({
  level = 'info',
  format = 'text',
  now = () => new Date(),
  stdout = (line) => console.log(line),
  stderr = (line) => console.error(line),
} = {}) {
  const threshold = /** @type {readonly string[]} */ (LOG_LEVELS).indexOf(level);
  if (threshold < 0) throw new Error(`Unknown log level: ${level}`);
  if (!(/** @type {readonly string[]} */ (LOG_FORMATS).includes(format)))
    throw new Error(`Unknown log format: ${format}`);

  /** @param {LogLevel} l */
  const isEnabled = (l) => LOG_LEVELS.indexOf(l) <= threshold;

  /**
   * @param {LogLevel} l
   * @param {string} message
   * @param {LogFields} [fields]
   */
  function write(l, message, fields = {}) {
    if (!isEnabled(l)) return;
    const { err, ...rest } = fields;
    const time = now().toISOString();
    let line;
    if (format === 'json') {
      line = JSON.stringify({
        time,
        level: l,
        msg: message,
        ...rest,
        ...(err !== undefined ? { err: serializeError(err) } : {}),
      });
    } else {
      const pairs = Object.entries(rest).map(([k, v]) => ` ${k}=${formatValue(v)}`);
      line = `${time} ${l.toUpperCase().padEnd(5)} ${message}${pairs.join('')}`;
      if (err !== undefined) {
        const { message: errMessage, stack } = serializeError(err);
        line += `\n${stack || errMessage}`;
      }
    }
    (l === 'error' || l === 'warn' ? stderr : stdout)(line);
  }

  return {
    error: (message, fields) => write('error', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    info: (message, fields) => write('info', message, fields),
    debug: (message, fields) => write('debug', message, fields),
    isEnabled,
  };
}
