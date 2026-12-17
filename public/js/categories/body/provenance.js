// @ts-check
// Where the values of a reading come from, in words.
import { BODY_PARTS } from './model/metrics.js';
import { deviceName } from './scales/registry.js';

/** @import { Reading } from './types.js' */

/** "muscle.all" or "fat1" (kind and index in BODY_PARTS) in words. @param {string} code */
function regionName(code) {
  if (code.endsWith('.all')) return `all ${code.slice(0, -4)} regions`;
  return `${BODY_PARTS[Number(code.slice(-1))].toLowerCase()} ${code.slice(0, -1)}`;
}

/** @param {Reading} reading */
export function provenance(reading) {
  const parts = [];
  const device = deviceName(reading);
  const scaleName = device ?? 'your scale';
  if (reading.model) {
    parts.push(`Measured with ${scaleName}. Body composition is an estimate based on your height, age and sex.`);
  } else if (reading.source === 'scale') {
    parts.push(`Weight measured with ${scaleName}.`);
    if (Object.keys(reading.values).length) parts.push('Other values entered manually.');
  } else {
    if (device) parts.push(`Measured with ${device}.`);
    parts.push(reading.source === 'report' ? 'Imported report. Values are unverified.' : 'Entered manually.');
  }
  if (reading.heightCm) parts.push(`BMI uses ${reading.heightCm} cm.`);
  if (reading.model?.substitutions.length) {
    parts.push(`Approximate values: ${reading.model.substitutions.map(regionName).join(', ')}.`);
  }
  return parts.join(' ');
}
