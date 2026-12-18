import { test, expect, openRoute } from './fixtures.mjs';

// Every canonical page of the app renders without errors.
const ROUTES = [
  'home',
  'sleep/dashboard',
  'sleep/log',
  'sleep/assist',
  'sleep/stats',
  'sleep/history',
  'settings/sleep',
  'settings/sleep/objectives',
  'settings/sleep/reminders',
  'move/overview',
  'move/trends',
  'settings/move',
  'settings/move/objectives',
  'settings/move/counting',
  'body/overview',
  'body/overview/bodyFat',
  'body/history',
  'body/report',
  'settings/body',
  'training/today',
  'training/history',
  'training/progress',
  'training/exercises',
  'training/data',
  'settings/training',
  'settings',
  'settings/backend',
  'settings/android',
  'settings/android/permissions',
  'data',
  'profile',
];

for (const route of ROUTES) {
  test(`#/${route} renders a heading without errors @smoke`, async ({ page }) => {
    await openRoute(page, route);
    const heading = page.locator('main#view').locator('h1, h2').first();
    await expect(heading).toBeVisible();
    await expect(heading).not.toHaveText('');
    await expect(page.locator('main#view')).not.toContainText('Could not initialize');
  });
}

// Legacy URLs from before Step 10 still work and redirect to their canonical #/<category>/<path> address.
const LEGACY_REDIRECTS = [
  ['dashboard', '#/sleep/dashboard'],
  ['dashboard/2026-06-29', '#/sleep/dashboard/2026-06-29'],
  ['stats', '#/sleep/stats'],
  ['history', '#/sleep/history'],
  ['log', '#/sleep/log'],
  ['log/2026-06-29', '#/sleep/log/2026-06-29'],
  ['assist', '#/sleep/assist'],
  ['goals', '#/settings/sleep/objectives'],
  ['activity', '#/move/overview'],
  ['activity/overview/2026-06-24', '#/move/overview/2026-06-24'],
  ['activity/stats', '#/move/trends'],
  ['activity/history', '#/move/trends'],
  ['activity/trends', '#/move/trends'],
  ['move/stats', '#/move/trends'],
  ['move/history', '#/move/trends'],
  ['settings/activity', '#/settings/move'],
];

test('every legacy URL redirects to its canonical hash and renders', async ({ page }) => {
  await openRoute(page, 'home');
  for (const [legacy, canonical] of LEGACY_REDIRECTS) {
    await page.goto(`/#/${legacy}`);
    await expect(page).toHaveURL(new RegExp(`${canonical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    const heading = page.locator('main#view').locator('h1, h2').first();
    await expect(heading).toBeVisible();
  }
});
