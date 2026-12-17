// @ts-check
// Types of the Body module (no runtime code): readings, settings and the contract every scale driver implements.

/**
 * One saved measurement. On the synced entry of its day it is the field `bodyReading_<id>`, without `id` and `dateKey`.
 * @typedef {object} Reading
 * @property {string} id
 * @property {string} [dateKey] Day it is stored under. It stays the day it was measured on when the time zone changes.
 *   Missing before the reading is saved.
 * @property {number} at When it was measured (epoch milliseconds).
 * @property {number} grams Weight in grams.
 * @property {number | null} heightCm Height at the time, so later height changes never alter old readings.
 * @property {ReadingSource} source
 * @property {Record<string, number>} values Other measurements by metric key (see model/metrics.js). Missing ones are
 *   absent, never zero.
 * @property {string} note
 * @property {string[]} tags
 * @property {{ value: string, unit: 'kg' | 'lb' }} [display] What the scale itself displayed.
 * @property {string} [scale] Id of the scale driver that measured it.
 * @property {string} [device] Name of the device the values come from, as typed in. A reading with a `scale` does not
 *   need one: `deviceName()` in scales/registry.js gives the name for both.
 * @property {CompositionModel} [model] Set when body composition was estimated from a scale measurement.
 */

/**
 * `scale` measured by a scale, `manual` typed in, `report` imported from a body report file.
 * @typedef {'scale' | 'manual' | 'report'} ReadingSource
 */

/** @typedef {{ revision: string, substitutions: string[] }} CompositionModel */

/**
 * The synced settings section `body`, with every field present.
 * @typedef {object} BodySettings
 * @property {string | null} birthDate 'YYYY-MM-DD'.
 * @property {0 | 1 | null} sex 0 female, 1 male: the two sets of equations body composition models use.
 * @property {number | null} heightCm
 * @property {'kg' | 'lb'} weightUnit
 * @property {number | null} goalGrams
 * @property {number | null} goalBodyFat Percent.
 * @property {string | null} scaleId Scale driver to use; the first one when null or unknown.
 */

/** @typedef {{ grams: number, display: string, unit: 'kg' | 'lb', stable: boolean }} LiveWeight */

/**
 * How to find a scale and what to listen to. Sent as is to the Android plugin, which holds nothing scale-specific.
 * @typedef {object} ScaleBluetoothProfile
 * @property {number} companyId Manufacturer id in the advertisement.
 * @property {number[]} dataPrefix First bytes of the manufacturer data.
 * @property {number} dataLength Length of the manufacturer data.
 * @property {string} service GATT service: 4 hex digits or a full UUID.
 * @property {{ id: string, mode: 'notify' | 'indicate' }[]} channels Characteristics to subscribe to, in order.
 * @property {number} streamMs Longest time to wait for a result once connected.
 */

/**
 * Decodes the packets of one measurement.
 * @typedef {object} ScaleDecoder
 * @property {LiveWeight | null} live Weight on the display now, null when there is none.
 * @property {LiveWeight | null} settled Latest settled weight, null until there is one.
 * @property {(channel: string, bytes: Uint8Array | number[]) => boolean} receive Takes one notification. Returns
 *   whether `live` was updated (also when it became null).
 * @property {() => void} expire Clears `live` after a silence.
 * @property {() => number[] | null} result Raw body composition inputs that match `settled`, or null.
 * @property {(composition: boolean) => string[]} technical Lines for the technical details. No readings, no device ids.
 */

/**
 * One supported scale model: `scales/<id>/index.js` exports it and `scales/registry.js` lists it.
 * @typedef {object} ScaleDriver
 * @property {string} id Stable slug, saved with each reading.
 * @property {string} name
 * @property {ScaleBluetoothProfile} bluetooth
 * @property {{ stance: string, weightOnlyStance: string, compositionTitle: string, compositionText: string,
 *   noContact: string }} instructions What to tell the person on the scale.
 * @property {() => ScaleDecoder} createDecoder
 * @property {{
 *   supports: (person: { age: number, heightCm: number, sex: 0 | 1 }) => boolean,
 *   requirement: string,
 *   estimate: (inputs: number[], person: { grams: number, heightCm: number, sex: 0 | 1, age: number }) =>
 *     { values: Record<string, number>, model: CompositionModel },
 * } | null} composition Body composition model, or null for a scale that only weighs. `estimate` may throw.
 */

export {};
