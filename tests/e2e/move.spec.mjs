// The Move pages: the overview's week and day navigation, the steps dialog, the calendar and trends, the goals form,
// and the Move parts of the home page. Logging today's steps is in app.spec.mjs and the expanded chart dialog in
// sleep-pages.spec.mjs.
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';
import { generateDemoDocument } from '../../scripts/seed-demo.mjs';

const demo = generateDemoDocument();

// TODAY (2026-06-30) is a Tuesday, so this week starts on Monday 29 June.

test('the overview moves between weeks and opens a past day', async ({ page }) => {
  await openRoute(page, 'move/overview');
  const week = page.locator('[data-collapsible="move.overview.week"]');
  await expect(week.locator('h3')).toContainText('This week');
  await expect(page.locator('#act-week-next')).toBeDisabled();
  await expect(page.locator('#act-week-now')).toHaveCount(0);

  await page.locator('#act-week-prev').click();
  await expect(week.locator('h3')).toContainText('Week of Mon, Jun 22');
  await expect(page.locator('#act-week-next')).toBeEnabled();
  await page.locator('#act-week-now').click();
  await expect(week.locator('h3')).toContainText('This week');

  await page.locator('#act-week-prev').click();
  await page.locator('[data-view-day="2026-06-24"]').click();
  await expect(page).toHaveURL(/#\/move\/overview\/2026-06-24$/);
  await expect(page).toHaveTitle('Wed, Jun 24 · Move · Lifestyle Assistant');
  await expect(page.locator('main h1')).toHaveText('Wed, Jun 24');
  await expect(page.locator('.hero-past-badge')).toBeVisible();
  await expect(page.locator('[data-view-day="2026-06-24"]')).toHaveClass(/is-selected/);

  await page.locator('#act-date-pick').fill('2026-06-20');
  await expect(page).toHaveURL(/#\/move\/overview\/2026-06-20$/);
  await expect(week.locator('h3')).toContainText('Week of Mon, Jun 15');

  await page.locator('.act-hero-actions a[href="#/move/overview"]').click();
  await expect(page.locator('.hero-past-badge')).toHaveCount(0);
  await expect(page.locator('main h1')).toHaveText('Good evening, Alex');
});

test('a week a little behind pace shows an amber pill, and far behind a red one', async ({ page }) => {
  // By Tuesday the weekly goal (49,000) expects 14,000 steps. From 60% of that (8,400) to 500 short (13,500) the
  // week is "behind pace" in amber; below 60% it is red.
  const monday = demo.entries[YESTERDAY].steps;
  await openRoute(page, 'move/overview');
  const pill = page.locator('.act-pace-pills .pill').first();

  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill(String(11_000 - monday));
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(pill).toHaveText('3,000 behind pace');
  await expect(pill).toHaveClass(/pill-act-warn/);

  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill('0');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(pill).toHaveText(`${(14_000 - monday).toLocaleString('en-US')} behind pace`);
  await expect(pill).toHaveClass(/pill-act-low/);
});

test('the steps dialog adds, sets and clears steps, and moves between days', async ({ page, server }) => {
  await openRoute(page, 'move/overview');
  await page.locator('#act-today-ring').click();
  const dialog = page.locator('#stamp-modal');
  await expect(dialog.locator('h2')).toHaveText('Log steps for Today');
  await expect(page.locator('#steps-modal-next')).toBeDisabled();

  await dialog.locator('[data-add="500"]').click();
  await dialog.locator('[data-add="1000"]').click();
  await expect(page.locator('#steps-quick-input')).toHaveValue('1500');
  await expect(page.locator('#steps-modal-preview')).toContainText('21% of 7,000 goal');

  await page.locator('#steps-modal-prev').click();
  await expect(dialog.locator('h2')).toHaveText('Steps for Yesterday');
  await page.locator('#steps-modal-next').click();
  await expect(dialog.locator('h2')).toHaveText('Log steps for Today');

  await dialog.locator('[data-set="5000"]').click();
  await expect(page.locator('#toasts')).toContainText('Saved 5,000 steps');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.act-hero-count')).toHaveText('5,000');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 5000 });

  await page.locator('#act-today-btn').click();
  await expect(dialog.locator('h2')).toHaveText('Steps for Today');
  await page.locator('#steps-modal-clear').click();
  await expect(page.locator('#toasts')).toContainText('Cleared steps for Today');
  await expect(page.locator('.act-hero-count')).toHaveText('—');
  await expect.poll(async () => (await server.entry(TODAY))?.steps ?? null).toBeNull();
});

test('#/move/log/<date> opens the steps dialog for that day, and Close leaves it unchanged', async ({ page }) => {
  await openRoute(page, `move/log/${YESTERDAY}`);
  const dialog = page.locator('#stamp-modal');
  await expect(dialog.locator('h2')).toHaveText('Steps for Yesterday');
  await expect(page.locator('main h1')).toHaveText('Yesterday');
  const before = await page.locator('#steps-quick-input').inputValue();
  await page.locator('#steps-modal-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.act-hero-count')).toHaveText(Number(before).toLocaleString('en-US'));
});

test('the calendar moves between months and opens a day on the overview', async ({ page }) => {
  await openRoute(page, 'move/trends');
  const cal = page.locator('[data-collapsible="move.trends.calendar"]');
  await expect(cal.locator('h3')).toContainText('June 2026');
  await expect(page.locator('#act-cal-next')).toBeDisabled();
  await expect(cal.locator('.act-cal-cell.is-today')).toHaveAttribute('data-cal-day', TODAY);

  await page.locator('#act-cal-prev').click();
  await expect(cal.locator('h3')).toContainText('May 2026');
  await expect(cal.locator('[data-cal-day="2026-05-01"]')).toBeVisible();
  await page.locator('#act-cal-today').click();
  await expect(cal.locator('h3')).toContainText('June 2026');

  await cal.locator('[data-cal-day="2026-06-15"]').click();
  await expect(page).toHaveURL(/#\/move\/overview\/2026-06-15$/);
  await expect(page.locator('main h1')).toHaveText('Mon, Jun 15');
});

test('trends change range and the best day record opens that day', async ({ page }) => {
  await openRoute(page, 'move/trends');
  const ranges = page.locator('main .page-head .ranges');
  await expect(ranges.locator('button.active')).toHaveText('12 weeks');
  await expect(page.locator('#c-act-weekly svg').first()).toBeVisible();
  await expect(page.locator('#c-act-daily svg').first()).toBeVisible();

  await ranges.locator('button[data-r="1w"]').click();
  await expect(ranges.locator('button.active')).toHaveText('1 week');
  await expect(page.locator('main')).toContainText('Mon, Jun 29 → Tue, Jun 30');
  const records = page.locator('[data-collapsible="move.trends.records"]');
  await expect(records).toContainText('1 week');

  await ranges.locator('button[data-r="all"]').click();
  await expect(records).toContainText('All-time steps');
  const best = records.locator('a.act-record-row').first();
  const href = await best.getAttribute('href');
  expect(href).toMatch(/^#\/move\/overview\/\d{4}-\d{2}-\d{2}$/);
  await best.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test('Move objectives saves to the server, updates the hub summary, and resets to the defaults', async ({
  page,
  server,
}) => {
  const objectives = async () =>
    (await (await fetch(`${server.baseURL}/api/v1/settings`)).json()).settings.objectives?.steps ?? null;
  await openRoute(page, 'settings/move');
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/objectives"]')).toContainText(
    '7k/day · 49k/wk',
  );
  await page.locator('a.settings-choice-card[href="#/settings/move/objectives"]').click();
  await expect(page).toHaveURL(/#\/settings\/move\/objectives$/);
  const form = page.locator('form#act-goals');

  // The switch's input is visually hidden: click its label, as a person would.
  await page.locator('label.rem-toggle', { has: page.locator('#act-show-dist') }).click();
  await expect(page.locator('#act-show-dist')).not.toBeChecked();
  await expect(page.locator('#act-dist-options')).toBeHidden();
  await form.locator('[name="dailyGoal"]').fill('8000');
  await page.locator('#act-sync-7x').click();
  await expect(page.locator('#act-weekly-steps')).toHaveValue('56000');
  await form.locator('label.seg-opt', { hasText: /^4$/ }).click();
  await expect(form.locator('[name="activeDaysPerWeek"][value="4"]')).toBeChecked();
  await form.locator('button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Objectives saved');
  await expect
    .poll(objectives)
    .toMatchObject({ goal: 8000, weeklySteps: 56000, activeDaysPerWeek: 4, showDistance: false });
  await expect(page.locator('#act-dist-options')).toBeHidden();

  await page.locator('main a.btn[href="#/settings/move"]').click();
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/objectives"]')).toContainText(
    '8k/day · 56k/wk',
  );
  await page.locator('a.settings-choice-card[href="#/settings/move/objectives"]').click();

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#reset').click();
  await expect(page.locator('#toasts')).toContainText('Objectives reset');
  await expect(form.locator('[name="dailyGoal"]')).toHaveValue('7000');
  await expect(page.locator('#act-dist-options')).toBeVisible();
  // A reset removes the stored Move objectives, so the defaults apply again.
  await expect.poll(objectives).toBeNull();
});

test('the home page shows Move missing day, zero steps, active day, weekly progress, and heatmap', async ({
  page,
  server,
}) => {
  const monday = demo.entries[YESTERDAY].steps;
  await openRoute(page, 'home');
  const card = page.locator('.cat-card[data-category="move"]');
  const todayMetric = card.locator('.cat-metric', { hasText: 'Today' });
  const weekMetric = card.locator('.cat-metric', { hasText: 'This week' });

  // Missing day shows '—' while weekly progress still counts Monday's steps.
  await expect(todayMetric.locator('b')).toHaveText('—');
  await expect(weekMetric).toContainText('/ 49k');

  // Logging explicit 0 steps distinguishes '0' from missing '—' on the Home card.
  await openRoute(page, `move/log/${TODAY}`);
  await page.locator('#steps-quick-input').fill('0');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Saved 0 steps');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 0 });

  await page.goto('/#/home');
  await expect(todayMetric.locator('b')).toHaveText('0');

  // Logging an active day updates Today, weekly progress, and the Summary heatmap cell.
  await page.goto(`/#/move/log/${TODAY}`);
  await page.locator('#steps-quick-input').fill('9500');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Saved 9,500 steps');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 9500 });

  await page.goto('/#/home');
  await expect(todayMetric.locator('b')).toHaveText('9,500');
  const expectedWeekK = `${((monday + 9500) / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  await expect(weekMetric).toContainText(`${expectedWeekK} / 49k`);

  await page.locator('[data-home-view="summary"]').click();
  const todayCell = page.locator(`#home-summary-move rect[data-day="${TODAY}"]`);
  await expect(todayCell).toHaveClass(/act-hm-3/);
  const pastCell = page.locator('#home-summary-move rect[data-day="2026-06-15"]');
  await expect(pastCell).toHaveClass(/act-hm-/);
  await pastCell.click();
  await expect(page).toHaveURL(/#\/move\/overview\/2026-06-15$/);
});

test('zero steps stays logged and distinct from clearing a day', async ({ page, server }) => {
  await openRoute(page, 'move/overview');
  await page.locator('#act-today-btn').click();
  const dialog = page.locator('#stamp-modal');
  await expect(dialog.locator('h2')).toHaveText('Log steps for Today');
  await expect(page.locator('#steps-modal-clear')).toHaveCount(0);

  await page.locator('#steps-quick-input').fill('0');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Saved 0 steps');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.act-hero-count')).toHaveText('0');
  await expect(page.locator('.act-hero-pills')).toContainText('Sedentary');
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 0 });

  // Reopening a logged 0-step day shows "Steps for Today", input '0', and Clear day.
  await page.locator('#act-today-btn').click();
  await expect(dialog.locator('h2')).toHaveText('Steps for Today');
  await expect(page.locator('#steps-quick-input')).toHaveValue('0');
  await expect(page.locator('#steps-modal-clear')).toBeVisible();

  await page.locator('#steps-modal-clear').click();
  await expect(page.locator('#toasts')).toContainText('Cleared steps for Today');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.act-hero-count')).toHaveText('—');
  await expect.poll(() => server.entry(TODAY)).toBeNull();

  await page.locator('#act-today-btn').click();
  await expect(dialog.locator('h2')).toHaveText('Log steps for Today');
  await expect(page.locator('#steps-modal-clear')).toHaveCount(0);
});

test('clearing Move preserves Sleep fields and deleting Sleep preserves Move steps on shared dates', async ({
  page,
  server,
}) => {
  const beforeYesterday = await server.entry(YESTERDAY);
  expect(beforeYesterday.steps).toBeGreaterThan(0);
  expect(beforeYesterday.wake).toBeTruthy();

  await openRoute(page, `move/log/${YESTERDAY}`);
  await page.locator('#steps-modal-clear').click();
  await expect(page.locator('#toasts')).toContainText('Cleared steps for Yesterday');
  await expect.poll(async () => (await server.entry(YESTERDAY))?.steps ?? null).toBeNull();
  const afterMoveClear = await server.entry(YESTERDAY);
  expect(afterMoveClear.wake).toBe(beforeYesterday.wake);
  expect(afterMoveClear.bedtime).toBe(beforeYesterday.bedtime);

  // Deleting Sleep on a shared date preserves that date's Move steps.
  const sharedDate = '2026-06-24';
  const beforeShared = await server.entry(sharedDate);
  expect(beforeShared.steps).toBeGreaterThan(0);
  expect(beforeShared.wake).toBeTruthy();

  await openRoute(page, `sleep/log/${sharedDate}`);
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#del').click();
  await expect(page.locator('#toasts')).toContainText('Day deleted');
  await expect.poll(async () => (await server.entry(sharedDate))?.wake ?? null).toBeNull();
  const afterSleepDelete = await server.entry(sharedDate);
  expect(afterSleepDelete.steps).toBe(beforeShared.steps);
});

test.describe('offline', () => {
  test.use({ allowedErrors: [/ERR_INTERNET_DISCONNECTED|Failed to load resource/] });

  test('a manual Move edit made offline shows as pending and syncs on reconnect', async ({ page, context, server }) => {
    await openRoute(page, 'move/overview');
    await context.setOffline(true);
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Offline');

    await page.locator('#act-today-btn').click();
    await page.locator('#steps-quick-input').fill('6500');
    await page.locator('#steps-quick-form button[type=submit]').click();
    await expect(page.locator('#toasts')).toContainText('Saved 6,500 steps');
    await expect(page.locator('.act-hero-count')).toHaveText('6,500');
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Offline (1)');
    await expect(page.locator('#sync-pill')).toHaveClass(/sync-offline/);
    expect(await server.entry(TODAY)).toBeNull();

    await context.setOffline(false);
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
    await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 6500 });
  });
});
