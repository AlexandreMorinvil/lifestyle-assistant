// @ts-check
// SAMPO BF-Z2401BL results: checks the scale's body composition result against the live weight, and sums up a session.
/** @param {number[]} bytes */
function validResult(bytes) {
  return (
    bytes.length >= 23 &&
    bytes[0] === 51 &&
    bytes[1] === 204 &&
    bytes.length === bytes[2] &&
    bytes[6] === 129 &&
    (bytes.slice(2, -1).reduce((sum, b) => sum + b, 0) & 255) === bytes.at(-1)
  );
}
/**
 * Reads the ten impedance inputs and puts them in the order of the composition model, or returns null unless all are
 * positive. The electrical calibration is unknown, so this is only a structural check.
 * @param {number[] | Uint8Array} bytes
 * @returns {number[] | null}
 */
export function unpackChannels(bytes) {
  if (bytes.length !== 40) return null;
  const view = new DataView(new ArrayBuffer(4));
  const values = [6, 1, 5, 0, 9, 4, 8, 3, 7, 2].map((index) => {
    const base = 4 * index;
    for (let j = 0; j < 4; j++) view.setUint8(j, bytes[base + (j ^ 2)]);
    return view.getFloat32(0, false) / 10;
  });
  return values.every((x) => Number.isFinite(x) && x > 0) ? values : null;
}
/**
 * Describes the layout of a result frame for the technical details, also for rejected frames. No identifiers,
 * timestamps or readings leave this function, and it never decides whether a result is accepted.
 * @param {number[]} frame A frame whose length and checksum are valid.
 * @param {Set<number>} seen Live weights of the session, in grams.
 * @param {number} [now]
 */
export function structure(frame, seen, now = Date.now()) {
  const hex = (x) => x.toString(16).padStart(2, '0');
  if (frame[6] !== 129 || frame.length < 23) return 'short or unknown';
  const kgCount = frame[10] * 256 + frame[11];
  const time = frame.slice(18, 22).reduce((n, b) => n * 256 + b, 0);
  const clock = !time ? 'zero' : Math.abs(now / 1000 - time) < 120 ? 'near now' : 'other';
  const details = [
    frame.length + ' bytes',
    'flags ' + hex(frame[17]),
    'clock ' + clock,
    'mass ' + (kgCount === 0 ? 'zero' : seen.has(kgCount * 10) ? 'matches' : 'unmatched'),
  ];
  for (let i = 22; i < frame.length - 1;) {
    const size = frame[i],
      type = frame[i + 1];
    if (size < 2 || i + size > frame.length - 1) {
      details.push('bad extension');
      break;
    }
    const data = frame.slice(i + 2, i + size);
    let label = hex(type) + ' (' + data.length + ' B)';
    if ((type === 4 && size === 42) || (type === 5 && size === 92)) {
      const offset = type === 4 ? 0 : 2;
      if (offset) label += ' type ' + (data[0] * 256 + data[1]);
      const z = unpackChannels(data.slice(offset, offset + 40));
      label += z
        ? ' ten positive inputs'
        : data.slice(offset, offset + 40).some(Boolean)
          ? ' invalid inputs'
          : ' empty inputs';
    }
    if ((type === 2 && size === 12) || (type === 3 && size === 3)) label += data.some(Boolean) ? ' present' : ' empty';
    details.push(label);
    i += size;
  }
  return details.join(', ');
}

/**
 * Counts the valid frames of a session, with times relative to the first live packet. Command 82 (meaning unknown)
 * is counted apart so other traffic cannot hide it.
 */
export class SessionDetails {
  live = 0;
  stable = 0;
  results = 0;
  command82 = 0;
  other = 0;
  /** @type {string[]} */
  blocks = [];
  /** @type {string[]} */
  unknown = [];
  /** @type {number | undefined} */
  firstLive;
  /** @type {string | undefined} */
  first82;
  /**
   * @param {string} channel
   * @param {number[]} b
   * @param {Set<number>} seen
   * @param {number} [now]
   */
  frame(channel, b, seen, now = performance.now()) {
    if (channel === 'fff1' && b[6] === 0x80) {
      this.live++;
      this.firstLive ??= now;
      return;
    }
    const elapsed = this.firstLive == null ? 'before live' : 'at ' + ((now - this.firstLive) / 1000).toFixed(1) + ' s';
    const endpoint = channel.toUpperCase();
    if (b[6] === 0x81) {
      this.results++;
      if (this.blocks.length < 5) this.blocks.push(`${endpoint} ${elapsed}, ${structure(b, seen)}`);
    } else if (b[6] === 0x82) {
      this.command82++;
      this.first82 ??= `${endpoint} (${b.length} B) ${elapsed}`;
    } else {
      this.other++;
      if (this.unknown.length < 5) this.unknown.push(`${endpoint} / ${b[6].toString(16)} (${b.length} B) ${elapsed}`);
    }
  }
  summary() {
    return [
      `Weight packets ${this.live}`,
      `Stable flags ${this.stable}`,
      `Result packets ${this.results}`,
      ...this.blocks,
      this.command82 && `Command 82 (${this.command82}) first on ${this.first82}, meaning unknown`,
      this.other && `Other (${this.other}) ${this.unknown.join(', ')}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
}

/**
 * Accepts at most one body composition result per session. Only the layout observed on the real scale is in scope, and
 * the result must match the latest settled weight, unit and display. The match does not prove who is on the scale.
 */
export class CompositionTrial {
  /** The latest settled weight. @type {any} */
  settled = null;
  blocked = false;
  conflict = false;
  results = 0;
  /** @type {any} */
  candidate = null;
  /** @type {string | null | undefined} */
  reason;
  /** @param {import('./protocol.js').WeightPacket | null} value */
  observeWeight(value) {
    if (value?.status === 'overload') this.blocked = true;
    if (value?.status === 'preview' && value.stable) {
      // The weight can settle again until the result arrives, for example after
      // picking up the handle. A change after that makes the result ambiguous.
      if (this.candidate && this.candidate.grams !== value.grams) this.conflict = true;
      this.settled = value;
    }
    if (this.blocked || this.conflict) this.candidate = null;
  }
  /**
   * @param {string} channel
   * @param {number[]} b
   */
  observeResult(channel, b) {
    if (b[6] !== 129) return;
    // The scale can also send flagged or stored records. They never describe
    // this measurement, so they must not count against its result.
    if (validResult(b) && (b[17] || b.slice(18, 22).some(Boolean))) {
      if (!this.results) this.reason = b[17] ? 'Result flags were set.' : 'Result contained a timestamp.';
      return;
    }
    this.results++;
    this.candidate = null;
    if (this.results > 1 || this.blocked || this.conflict) return;
    this.reason = 'Result arrived outside FFF3.';
    if (channel !== 'fff3') return;
    this.reason = 'Invalid result frame.';
    if (!validResult(b)) return;
    this.reason = 'Unsupported result length or block layout.';
    if (b.length !== 68 || b[22] !== 42 || b[23] !== 4 || b[64] !== 3 || b[65] !== 3) return;
    this.reason = 'Nonzero block 03 is unsupported.';
    if (b[66]) return;
    this.reason = 'Block 04 lacked ten positive, finite inputs.';
    const z = unpackChannels(b.slice(24, 64));
    if (!z) return;
    const grams = (b[10] * 256 + b[11]) * 10;
    this.reason = 'No earlier flagged weight matched the result mass.';
    const reading = this.settled;
    if (reading?.grams !== grams) return;
    this.reason = 'Result unit or display differed from the flagged weight.';
    if (b[14] > 2 || b[15] !== (reading.unit === 'kg' ? 1 : 2)) return;
    const display = reading.unit === 'kg' ? grams / 1000 : (b[12] * 256 + b[13]) / 100;
    if (display.toFixed(b[14]) !== reading.display) return;
    this.reason = null;
    this.candidate = {
      ...reading,
      at: Date.now(),
      z,
    };
  }
  rejection() {
    if (this.blocked) return 'Overload detected.';
    if (this.conflict) return 'Conflicting flagged weights.';
    if (!this.results) return this.reason ?? 'No result received.';
    if (this.results > 1) return 'Multiple results received.';
    return this.reason;
  }
  review() {
    return this.rejection() ? null : this.candidate;
  }
}
