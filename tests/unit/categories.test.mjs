// Category contract invariants: field ownership across categories, naming conventions, default objectives merging,
// and backwards compatibility with exported settings from v2.1.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_OBJECTIVES,
  SHARED_CATEGORIES,
  categoryFieldsIn,
  categoryManagedFields,
  combineDefaultObjectives,
  getSharedCategory,
} from '../../public/shared/categories.js';
import * as S from '../../public/shared/stats.js';
import * as Act from '../../public/shared/activity.js';
import { categories, defaultCategoryHash, getCategory } from '../../public/js/categories/registry.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;
const SLUG = /^[a-z][a-z0-9-]*$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

test('every shared category has a unique slug id and valid camelCase field names', () => {
  const ids = new Set();
  for (const cat of SHARED_CATEGORIES) {
    assert.match(cat.id, SLUG, `category id '${cat.id}' must be a lowercase slug`);
    assert.ok(!ids.has(cat.id), `duplicate category id '${cat.id}'`);
    ids.add(cat.id);
    assert.ok(
      cat.separateRecords
        ? cat.fields.length === 0 && categoryManagedFields(cat.id) === null
        : cat.fields.length + (cat.fieldPrefixes?.length ?? 0) > 0,
      `category '${cat.id}' must declare either separate records or daily fields`,
    );
    const own = new Set();
    for (const f of [...cat.fields, ...cat.legacyFields]) {
      assert.match(f, CAMEL_CASE, `field '${f}' in '${cat.id}' must be camelCase`);
      assert.ok(!FORBIDDEN_KEYS.has(f), `field '${f}' in '${cat.id}' is a forbidden key`);
      assert.ok(!own.has(f), `field '${f}' is listed twice in '${cat.id}'`);
      own.add(f);
    }
  }
});

test('no entry field (active or legacy) belongs to two categories', () => {
  /** @type {Map<string, string>} */
  const owner = new Map();
  for (const cat of SHARED_CATEGORIES) {
    for (const f of [...cat.fields, ...cat.legacyFields]) {
      const existing = owner.get(f);
      assert.equal(existing, undefined, `field '${f}' belongs to both '${existing}' and '${cat.id}'`);
      owner.set(f, cat.id);
    }
  }
});

test('a field prefix is camelCase, ends with an underscore and matches no other field or prefix', () => {
  const prefixes = SHARED_CATEGORIES.flatMap((cat) => cat.fieldPrefixes ?? []);
  const fields = SHARED_CATEGORIES.flatMap((cat) => [...cat.fields, ...cat.legacyFields]);
  assert.ok(prefixes.length > 0);
  for (const [i, prefix] of prefixes.entries()) {
    assert.match(prefix, /^[a-z][a-zA-Z0-9]*_$/);
    assert.deepEqual(
      [...fields, ...prefixes.filter((_, j) => j !== i)].filter((f) => f.startsWith(prefix)),
      [],
    );
  }
});

test('categoryFieldsIn adds the fields of the entry that match a prefix of the category', () => {
  const entry = { steps: 5, bodyReading_a: {}, bodyReading_b: {}, bodyOther: 1 };
  assert.deepEqual(categoryFieldsIn('body', entry), ['bodyReading_a', 'bodyReading_b']);
  assert.deepEqual(categoryFieldsIn('body', null), []);
  assert.deepEqual(categoryFieldsIn('move', entry), ['steps']);
  assert.equal(categoryFieldsIn('unknown', entry), null);
});

test('no default objective key belongs to two categories', () => {
  /** @type {Map<string, string>} */
  const owner = new Map();
  for (const cat of SHARED_CATEGORIES) {
    for (const k of Object.keys(cat.defaultObjectives || {})) {
      const existing = owner.get(k);
      assert.equal(existing, undefined, `objective '${k}' belongs to both '${existing}' and '${cat.id}'`);
      owner.set(k, cat.id);
    }
  }
  assert.throws(
    () =>
      combineDefaultObjectives([
        { id: 'a', fields: ['aVal'], legacyFields: [], defaultObjectives: { sharedKey: 1 } },
        { id: 'b', fields: ['bVal'], legacyFields: [], defaultObjectives: { sharedKey: 2 } },
      ]),
    /Duplicate default objective 'sharedKey'/,
  );
});

test('getSharedCategory and categoryManagedFields resolve known categories and reject unknown ones', () => {
  assert.equal(getSharedCategory('sleep')?.id, 'sleep');
  assert.equal(getSharedCategory('move')?.id, 'move');
  assert.equal(getSharedCategory('unknown'), null);

  const sleepFields = categoryManagedFields('sleep');
  assert.ok(sleepFields);
  for (const f of S.SLEEP_FIELDS) assert.ok(sleepFields.includes(f));
  assert.ok(sleepFields.includes('napHours'));
  assert.ok(sleepFields.includes('screenInBedPending'));

  assert.deepEqual(categoryManagedFields('move'), [...Act.ACTIVITY_FIELDS]);
  assert.equal(categoryManagedFields('unknown'), null);
});

test('combineDefaultObjectives merges a new category into mergeSettings without touching existing ones', () => {
  const extended = combineDefaultObjectives([
    ...SHARED_CATEGORIES,
    { id: 'mood', fields: ['moodScore'], legacyFields: [], defaultObjectives: { moodTarget: { goal: 4, ideal: 5 } } },
  ]);
  const merged = S.mergeSettings({ objectives: { moodTarget: { goal: 3 } } }, extended);
  assert.deepEqual(merged.objectives.moodTarget, { goal: 3, ideal: 5 });
  assert.deepEqual(merged.objectives.sleepHours, DEFAULT_OBJECTIVES.sleepHours);
  assert.deepEqual(merged.objectives.steps, DEFAULT_OBJECTIVES.steps);
});

test('exported v2.1.0 settings documents load unchanged through mergeSettings', () => {
  // Fixture exported by the current v2.1.0 generator.
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'demo.json'), 'utf8'));
  const demoMerged = S.mergeSettings(demo.settings);
  assert.equal(demoMerged.profile.name, 'Alex');
  assert.deepEqual(demoMerged.objectives, DEFAULT_OBJECTIVES);

  // Realistic exported v2.1.0 settings with partial overrides, custom step goals and archived sections.
  const v21Export = {
    version: 1,
    rev: 42,
    updatedAt: '2026-12-12T10:00:00.000Z',
    settings: {
      profile: { name: 'Jordan' },
      objectives: {
        sleepHours: { ideal: 8.5, goal: 7.5, critical: 5 },
        sleepNeed: 7.5,
        bedtime: { ideal: '22:00', goal: '22:45' },
        steps: { goal: 8000, weeklySteps: 56000, distanceUnit: 'mi' },
        legacyArchivedMetric: { goal: 10 },
      },
      habits: [{ id: 'archived-habit', name: 'Read' }],
    },
    entries: {},
  };

  const merged = S.mergeSettings(v21Export.settings);
  assert.deepEqual(merged, {
    profile: { name: 'Jordan' },
    objectives: {
      ...DEFAULT_OBJECTIVES,
      sleepHours: { ideal: 8.5, goal: 7.5, critical: 5 },
      sleepNeed: 7.5,
      bedtime: { ideal: '22:00', goal: '22:45', critical: '01:00' },
      steps: {
        goal: 8000,
        ideal: 10000,
        weeklySteps: 56000,
        activeDaysPerWeek: 5,
        showDistance: true,
        distanceUnit: 'mi',
        strideCm: 76,
      },
    },
  });
  assert.equal(/** @type {any} */ (merged.objectives).legacyArchivedMetric, undefined);
  assert.equal(/** @type {any} */ (merged).habits, undefined);
});

test('client category registry stays in sync with shared categories and satisfies the contract', () => {
  assert.deepEqual(
    categories.map((c) => c.id),
    SHARED_CATEGORIES.map((c) => c.id),
  );
  const aliasKeys = new Set();
  for (const cat of categories) {
    const shared = getSharedCategory(cat.id);
    assert.ok(shared);
    assert.equal(getCategory(cat.id), cat);
    assert.deepEqual(cat.fields, shared.fields);
    assert.deepEqual(cat.legacyFields, shared.legacyFields);
    assert.deepEqual(cat.defaultObjectives, shared.defaultObjectives);
    assert.ok(cat.name && cat.icon && cat.description);
    assert.ok(cat.theme?.accent && cat.theme?.className);
    assert.ok(cat.routes.length > 0);
    assert.match(defaultCategoryHash(cat), new RegExp(`^#/${cat.id}/`));
    const routePaths = new Set();
    for (const r of cat.routes) {
      assert.ok(!routePaths.has(r.path), `duplicate route '${r.path}' in '${cat.id}'`);
      routePaths.add(r.path);
      assert.equal(typeof r.render, 'function');
    }
    assert.equal(typeof cat.hasData, 'function');
    assert.equal(cat.hasData(undefined), false);
    assert.equal(cat.hasData({}), false);
    assert.equal(typeof cat.homeCard?.metrics, 'function');
    for (const alias of Object.keys(cat.legacyAliases || {})) {
      assert.ok(!aliasKeys.has(alias), `duplicate legacy alias '${alias}'`);
      aliasKeys.add(alias);
    }
  }
  assert.equal(getCategory('unknown'), null);
});
