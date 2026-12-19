import { test, expect, openRoute } from './fixtures.mjs';

test('Training opens lazily, shares the theme and plans a session @smoke', async ({ page }) => {
  await openRoute(page, 'home');
  expect(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/training/client.js')),
    ),
  ).toBe(false);
  await page.locator('.cat-training').click();
  const training = page.locator('la-training');
  await expect(page).toHaveURL(/#\/training\/progress$/);
  await expect(page.getByTestId('training-hero')).toContainText('Training');
  await expect(training.getByRole('heading', { name: 'Progress' })).toBeVisible();
  expect(await page.locator('#cat-nav a').evaluateAll((tabs) => tabs.map((a) => a.dataset.view))).toEqual([
    'progress',
    'history',
    'exercises',
    'today',
    'settings',
  ]);
  const before = await training.locator('.training').evaluate((el) => globalThis.getComputedStyle(el).color);
  await page.locator('#theme').click();
  await expect
    .poll(() => training.locator('.training').evaluate((el) => globalThis.getComputedStyle(el).color))
    .not.toBe(before);
  await page.locator('#cat-nav [data-view=history]').click();
  await expect(page.getByTestId('training-hero')).toHaveCount(0);
  await training.getByRole('button', { name: 'Plan a session' }).first().click();
  const dialog = training.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Legs', exact: true }).click();
  await dialog.getByLabel('Note').fill('Sample plan');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('#cat-nav [data-view=today]').click();
  await expect(training.getByText('Sample plan')).toBeVisible();
  for (const route of ['progress', 'exercises', 'settings']) {
    await page.locator('#cat-nav [data-view=' + route + ']').click();
    await expect(training.locator('h1')).toContainText(new RegExp(route, 'i'));
    expect(await page.evaluate(() => globalThis.document.body.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize().width,
    );
  }
  await training.getByRole('link', { name: 'Export & import' }).click();
  await expect(training.getByRole('button', { name: 'Save a backup file' })).toBeVisible();
  await page.goto('/#/body/overview');
  await expect(training).toHaveCount(0);
});

test('a completed session reaches Home, the server and a second device @smoke', async ({
  page,
  openDevice,
  server,
}) => {
  await openRoute(page, 'training');
  const training = page.locator('la-training');
  await page.getByTestId('training-hero-today').click();
  await expect(page).toHaveURL(/#\/training\/today$/);
  await training.getByRole('button', { name: /^Abs/ }).click();
  await training.getByRole('button', { name: 'Start Abs' }).click();
  await training.getByRole('button', { name: 'Add exercise', exact: true }).click();
  const picker = training.getByRole('dialog', { name: 'Add exercise' });
  await picker.getByRole('searchbox').fill('Plank');
  await picker.getByRole('button', { name: 'Plank', exact: true }).click();
  const panel = training.getByRole('region', { name: 'Plank', exact: true });
  await panel.getByLabel('Time: minutes').fill('2');
  await panel.getByRole('button', { name: /^Log set/ }).click();
  await expect(panel.locator('.today-sets')).toContainText('2');
  await training.getByRole('button', { name: 'End', exact: true }).click();
  await training.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
  await expect(training.getByText('1 exercise, 1 set')).toBeVisible();
  await page.goto('/#/home');
  await expect(page.locator('.cat-training .cat-metric b')).toHaveText(['1', '1']);
  await expect
    .poll(async () => (await (await fetch(server.baseURL + '/api/v1/training/summary')).json()).completed.length)
    .toBe(1);
  const other = await openDevice();
  await openRoute(other, 'training/today');
  await expect(other.locator('la-training .session-rows')).toContainText('Plank');
  await other.goto('/#/training/progress');
  await expect(other.locator('la-training .metric').first()).toContainText('1');
  // The Training chart follows the page's period: 1 month by default, by week; 7 days, by day.
  const periods = other.locator('la-training .dash-head .segmented button');
  await expect(periods).toHaveText(['7 days', '1 month', '3 months', '6 months', '1 year', 'All']);
  await expect(periods.filter({ hasText: '1 month' })).toHaveAttribute('aria-pressed', 'true');
  await expect(other.locator('la-training .mix-board')).toHaveCount(0);
  const bars = other.locator('la-training .combined-bars > button');
  expect(await bars.count()).toBeGreaterThanOrEqual(5);
  await periods.filter({ hasText: '7 days' }).click();
  await expect(bars).toHaveCount(7);
  await expect(bars.last()).toContainText('1');
  await expect(other.locator('la-training .metric').first()).toContainText('1');
  // One session type has the whole share, so there is nothing to fold out.
  await expect(other.locator('la-training .share-toggle')).toHaveCount(0);
  expect(await other.evaluate(() => globalThis.document.body.scrollWidth)).toBeLessThanOrEqual(
    other.viewportSize().width,
  );
});

test('Body measurements take precedence over imported Training weights', async ({ page, server }) => {
  const at = '2026-06-20T09:00:00.000Z';
  const payload = {
    app: 'sports-tracker',
    format: 6,
    exportedAt: at,
    data: {
      sessionTypes: [],
      exercises: [],
      sessions: [],
      bodyWeights: [{ id: 'test', weight: 65, unit: 'kg', at, createdAt: at, updatedAt: at }],
    },
  };
  const patch = await fetch(server.baseURL + '/api/v1/entries/2026-06-29', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        bodyReading_test: { at: Date.parse('2026-06-29T10:00:00Z'), grams: 71250, source: 'manual', values: {} },
      },
    }),
  });
  expect(patch.ok).toBeTruthy();
  await openRoute(page, 'training/data');
  const training = page.locator('la-training');
  await expect(training.locator('input[type=file]').first()).toBeAttached();
  await training
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
  await training.getByRole('button', { name: 'Replace with backup' }).click();
  await expect(training.getByText('Backup restored')).toBeVisible();
  await page.goto('/#/training/progress');
  await expect(training.locator('.body-weight strong').first()).toContainText('71.25 kg');
  await expect(training.locator('.body-weight strong').last()).toContainText('65 kg');
  await expect.poll(async () => (await server.entry('2026-06-29')).bodyReading_test.grams).toBe(71250);
});

test.describe('Offline Training', () => {
  test.use({ serviceWorkers: 'allow', allowedErrors: [/ERR_INTERNET_DISCONNECTED|Failed to fetch|ERR_FAILED/] });
  test('the app shell can open Training offline and sync an active session on reconnect', async ({
    page,
    context,
    server,
  }) => {
    await openRoute(page, 'home');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
        );
    });
    await context.setOffline(true);
    await page.locator('.cat-training').click();
    await page.getByTestId('training-hero-today').click();
    await page.locator('la-training').getByRole('button', { name: 'Start session', exact: true }).click();
    await expect(page.locator('la-training .session-bar')).toBeVisible();
    const summary = async () => (await (await fetch(server.baseURL + '/api/v1/training/summary')).json()).active;
    expect(await summary()).toBe(false);
    await page.reload();
    await expect(page.locator('la-training .session-bar')).toBeVisible();
    // While a session is open, Training opens on Today, and the banner offers to resume it.
    await page.goto('/#/home');
    await page.locator('.cat-training').click();
    await expect(page).toHaveURL(/#\/training\/today$/);
    await page.locator('#cat-nav [data-view=progress]').click();
    await expect(page.getByTestId('training-hero-today')).toContainText('Resume session');
    await context.setOffline(false);
    await expect.poll(summary).toBe(true);
  });
});
