// @ts-check
// Shared category definitions (id, entry fields, legacy fields and default objectives), imported by both the server
// and the web client registry. No DOM or UI wiring lives here.

/** @import { Objectives, SharedCategory } from './types.js' */

/** @type {SharedCategory} */
export const SLEEP_CATEGORY = Object.freeze({
  id: 'sleep',
  fields: Object.freeze([
    'wake',
    'outOfBed',
    'napMin',
    'disrupted',
    'disruptedMin',
    'sleepNote',
    'bedtime',
    'screenInBedMin',
    'screenNote',
    'screenInBedPending',
  ]),
  legacyFields: Object.freeze(['napHours']),
  defaultObjectives: Object.freeze({
    sleepHours: Object.freeze({ ideal: 8, goal: 7, critical: 4 }),
    sleepNeed: 7,
    bedtime: Object.freeze({ ideal: '22:30', goal: '23:00', critical: '01:00' }),
    wake: Object.freeze({ ideal: '05:30', goal: '07:00', critical: '10:00' }),
    outOfBed: Object.freeze({ ideal: 1, goal: 5, critical: 30 }),
    screenInBed: Object.freeze({ ideal: 0, goal: 15, critical: 90 }),
    naps: Object.freeze({ inScore: true, withoutNight: false }),
  }),
});

/** @type {SharedCategory} */
export const MOVE_CATEGORY = Object.freeze({
  id: 'move',
  fields: Object.freeze(['steps']),
  legacyFields: Object.freeze([]),
  defaultObjectives: Object.freeze({
    steps: Object.freeze({
      goal: 7000,
      ideal: 10000,
      weeklySteps: 49000,
      activeDaysPerWeek: 5,
      showDistance: true,
      distanceUnit: 'km',
      strideCm: 76,
    }),
  }),
});

/**
 * Body keeps one entry field per measurement (`bodyReading_<id>`), so several measurements on one day, also from
 * different devices, sync and merge independently.
 * @type {SharedCategory}
 */
export const BODY_CATEGORY = Object.freeze({
  id: 'body',
  fields: Object.freeze([]),
  fieldPrefixes: Object.freeze(['bodyReading_']),
  legacyFields: Object.freeze([]),
  defaultObjectives: Object.freeze({}),
});

/** Training records have their own ids and version cursor, independent of daily entries. */
export const TRAINING_CATEGORY = Object.freeze({
  id: 'training',
  separateRecords: true,
  fields: Object.freeze([]),
  legacyFields: Object.freeze([]),
  defaultObjectives: Object.freeze({}),
});

/** Every active category in display order. Add new categories here and in `public/js/categories/registry.js`. */
export const SHARED_CATEGORIES = Object.freeze([SLEEP_CATEGORY, MOVE_CATEGORY, BODY_CATEGORY, TRAINING_CATEGORY]);

/**
 * Looks up a shared category definition by its canonical id.
 * @param {string} id
 * @param {readonly SharedCategory[]} [categories]
 * @returns {SharedCategory | null}
 */
export function getSharedCategory(id, categories = SHARED_CATEGORIES) {
  return categories.find((c) => c.id === id) ?? null;
}

/**
 * Every entry field cleared when deleting a category (`fields` plus `legacyFields`), or null if `categoryId` is unknown.
 * @param {string} categoryId
 * @param {readonly SharedCategory[]} [categories]
 * @returns {string[] | null}
 */
export function categoryManagedFields(categoryId, categories = SHARED_CATEGORIES) {
  const cat = getSharedCategory(categoryId, categories);
  if (!cat || cat.separateRecords) return null;
  return [...cat.fields, ...cat.legacyFields];
}

/**
 * The fields to clear when deleting a category from one entry: its managed fields, plus the fields present in `entry`
 * that start with one of the category's `fieldPrefixes`. Null if `categoryId` is unknown.
 * @param {string} categoryId
 * @param {Record<string, unknown> | null | undefined} entry
 * @param {readonly SharedCategory[]} [categories]
 * @returns {string[] | null}
 */
export function categoryFieldsIn(categoryId, entry, categories = SHARED_CATEGORIES) {
  const managed = categoryManagedFields(categoryId, categories);
  if (!managed) return null;
  const prefixes = getSharedCategory(categoryId, categories)?.fieldPrefixes ?? [];
  return [...managed, ...Object.keys(entry ?? {}).filter((f) => prefixes.some((p) => f.startsWith(p)))];
}

/**
 * Combines `defaultObjectives` from every category into one flat objectives object. Throws when two categories claim
 * the same objective key.
 * @param {readonly SharedCategory[]} [categories]
 * @returns {Record<string, any>}
 */
export function combineDefaultObjectives(categories = SHARED_CATEGORIES) {
  /** @type {Record<string, any>} */
  const combined = {};
  for (const cat of categories) {
    for (const [key, value] of Object.entries(cat.defaultObjectives || {})) {
      if (key in combined) {
        throw new Error(`Duplicate default objective '${key}' in category '${cat.id}'`);
      }
      combined[key] = value;
    }
  }
  return combined;
}

/** @type {Objectives} */
export const DEFAULT_OBJECTIVES = /** @type {Objectives} */ (combineDefaultObjectives(SHARED_CATEGORIES));
