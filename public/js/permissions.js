// Centralized Android permissions bridge & live status cache (safe no-op in regular browsers).
// Merges live status from SleepReminderPlugin, PedometerPlugin and BodyPlugin without overwriting shared grants,
// and keeps feature settings synchronized with Settings -> Android -> Permissions.
import * as Reminders from './reminders.js';
import * as Pedometer from './pedometer-bridge.js';
import * as BodyBridge from './body-bridge.js';

let cachedStatus = null;
const listeners = new Set();

function emitStatus(status) {
  for (const fn of listeners) {
    try {
      fn(status);
    } catch {
      // Ignore listener errors so other subscribers still receive updates.
    }
  }
}

export function isAndroidPermissionsSupported() {
  return (
    Reminders.isAndroidRemindersSupported() || Pedometer.isPedometerSupported() || BodyBridge.isBodyPluginSupported()
  );
}

export function getCachedPermissionsStatus() {
  return cachedStatus;
}

export function setCachedPermissionsStatus(status) {
  if (!status || typeof status !== 'object') return cachedStatus;
  cachedStatus = { ...cachedStatus, ...status };
  emitStatus(cachedStatus);
  return cachedStatus;
}

export function onAndroidPermissionsChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Fetches live permission status from all Android native plugins (SleepReminder + Pedometer + Body),
 * merges shared grants without clobbering, and updates the shared cache.
 */
export async function getAndroidPermissionsStatus() {
  if (!isAndroidPermissionsSupported()) return null;

  const [sleepStatus, pedPerms, pedStatus, scaleStatus] = await Promise.all([
    Reminders.isAndroidRemindersSupported() ? Reminders.getAndroidReminderStatus().catch(() => null) : null,
    Pedometer.isPedometerSupported() ? Pedometer.getPermissionsStatus().catch(() => null) : null,
    Pedometer.isPedometerSupported() ? Pedometer.getStatus().catch(() => null) : null,
    BodyBridge.getScalePermissionStatus(),
  ]);

  if (!sleepStatus && !pedPerms && !pedStatus && !scaleStatus) return cachedStatus;

  const merged = {
    ...(cachedStatus || {}),
    ...(sleepStatus || {}),
    ...(scaleStatus || {}),
  };

  if (pedPerms?.supported) {
    merged.activityRecognitionGranted = pedPerms.activityRecognition === 'granted';
    merged.activityRecognitionStatus = pedPerms.activityRecognition;
    // Merge shared grants without clobbering a granted status reported by the sibling plugin.
    const sleepNotif = sleepStatus ? Boolean(sleepStatus.notificationsGranted) : false;
    const pedNotif = pedPerms.notifications === 'granted';
    merged.notificationsGranted = sleepNotif || pedNotif;

    const sleepBatt = sleepStatus ? Boolean(sleepStatus.batteryOptimizationIgnored) : false;
    const pedBatt = Boolean(pedPerms.batteryOptimizationIgnored);
    merged.batteryOptimizationIgnored = sleepBatt || pedBatt;
  }

  if (pedStatus?.supported) {
    merged.moveCountingEnabled = Boolean(pedStatus.enabled);
  }

  return setCachedPermissionsStatus(merged);
}

/**
 * Triggers the native Android permission prompt or system settings screen for a permission action.
 * Returns the refreshed status when available.
 */
export async function triggerAndroidPermissionAction(action) {
  if (!isAndroidPermissionsSupported()) return null;
  if (action === 'nearbyDevices') {
    await BodyBridge.requestScalePermission();
    return getAndroidPermissionsStatus();
  }
  if (action === 'activityRecognition') {
    if (Pedometer.isPedometerSupported()) {
      const res = await Pedometer.requestActivityPermission();
      if (!res?.granted) {
        await Pedometer.openAppSettings();
      }
    }
    return getAndroidPermissionsStatus();
  }
  if (action === 'notifications') {
    if (Reminders.isAndroidRemindersSupported()) {
      const res = await Reminders.requestNotificationPermission();
      if (res) setCachedPermissionsStatus(res);
      if (res && !res.notificationsGranted) {
        await Reminders.openNotificationSettings();
      }
      return getAndroidPermissionsStatus();
    }
    if (Pedometer.isPedometerSupported()) {
      const res = await Pedometer.requestNotificationPermission();
      if (!res?.granted) {
        await Pedometer.openAppSettings();
      }
      return getAndroidPermissionsStatus();
    }
  }
  if (action === 'overlay') {
    await Reminders.openOverlaySettings();
    return cachedStatus;
  }
  if (action === 'exactAlarms') {
    await Reminders.openExactAlarmSettings();
    return cachedStatus;
  }
  if (action === 'battery') {
    if (Reminders.isAndroidRemindersSupported()) {
      await Reminders.openBatterySettings();
    } else if (Pedometer.isPedometerSupported()) {
      await Pedometer.openBatterySettings();
    }
    return cachedStatus;
  }
  return cachedStatus;
}
