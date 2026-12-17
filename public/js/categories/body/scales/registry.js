// @ts-check
// The supported scales. To add a model, create scales/<id>/index.js and list it here (see docs/body.md).
import sampoBfZ2401bl from './sampo-bf-z2401bl/index.js';

/** @import { Reading, ScaleDriver } from '../types.js' */

/** @type {readonly ScaleDriver[]} */
export const scales = Object.freeze([sampoBfZ2401bl]);

/**
 * @param {string | null | undefined} id
 * @returns {ScaleDriver | null}
 */
export const findScale = (id) => scales.find((s) => s.id === id) ?? null;

/**
 * The device a reading comes from: the one typed in, or the scale that measured it. Null when it is not known.
 * @param {Pick<Reading, 'device' | 'scale'>} reading
 */
export const deviceName = ({ device, scale }) => device ?? findScale(scale)?.name ?? null;

/**
 * The scale to measure with: the one chosen in the settings, or the first one.
 * @param {{ scaleId: string | null }} settings
 * @returns {ScaleDriver}
 */
export const activeScale = (settings) => findScale(settings.scaleId) ?? scales[0];
