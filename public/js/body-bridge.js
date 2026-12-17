// @ts-check
// Thin Capacitor adapter for the native Android Body plugin: Bluetooth scale sessions, their permission, saving files.
// In regular browsers it reports "not supported" and the Body category uses Web Bluetooth and downloads instead.
import { isCapacitorNative } from './config.js';

/** @returns {any} The native plugin, or null in a browser. */
export function getBodyPlugin() {
  if (!isCapacitorNative()) return null;
  return /** @type {any} */ (globalThis).window?.Capacitor?.Plugins?.Body || null;
}

export function isBodyPluginSupported() {
  return Boolean(getBodyPlugin());
}

/** @returns {Promise<{ nearbyDevicesGranted: boolean } | null>} Null in a browser or when the plugin fails. */
export async function getScalePermissionStatus() {
  try {
    const res = await getBodyPlugin()?.getPermissionStatus();
    return res ? { nearbyDevicesGranted: Boolean(res.granted) } : null;
  } catch {
    return null;
  }
}

/** Asks for the permission to find a scale, or opens the app's Android settings when Android no longer asks. */
export async function requestScalePermission() {
  try {
    await getBodyPlugin()?.requestPermission();
  } catch {
    // The permission row shows the status read afterwards.
  }
}
