// @ts-check
// Bluetooth session with any scale, over the Android plugin or Web Bluetooth. It only listens: nothing is ever sent.
import { getBodyPlugin } from '../../../body-bridge.js';

/** @import { ScaleBluetoothProfile } from '../types.js' */
/** @typedef {'permission' | 'choosing' | 'searching' | 'connecting' | 'connected'} ConnectionStage */

/** End code of each Web Bluetooth error. @type {Record<string, string>} */
const WEB_FAILURES = {
  NotFoundError: 'cancelled',
  SecurityError: 'blocked',
  NetworkError: 'connect',
  NotSupportedError: 'unsupported',
  TypeError: 'unsupported',
};

/** Time limit of each stage, and the end code when it runs out. @type {Record<string, [number, string]>} */
const LIMITS = {
  permission: [120_000, 'permission'],
  choosing: [120_000, 'notfound'],
  searching: [120_000, 'notfound'],
  connecting: [15_000, 'connect'],
};

/** @type {Record<string, ConnectionStage>} */
const NATIVE_STAGES = { scan: 'searching', connect: 'connecting', stream: 'connected' };

/** A 4-digit id as the number Web Bluetooth expects, or a full UUID as it is. @param {string} id */
const webUuid = (id) => (id.length === 4 ? parseInt(id, 16) : id);

function newSessionId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Starts a session in the foreground. It owns its timers and callbacks, and ends once: `onEnd` gets a code, with an
 * optional cause after a slash (`connect/service`). Calling `stop()` ends it without `onEnd`.
 * @param {ScaleBluetoothProfile} profile
 * @param {{ onStage: (stage: ConnectionStage) => void, onData: (channel: string, bytes: Uint8Array) => void,
 *   onEnd: (code: string) => void }} callbacks
 * @returns {{ stop: () => void }}
 */
export function connect(profile, { onStage, onData, onEnd }) {
  const plugin = getBodyPlugin();
  const session = newSessionId();
  const listeners = new AbortController();
  let closed = false;
  /** @type {any} */
  let device;
  /** @type {any} */
  let subscription;
  let expiredCode = 'connect';
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let deadline;

  /** @param {string} [code] */
  function stop(code) {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    listeners.abort();
    device?.gatt?.disconnect();
    subscription?.remove();
    plugin?.stopScale({ session }).catch(() => {});
    // The Android plugin reports its own time limits as `timeout`, whatever the stage.
    if (code) onEnd(code === 'timeout' ? expiredCode : code);
  }

  /** @param {ConnectionStage} stage */
  function enter(stage) {
    const [ms, code] = stage === 'connected' ? [profile.streamMs, 'timeout'] : LIMITS[stage];
    clearTimeout(deadline);
    expiredCode = code;
    deadline = setTimeout(() => stop(code), ms);
    onStage(stage);
  }

  /** @param {string} channel @param {Uint8Array} bytes */
  function receive(channel, bytes) {
    if (!closed) onData(channel, bytes);
  }

  async function runNative() {
    enter('permission');
    subscription = await plugin.addListener('scale', (/** @type {any} */ event) => {
      if (event.session !== session || closed) return;
      if (event.end) stop(event.end);
      else if (event.channel)
        receive(
          event.channel,
          Uint8Array.from(atob(event.data), (c) => c.charCodeAt(0)),
        );
      else if (NATIVE_STAGES[event.state]) enter(NATIVE_STAGES[event.state]);
    });
    if (closed) return subscription.remove();
    await plugin.startScale({ session, profile });
  }

  async function runWeb() {
    const bluetooth = /** @type {any} */ (navigator).bluetooth;
    if (!bluetooth || !window.isSecureContext) return stop('unsupported');
    enter('choosing');
    device = await bluetooth.requestDevice({
      filters: [
        {
          services: [webUuid(profile.service)],
          manufacturerData: [{ companyIdentifier: profile.companyId, dataPrefix: Uint8Array.from(profile.dataPrefix) }],
        },
      ],
    });
    if (closed) return;
    device.addEventListener('gattserverdisconnected', () => stop('disconnected'), { signal: listeners.signal });
    enter('connecting');
    const server = await device.gatt.connect();
    if (closed) return server.disconnect();
    const service = await server.getPrimaryService(webUuid(profile.service));
    for (const { id, mode } of profile.channels) {
      if (closed) return;
      const characteristic = await service.getCharacteristic(webUuid(id));
      if (closed) return;
      if (!characteristic.properties[mode]) return stop('connect/endpoint');
      characteristic.addEventListener(
        'characteristicvaluechanged',
        (/** @type {any} */ event) => {
          const v = event.target.value;
          receive(id, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
        },
        { signal: listeners.signal },
      );
      await characteristic.startNotifications();
    }
    if (!closed) enter('connected');
  }

  // Start after returning, so every callback runs with the session in place. The browser still accepts the Bluetooth
  // request as part of the same tap.
  queueMicrotask(() =>
    (plugin ? runNative() : runWeb()).catch((/** @type {any} */ err) =>
      stop(WEB_FAILURES[err?.name] ?? `connect/${err?.name ?? 'error'}`),
    ),
  );
  return { stop: () => stop() };
}
