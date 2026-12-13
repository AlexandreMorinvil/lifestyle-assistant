import { test, expect, openRoute } from './fixtures.mjs';

// Every page of the app: the 16 routes checked by hand during the audit, plus Sleep reminders, Android permissions
// and the old #/goals address of the objectives.
const ROUTES = [
  'home',
  'dashboard',
  'log',
  'assist',
  'stats',
  'history',
  'settings/sleep',
  'settings/sleep/objectives',
  'settings/sleep/reminders',
  'goals',
  'move/overview',
  'move/trends',
  'settings/move',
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
