// Synthetic packets of the SAMPO BF-Z2401BL scale: a settled weight of 70.00 kg and its body composition result.
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES = path.resolve(import.meta.dirname, '..', 'fixtures', 'body');
export const readFixture = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8'));
export const hexBytes = (hex) => hex.split(' ').map((x) => parseInt(x, 16));

/** Completes a frame with its length and checksum. */
export function packet(bytes) {
  const b = [...bytes];
  b[2] = b.length + 1;
  return [...b, b.slice(2).reduce((sum, x) => sum + x, 0) & 255];
}

/** A live weight packet in kg. */
export function weightPacket(grams = 70_000, { stable = true } = {}) {
  const count = grams / 10;
  return packet([
    51,
    204,
    0,
    0,
    0,
    3,
    128,
    0,
    count >> 8,
    count & 255,
    count >> 8,
    count & 255,
    2,
    1,
    3,
    stable ? 128 : 0,
  ]);
}
export const overloadPacket = packet([51, 204, 0, 0, 0, 3, 128, 0, 0, 0, 0, 0, 2, 1, 3, 64]);
/** The result for 70.00 kg, as the real scale lays it out: block 04 with ten inputs, then an empty block 03. */
export const resultPacket = packet([...hexBytes(readFixture('composition').hex).slice(0, -1), 3, 3, 0]);

/** The result with some bytes replaced from `offset`, and a valid checksum again. */
export function changedResult(offset, ...bytes) {
  const b = resultPacket.slice(0, -1);
  b.splice(offset, bytes.length, ...bytes);
  return packet(b);
}
