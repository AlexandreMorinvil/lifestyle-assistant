// The Sleep pages beyond logging: statistics and its expanded charts, a past day on the dashboard, history search
// and the objectives form. Plus the expanded chart dialog on Move, which shares its code with Statistics.
import { test, expect, openRoute, YESTERDAY } from './fixtures.mjs';

test('Statistics switches ranges, expands a chart and keeps it open across a range change', async ({ page }) => {
  await openRoute(page, 'stats');
  const head = page.locator('.page-head');
  await expect(head.locator('h1')).toHaveText('Statistics');
  await expect(head.locator('.ranges button.active')).toHaveText('30 days');

  await head.locator('.ranges button[data-r="7"]').click();
  await expect(head.locator('.ranges button.active')).toHaveText('7 days');
  await expect(page.locator('main p.muted').first()).toContainText('of 7 days logged');

  await page.locator('[data-expand="score"]').click();
  const modal = page.locator('#chart-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('h2')).toContainText('Daily sleep score');
  await expect(modal.locator('.ranges button.active')).toHaveText('7 days');
  await expect(page.locator('body')).toHaveClass(/modal-open/);

  // A range picked in the dialog re-renders the page behind it and opens the same chart again.
  await modal.locator('.ranges button[data-r="90"]').click();
  await expect(modal.locator('.ranges button.active')).toHaveText('90 days');
  await expect(head.locator('.ranges button.active')).toHaveText('90 days');
  await expect(modal.locator('#chart-modal-canvas svg').first()).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/modal-open/);
});

test('the weekly summary switches between table and graph, and between metrics', async ({ page }) => {
  await openRoute(page, 'stats');
  const card = page.locator('#weekly-summary-card');
  await expect(card.locator('table.table')).toBeVisible();

  await card.locator('[data-weekly-mode="graph"]').click();
  await expect(card.locator('[data-weekly-mode="graph"]')).toHaveClass(/active/);
  await expect(card.locator('#c-weekly svg').first()).toBeVisible();

  await card.locator('[data-weekly-metric="wake"]').click();
  await expect(card.locator('[data-weekly-metric="wake"]')).toHaveClass(/active/);

  await card.locator('[data-expand="weekly"]').click();
  await expect(page.locator('#chart-modal h2')).toContainText('Weekly summary · Wake');
  await page.locator('#chart-modal [data-modal-metric="sleepHours"]').click();
  await expect(page.locator('#chart-modal h2')).toContainText('Weekly summary · Sleep');
  await expect(card.locator('[data-weekly-metric="sleepHours"]')).toHaveClass(/active/);
  await page.locator('#chart-modal-close').click();
  await expect(page.locator('#chart-modal')).toHaveCount(0);
});

test('the dashboard shows a past day and moves between days', async ({ page }) => {
  await openRoute(page, `dashboard/${YESTERDAY}`);
  await expect(page.locator('main h1')).toHaveText('Yesterday');
  await expect(page.locator('.hero-past-badge')).toBeVisible();
  await expect(page.locator('#dash-date-pick')).toHaveValue(YESTERDAY);
  await expect(page.locator('#quick-stamp')).toHaveCount(0);

  await page.locator('#dash-date-pick').fill('2026-06-20');
  await expect(page).toHaveURL(/#\/sleep\/dashboard\/2026-06-20$/);
  await expect(page.locator('.week-card h3')).toContainText('Week of');

  // A day marker on a weekly objective bar shows that day's details and opens it.
  const marker = page.locator('.week-card .bar-marker[data-day]').first();
  const day = await marker.getAttribute('data-day');
  await marker.hover();
  await expect(page.locator('.chart-tooltip')).toBeVisible();
  await expect(page.locator('.chart-tooltip')).toContainText('/100');
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`#/sleep/dashboard/${day}$`));

  await page.locator('.hero-actions a[href="#/sleep/dashboard"]').click();
  await expect(page.locator('#quick-stamp')).toBeVisible();
  await expect(page.locator('.hero-past-badge')).toHaveCount(0);
  // Today greets by name; the browser clock is frozen at 20:00 UTC.
  await expect(page.locator('main h1')).toHaveText('Good evening, Alex');
});

test('an impossible date in the address shows today instead', async ({ page }) => {
  await openRoute(page, 'dashboard/2026-02-30');
  await expect(page.locator('main h1')).toHaveText('Good evening, Alex');
  await expect(page.locator('.hero-past-badge')).toHaveCount(0);

  await openRoute(page, 'log/2026-02-30');
  await expect(page.locator('main h1')).toHaveText('Today');

  await openRoute(page, 'assist/2026-02-30');
  await expect(page.locator('main')).not.toContainText('Mar 2');

  await openRoute(page, 'move/overview/2026-02-30');
  await expect(page.locator('main h1')).toHaveText('Good evening, Alex');
});

test('History filters by notes and opens a night on the dashboard', async ({ page }) => {
  await openRoute(page, 'history');
  const rows = page.locator('#hist tbody tr[data-k]');
  expect(await rows.count()).toBeGreaterThan(10);

  await page.locator('#q').fill('no such note anywhere');
  await expect(page.locator('#hist tbody')).toHaveText('Nothing found.');

  await page.locator('#q').fill(YESTERDAY);
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(page).toHaveURL(new RegExp(`#/sleep/dashboard/${YESTERDAY}$`));
});

test('Objectives saves a changed threshold to the server and the dashboard uses it', async ({ page, server }) => {
  await openRoute(page, 'settings/sleep/objectives');
  const form = page.locator('form#goals');
  await form.locator('[name="sleepNeed"]').fill('7.5');
  await form.locator('[name="sleepHours.goal"]').fill('7.25');
  await expect(form.locator('[name="naps.inScore"]')).toBeChecked();
  await expect(form.locator('[name="naps.withoutNight"]')).not.toBeChecked();
  await form.locator('label.rem-toggle', { hasText: 'Count naps in the sleep score' }).click();
  await form.locator('label.rem-toggle', { hasText: 'Count a nap on a day without a logged night' }).click();
  await form.locator('button.primary').click();
  await expect(page.locator('#toasts')).toContainText('Objectives saved');

  await expect
    .poll(async () => (await (await fetch(`${server.baseURL}/api/v1/settings`)).json()).settings.objectives)
    .toMatchObject({ sleepNeed: 7.5, sleepHours: { goal: 7.25 }, naps: { inScore: false, withoutNight: true } });

  await page.goto('/#/settings/sleep');
  await expect(page.locator('.settings-choice-card').first()).toContainText('7h15 · Bed');
  await page.goto('/#/dashboard');
  await expect(page.locator('.kpi-tile', { hasText: 'Sleep debt' })).toContainText('need 7.5h/night');
});

test('Move trends expands a chart and changes its range from the dialog', async ({ page }) => {
  await openRoute(page, 'move/trends');
  await page.locator('[data-expand]').first().click();
  const modal = page.locator('#chart-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.ranges button.active')).toHaveText('12 weeks');

  await modal.locator('.ranges button[data-r="4w"]').click();
  await expect(modal.locator('.ranges button.active')).toHaveText('4 weeks');
  await expect(page.locator('main .ranges button.active').first()).toHaveText('4 weeks');

  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
});
