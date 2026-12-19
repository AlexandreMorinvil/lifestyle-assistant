// @ts-check
// Centralized registry of Android permissions requested by each feature of Lifestyle Assistant.
// Pure module (no DOM/Capacitor access) so it can be shared and unit-tested.

/**
 * One Android permission a feature needs.
 * @typedef {object} PermissionDef
 * @property {string} id
 * @property {string} label
 * @property {string} description
 * @property {string} statusKey Field of the native status object that is true when the permission is granted.
 * @property {string} action Native action that requests or opens the setting.
 * @property {string} actionLabelWhenDenied
 * @property {string | null} actionLabelWhenGranted `null` hides the button once granted.
 * @property {boolean} [optional] When true, missing this permission does not inflate required missing-count badges.
 */

/**
 * The permissions of one feature.
 * @typedef {object} PermissionGroup
 * @property {string} id
 * @property {string} title
 * @property {string} icon
 * @property {string} description
 * @property {string} settingsHref
 * @property {string} settingsLabel
 * @property {string} [activeKey] Optional status flag indicating whether this feature is enabled on this device.
 *   When present and falsy, permissions in this group are excluded from missing-count warning badges.
 * @property {readonly PermissionDef[]} permissions
 */

/**
 * A group checked against the live status, from `evaluatePermissionGroup()`.
 * @typedef {PermissionGroup & {
 *   active: boolean,
 *   items: (PermissionDef & { granted: boolean, optional: boolean, required: boolean })[],
 *   grantedCount: number,
 *   missingCount: number,
 *   requiredTotalCount: number,
 *   requiredGrantedCount: number,
 *   totalCount: number,
 *   allGranted: boolean,
 * }} EvaluatedPermissionGroup
 */

/** @typedef {Record<string, unknown>} NativePermissionStatus Status flags reported by the Android plugin. */

/** @type {readonly PermissionGroup[]} */
export const ANDROID_PERMISSION_GROUPS = Object.freeze([
  Object.freeze({
    id: 'sleep',
    title: 'Sleep',
    icon: 'moon',
    description:
      'Used by Android screen wind-down notifications, full-screen bedtime alerts, and overnight Sleep Guard.',
    settingsHref: '#/settings/sleep/reminders',
    settingsLabel: 'Sleep reminders',
    permissions: Object.freeze([
      Object.freeze({
        id: 'notifications',
        label: 'Notifications',
        description: 'Required for the screen wind-down reminder and overnight sleep guard indicator.',
        statusKey: 'notificationsGranted',
        action: 'notifications',
        actionLabelWhenDenied: 'Allow',
        actionLabelWhenGranted: null,
      }),
      Object.freeze({
        id: 'overlay',
        label: 'Display over other apps',
        description: 'Allows the bedtime alert and overnight sleep guard to appear on wake & unlock.',
        statusKey: 'overlayGranted',
        action: 'overlay',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: 'Settings',
      }),
      Object.freeze({
        id: 'exactAlarms',
        label: 'Exact alarms',
        description: 'Ensures reminders and overnight sleep guard start right on time.',
        statusKey: 'exactAlarmsGranted',
        action: 'exactAlarms',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: null,
      }),
      Object.freeze({
        id: 'battery',
        label: 'Unrestricted battery',
        description: 'Recommended so Android does not pause overnight sleep guard in the middle of the night.',
        statusKey: 'batteryOptimizationIgnored',
        action: 'battery',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: 'Settings',
      }),
    ]),
  }),
  Object.freeze({
    id: 'move',
    title: 'Walk',
    icon: 'activity',
    description:
      'Used only if you enable automatic daily step counting on this phone. No location permission is requested.',
    settingsHref: '#/settings/move/counting',
    settingsLabel: 'Automatic counting',
    activeKey: 'moveCountingEnabled',
    permissions: Object.freeze([
      Object.freeze({
        id: 'activityRecognition',
        label: 'Physical activity',
        description: 'Counts daily steps using your phone’s built-in step sensor without location access.',
        statusKey: 'activityRecognitionGranted',
        action: 'activityRecognition',
        actionLabelWhenDenied: 'Allow',
        actionLabelWhenGranted: null,
      }),
      Object.freeze({
        id: 'notifications',
        label: 'Notifications',
        description: 'Optional — shows the ongoing step counter notification with quick Pause/Resume controls.',
        statusKey: 'notificationsGranted',
        action: 'notifications',
        actionLabelWhenDenied: 'Allow',
        actionLabelWhenGranted: null,
        optional: true,
      }),
      Object.freeze({
        id: 'battery',
        label: 'Unrestricted battery',
        description:
          'Optional — helps keep accelerometer step counting reliable when a hardware step counter is unavailable.',
        statusKey: 'batteryOptimizationIgnored',
        action: 'battery',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: 'Settings',
        optional: true,
      }),
    ]),
  }),
  Object.freeze({
    id: 'body',
    title: 'Body',
    icon: 'body',
    description: 'Used only while you measure with a Bluetooth scale. Asked the first time you take a measurement.',
    settingsHref: '#/settings/body',
    settingsLabel: 'Body settings',
    activeKey: 'nearbyDevicesGranted',
    permissions: Object.freeze([
      Object.freeze({
        id: 'nearbyDevices',
        label: 'Nearby devices',
        description:
          'Finds your scale over Bluetooth. Android 11 and older ask for location instead; the app never reads your location.',
        statusKey: 'nearbyDevicesGranted',
        action: 'nearbyDevices',
        actionLabelWhenDenied: 'Allow',
        actionLabelWhenGranted: null,
        optional: true,
      }),
    ]),
  }),
]);

/**
 * @param {readonly PermissionGroup[] | unknown} [groups]
 * @returns {readonly PermissionGroup[]} An empty list when `groups` is not an array.
 */
export function listPermissionGroups(groups = ANDROID_PERMISSION_GROUPS) {
  return Array.isArray(groups) ? groups : [];
}

/**
 * @param {string} groupId
 * @param {readonly PermissionGroup[]} [groups]
 * @returns {PermissionGroup | null}
 */
export function getPermissionGroup(groupId, groups = ANDROID_PERMISSION_GROUPS) {
  return listPermissionGroups(groups).find((g) => g.id === groupId) || null;
}

/**
 * Evaluates a single feature permission group against a live native status object.
 * Inactive groups (`activeKey` falsy) and optional permissions never inflate `missingCount`.
 * @param {PermissionGroup} group
 * @param {NativePermissionStatus | null} [status]
 * @returns {EvaluatedPermissionGroup}
 */
export function evaluatePermissionGroup(group, status = {}) {
  const safeStatus = status && typeof status === 'object' ? status : {};
  const active = group?.activeKey ? Boolean(safeStatus[group.activeKey]) : true;
  const perms = Array.isArray(group?.permissions) ? group.permissions : [];
  const items = perms.map((perm) => {
    const optional = Boolean(perm.optional);
    return {
      ...perm,
      granted: Boolean(safeStatus[perm.statusKey]),
      optional,
      required: active && !optional,
    };
  });
  const grantedCount = items.filter((item) => item.granted).length;
  const totalCount = items.length;
  const requiredItems = items.filter((item) => item.required);
  const requiredTotalCount = requiredItems.length;
  const requiredGrantedCount = requiredItems.filter((item) => item.granted).length;
  const missingCount = requiredTotalCount - requiredGrantedCount;

  return {
    ...group,
    active,
    items,
    grantedCount,
    missingCount,
    requiredTotalCount,
    requiredGrantedCount,
    totalCount,
    allGranted: requiredTotalCount > 0 ? missingCount === 0 : totalCount > 0 && !active ? true : missingCount === 0,
  };
}

/**
 * Evaluates all registered feature permission groups and computes deduplicated
 * overall counts across unique required Android permissions (counting shared grants once,
 * and excluding inactive feature groups and optional permissions from missing-count badges).
 * @param {NativePermissionStatus | null} [status]
 * @param {readonly PermissionGroup[]} [groups]
 * @returns {{ groups: EvaluatedPermissionGroup[], uniqueIds: string[], grantedCount: number, missingCount: number,
 *   totalCount: number, allGranted: boolean }}
 */
export function summarizeAndroidPermissions(status = {}, groups = ANDROID_PERMISSION_GROUPS) {
  const evaluatedGroups = listPermissionGroups(groups).map((g) => evaluatePermissionGroup(g, status));
  /** @type {Map<string, boolean>} */
  const uniqueRequiredById = new Map();

  for (const group of evaluatedGroups) {
    for (const item of group.items) {
      if (!item.required) continue;
      if (!uniqueRequiredById.has(item.id)) {
        uniqueRequiredById.set(item.id, item.granted);
      } else if (item.granted) {
        uniqueRequiredById.set(item.id, true);
      }
    }
  }

  const uniqueIds = [...uniqueRequiredById.keys()];
  const totalCount = uniqueIds.length;
  const grantedCount = [...uniqueRequiredById.values()].filter(Boolean).length;
  const missingCount = totalCount - grantedCount;

  return {
    groups: evaluatedGroups,
    uniqueIds,
    grantedCount,
    missingCount,
    totalCount,
    allGranted: totalCount > 0 && missingCount === 0,
  };
}
