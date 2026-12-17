// The app-level pages: home, profile, settings (hub, backend connection, Android settings and permissions) and the
// Data page's CSV export and sync. The Data page's JSON export and import are in app.spec.mjs, Move on the home page
// in move.spec.mjs.
import fs from 'node:fs';
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';
import { generateDemoDocument } from '../../scripts/seed-demo.mjs';

const demo = generateDemoDocument();

test('the home page greets by name, shows the Sleep card, and remembers the chosen view', async ({ page }) => {
  await openRoute(page, 'home');
  await expect(page).toHaveTitle('Lifestyle Assistant');
  // The browser clock is frozen at 20:00 UTC.
  await expect(page.locator('main h1')).toHaveText('Good evening, Alex — time to unwind from the day');
  await expect(page.locator('main .home-hero p')).toHaveText('Tuesday, June 30, 2026');

  const sleep = page.locator('.cat-card[data-category="sleep"]');
  await expect(sleep).toHaveAttribute('href', '#/sleep/dashboard');
  const metric = (/** @type {number} */ i) => sleep.locator('.cat-metric').nth(i);
  await expect(metric(0).locator('> span')).toHaveText('Score');
  await expect(metric(1).locator('> span')).toHaveText('14-day avg');
  await expect(metric(1).locator('b')).toHaveText(/^\d+$/);
  // The 14-day trend arrow carries its explanation as a tooltip.
  await expect(metric(1).locator('.cat-trend')).toHaveAttribute('title', /\S/);
  await expect(page.locator('[data-home-view="categories"]')).toHaveAttribute('aria-selected', 'true');

  await page.locator('[data-home-view="summary"]').click();
  await expect(page.locator('main h2')).toHaveText('Summary');
  await expect(page.locator('[data-home-view="summary"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.summary-sleep .summary-sub')).toHaveText('Sleep score – last 12 months');
  await expect(page.locator('#home-summary-sleep svg')).toBeVisible();

  await page.reload();
  await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
  await expect(page.locator('main h2')).toHaveText('Summary');
  await page.locator('.summary-sleep .summary-head').click();
  await expect(page).toHaveURL(/#\/sleep\/dashboard$/);
});

test('the profile saves the name, with the button or Ctrl+S, and the home page greets with it', async ({
  page,
  server,
}) => {
  const profileName = async () =>
    (await (await fetch(`${server.baseURL}/api/v1/settings`)).json()).settings.profile?.name;
  await openRoute(page, 'profile');
  await expect(page).toHaveTitle('Profile · Lifestyle Assistant');
  const name = page.locator('#profile-form [name="name"]');
  await expect(name).toHaveValue('Alex');

  await name.fill('  Sam  ');
  await page.locator('#profile-form button[type="submit"]').click();
  await expect(page.locator('#toasts')).toContainText('Profile saved');
  await expect.poll(profileName).toBe('Sam');

  await name.fill('Robin');
  await page.keyboard.press('Control+s');
  await expect.poll(profileName).toBe('Robin');

  await page.goto('/#/home');
  await expect(page.locator('main h1')).toHaveText('Good evening, Robin — time to unwind from the day');
});

test('the settings hub links to every settings page with its status', async ({ page }) => {
  await openRoute(page, 'settings');
  await expect(page).toHaveTitle('Settings · Lifestyle Assistant');
  await expect(page.locator('#cat-nav')).toBeHidden();
  await expect(page.locator('#cat-crumb')).toContainText('Settings');

  const card = (/** @type {string} */ href) => page.locator(`a.settings-card[href="${href}"]`);
  await expect(card('#/settings/sleep')).toContainText('Sleep settings');
  await expect(card('#/settings/move').locator('.rem-badge')).toHaveText('7k/day · 49k/wk');
  // In a browser, Android permissions are only managed in the app.
  await expect(card('#/settings/android').locator('#settings-android-badge')).toHaveText('Android app');
  const backend = card('#/settings/backend');
  await expect(backend.locator('.rem-badge')).toHaveText('Synced');
  await expect(backend).toContainText('Same-origin server');

  await card('#/settings/android').click();
  await expect(page).toHaveTitle('Android settings · Lifestyle Assistant');
  await expect(page.locator('main h1')).toHaveText('Android settings');
  const perms = page.locator('a.settings-card[href="#/settings/android/permissions"]');
  await expect(perms.locator('#android-perms-hub-badge')).toHaveText('Android app');
  await expect(perms).toContainText('Currently used by: Sleep, Move, Body.');

  await perms.click();
  await expect(page).toHaveTitle('Permissions · Android settings · Lifestyle Assistant');
  await expect(page.locator('#android-perms-page-badge')).toHaveText('Android app only');
  await expect(page.locator('main')).toContainText('Android permissions are managed directly inside');
  const groups = page.locator('.perm-group-card');
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0).locator('h3')).toHaveText('Sleep');
  await expect(groups.nth(0).locator('.card-head-title .rem-badge')).toHaveText('4 permissions');
  await expect(groups.nth(0).locator('a.btn')).toHaveAttribute('href', '#/settings/sleep/reminders');
  await expect(groups.nth(1).locator('h3')).toHaveText('Move');
  await expect(groups.nth(1).locator('.card-head-title .rem-badge')).toHaveText('3 permissions');
  await expect(groups.nth(1).locator('a.btn')).toHaveAttribute('href', '#/settings/move/counting');
  await expect(groups.nth(2).locator('h3')).toHaveText('Body');
  await expect(groups.nth(2).locator('a.btn')).toHaveAttribute('href', '#/settings/body');
  await expect(page.locator('.perm-footnote')).toBeVisible();

  await page.locator('main a.btn[href="#/settings/android"]').click();
  await page.locator('main a.btn[href="#/settings"]').click();
  await expect(page).toHaveTitle('Settings · Lifestyle Assistant');
});

test('the settings routes pick the Sleep and Move pages, including the old #/settings/activity', async ({ page }) => {
  await openRoute(page, 'settings/sleep');
  await expect(page.locator('main h1')).toContainText('Sleep settings');
  await page.goto('/#/settings/sleep/objectives');
  await expect(page.locator('form#goals')).toBeVisible();
  await page.goto('/#/settings/activity');
  await expect(page.locator('main h1')).toContainText('Move settings');
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/objectives"]')).toBeVisible();
  await expect(page.locator('a.settings-choice-card[href="#/settings/move/counting"]')).toBeVisible();
  await page.goto('/#/settings/move/objectives');
  await expect(page.locator('form#act-goals')).toBeVisible();
  await page.goto('/#/settings/move/counting');
  await expect(page.locator('#move-counting-settings')).toBeVisible();
  await page.goto('/#/settings/unknown');
  await expect(page.locator('main h1')).toHaveText('Settings');
});

test('the backend page tests the connection, syncs, and saves an empty server URL', async ({ page }) => {
  await openRoute(page, 'settings/backend');
  await expect(page.locator('main h1')).toHaveText('Backend connection');
  await expect(page.locator('main .page-head .rem-badge')).toHaveText('Synced');
  await expect(page.locator('#conn-msg')).toContainText(/Device ID: \S+/);
  await expect(page.locator('#conn-form [name="serverUrl"]')).toHaveValue('');
  await expect(page.locator('#conn-form [name="serverUrl"]')).toHaveAttribute('placeholder', 'Same origin (blank)');

  await page.locator('#conn-test').click();
  await expect(page.locator('#conn-msg')).toHaveText(/^Connected to server v\d+\.\d+\.\d+ \(rev \d+\)\.$/);
  await expect(page.locator('#toasts')).toContainText('Connection successful!');

  await page.locator('#conn-sync').click();
  await expect(page.locator('#toasts')).toContainText('Synced!');
  await expect(page.locator('main .card-head .small')).toContainText('Pending: 0');

  await page.locator('#conn-form button[type="submit"]').click();
  await expect(page.locator('#toasts')).toContainText('Connected & synced!');
  await expect(page.locator('main .page-head .rem-badge')).toHaveText('Synced');
});

test('the Data page exports a CSV of every logged day and syncs on demand', async ({ page }, testInfo) => {
  await openRoute(page, 'data');
  await expect(page.locator('main h1')).toHaveText('Your data');
  await expect(page.locator('.data-sync-strip .rem-badge')).toHaveText('Synced');

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exp-csv').click()]);
  expect(download.suggestedFilename()).toBe(`lifestyle-${TODAY}.csv`);
  const file = testInfo.outputPath('export.csv');
  await download.saveAs(file);
  const csv = fs.readFileSync(file, 'utf8');
  expect(csv.startsWith('﻿date,score,sleepHours,')).toBe(true);
  const rows = csv.slice(1).split('\n');
  expect(rows.length).toBe(Object.keys(demo.entries).length + 1);
  const header = rows[0].split(',');
  const yesterday = rows.find((r) => r.startsWith(`${YESTERDAY},`))?.split(',') ?? [];
  expect(yesterday.length).toBe(header.length);
  expect(yesterday[header.indexOf('steps')]).toBe(String(demo.entries[YESTERDAY].steps));
  expect(yesterday[1]).toMatch(/^\d+$/);

  await page.locator('#data-sync-now').click();
  await expect(page.locator('#toasts')).toContainText('Synced!');
  await page.locator('.data-sync-strip a[href="#/settings/backend"]').click();
  await expect(page.locator('main h1')).toHaveText('Backend connection');
});

test.describe('offline', () => {
  test.use({ allowedErrors: [/ERR_INTERNET_DISCONNECTED|Failed to load resource/] });

  test('"Sync now" warns when offline, on the Data page and the backend page', async ({ page, context }) => {
    await openRoute(page, 'data');
    await context.setOffline(true);
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Offline');

    await page.locator('#data-sync-now').click();
    await expect(page.locator('#toasts .toast-warn')).toHaveText('Offline — will sync when connected');
    await expect(page.locator('.data-sync-strip .rem-badge')).toHaveText('Offline');

    await page.locator('.data-sync-strip a[href="#/settings/backend"]').click();
    await page.locator('#conn-sync').click();
    await expect(page.locator('#toasts .toast-warn').last()).toHaveText('Offline — will sync when connected');
    await expect(page.locator('main .page-head .rem-badge')).toHaveText('Offline');
  });
});

test('the backend page does not claim an update from another device after its first sync', async ({ page }) => {
  // A fresh browser has no local data, so its first sync pulls everything as a remote change. The backend page shows
  // none of that data, and re-rendering it would wipe a half-typed server URL or token. Toasts fade, so record them.
  // These callbacks run in the browser.
  /* global window, document, MutationObserver, HTMLElement */
  await page.addInitScript(() => {
    const seen = /** @type {string[]} */ ([]);
    Object.assign(window, { seenToasts: seen });
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) seen.push(n.innerText);
    }).observe(document, { subtree: true, childList: true });
  });
  await openRoute(page, 'settings/backend');
  await page.locator('#conn-form [name="serverUrl"]').fill('https://typing.example');
  await expect(page.locator('main .card-head .small')).toContainText('Rev ');
  await page.waitForTimeout(500);
  const toasts = await page.evaluate(() => /** @type {any} */ (window).seenToasts);
  expect(toasts).not.toContainEqual(expect.stringContaining('Updated from another device'));
  await expect(page.locator('#conn-form [name="serverUrl"]')).toHaveValue('https://typing.example');
});
