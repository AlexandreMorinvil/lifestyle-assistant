// @ts-check
// SAMPO BF-Z2401BL wire format: reassembles Bluetooth fragments into frames and decodes live weight packets.

/**
 * A decoded live weight packet. Only `preview` carries a weight.
 * @typedef {{ status: 'overload' | 'zero' } | {
 *   status: 'preview', grams: number, display: string, unit: 'kg' | 'lb', div: number, stable: boolean,
 * }} WeightPacket
 */

/**
 * Decodes a complete weight frame, or returns null when it is not a valid one.
 * @param {Uint8Array | number[]} bytes
 * @param {string} [channel]
 * @returns {WeightPacket | null}
 */
export function decode(bytes, channel = 'fff1') {
  if (
    channel !== 'fff1' ||
    bytes.length !== 17 ||
    bytes[0] !== 0x33 ||
    bytes[1] !== 0xcc ||
    bytes[2] !== 17 ||
    bytes[6] !== 0x80 ||
    (Array.from(bytes.slice(2, 16)).reduce((s, n) => s + n, 0) & 255) !== bytes[16]
  )
    return null;
  const flags = bytes[15],
    places = bytes[12],
    unit = bytes[13];
  if (flags & 64) return { status: 'overload' };
  if (flags & 63 || places > 2 || ![1, 2].includes(unit)) return null;
  const grams = (bytes[8] * 256 + bytes[9]) * 10;
  if (!grams) return { status: 'zero' };
  const value = unit === 1 ? grams / 1000 : (bytes[10] * 256 + bytes[11]) / 100;
  if (!value) return null;
  return {
    status: 'preview',
    grams,
    display: value.toFixed(places),
    unit: unit === 1 ? 'kg' : 'lb',
    div: bytes[14],
    stable: !!(flags & 128),
  };
}

/** Reassembles frames, one pending fragment per endpoint. A fresh header always supersedes pending input. */
export class Receiver {
  /** @param {(channel: string, frame: number[]) => void} [onFrame] Called with every frame whose checksum is valid. */
  constructor(onFrame) {
    this.onFrame = onFrame;
  }
  /** @type {Map<string, { at: number, data: number[] }>} */
  fragments = new Map();
  reset() {
    this.fragments.clear();
  }
  /**
   * Takes one Bluetooth notification. Returns the decoded weight, null for anything else that is complete or invalid,
   * and undefined while a frame is still incomplete.
   * @param {string} channel
   * @param {Uint8Array | number[]} chunk
   * @param {number} [now]
   * @returns {WeightPacket | null | undefined}
   */
  receive(channel, chunk, now = performance.now()) {
    if (channel !== 'fff1' && channel !== 'fff3') return null;
    let fragment = this.fragments.get(channel);
    this.fragments.delete(channel);
    if (!chunk.length || chunk.length > 255) return null;
    if (chunk[0] === 0x33 && ((!fragment && chunk.length === 1) || chunk[1] === 0xcc)) fragment = { at: now, data: [] };
    if (!fragment || now - fragment.at > 2000 || fragment.data.length + chunk.length > 255) return null;
    const b = fragment.data;
    b.push(...chunk);
    if ((b.length >= 2 && b[1] !== 0xcc) || (b.length >= 3 && (b[2] < 8 || b.length > b[2]))) return null;
    if (b.length < 3 || b.length < b[2]) {
      this.fragments.set(channel, fragment);
      return undefined;
    }
    if ((b.slice(2, -1).reduce((s, n) => s + n, 0) & 255) === b.at(-1)) this.onFrame?.(channel, b);
    return decode(b, channel);
  }
}
