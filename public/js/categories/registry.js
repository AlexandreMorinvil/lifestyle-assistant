// @ts-check
// Client category registry: lists every tracking category in display order.
import sleep from './sleep/index.js';
import move from './move/index.js';
import body, { weightHistory } from './body/index.js';
import { createTraining } from './training/index.js';

/** @import { CategoryDefinition } from '../../shared/types.js' */

/** Every active category in display order. Add new categories here and in `public/shared/categories.js`. */
/** @type {readonly CategoryDefinition[]} */
export const categories = Object.freeze([sleep, move, body, createTraining(weightHistory)]);

/** @type {Map<string, CategoryDefinition>} */
const BY_ID = new Map(categories.map((c) => [c.id, c]));

/**
 * Looks up a category by its canonical id.
 * @param {string | undefined} id
 * @returns {CategoryDefinition | null}
 */
export function getCategory(id) {
  return id ? (BY_ID.get(id) ?? null) : null;
}

/**
 * Default hash address for opening a category (for example `#/sleep/dashboard`).
 * @param {CategoryDefinition} cat
 * @returns {string}
 */
export function defaultCategoryHash(cat) {
  const path = cat.defaultRoute ?? cat.routes[0]?.path ?? '';
  return path ? `#/${cat.id}/${path}` : `#/${cat.id}`;
}
