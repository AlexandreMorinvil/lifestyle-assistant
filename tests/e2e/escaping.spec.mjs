// Text a person types is shown as text everywhere, never run as markup (Plan step 7f: html`` escapes every value).
// The name and notes below would add an element and run a script if any page inserted them unescaped.
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';

const HOSTILE = `<img src=x onerror="window.__xss=1"><b class="xss">bold</b> & "quoted" 'single'`;

/**
 * Fails when a hostile value became markup on the current page.
 * @param {import('@playwright/test').Page} page
 */
async function expectNoInjection(page) {
  await expect(page.locator('img[src="x"], .xss')).toHaveCount(0);
  /* global window */
  expect(await page.evaluate(() => /** @type {any} */ (window).__xss)).toBeUndefined();
}

test('names and notes with markup in them are shown as typed and never run', async ({ page, server }) => {
  await openRoute(page, 'profile');
  await page.locator('#profile-form [name="name"]').fill(HOSTILE);
  await page.locator('#profile-form button[type="submit"]').click();
  await expect(page.locator('#toasts')).toContainText('Profile saved');

  await openRoute(page, 'log');
  const form = page.locator('form#log');
  await form.locator('[name=prevScreenNote]').fill(HOSTILE);
  await form.locator('[name=sleepNote]').fill(HOSTILE);
  await page.keyboard.press('Control+s');
  await expect(page.locator('#toasts')).toContainText('Saved!');
  await expect.poll(() => server.entry(TODAY)).toMatchObject({ sleepNote: HOSTILE });
  await expect.poll(() => server.entry(YESTERDAY)).toMatchObject({ screenNote: HOSTILE });

  // Greetings.
  for (const route of ['home', 'dashboard', 'move/overview']) {
    await openRoute(page, route);
    await expect(page.locator('main h1').first()).toContainText(HOSTILE);
    await expectNoInjection(page);
  }

  // Notes: the dashboard's night at a glance, History, and the log's own fields (attribute values).
  await openRoute(page, 'dashboard');
  await expect(page.locator('.glance-notes')).toContainText(`${HOSTILE} · ${HOSTILE}`);
  await page.locator(`.bar-marker[data-day="${YESTERDAY}"]`).first().hover();
  await expect(page.locator('.chart-tooltip .tt-notes')).toContainText(HOSTILE);
  await expectNoInjection(page);

  await openRoute(page, 'history');
  await expect(page.locator(`#hist tr[data-k="${TODAY}"] .note`)).toHaveText(`${HOSTILE} · ${HOSTILE}`);
  await page.locator('#q').fill('quoted');
  await expect(page.locator(`#hist tr[data-k="${TODAY}"]`)).toBeVisible();
  await expectNoInjection(page);

  await openRoute(page, 'log');
  await expect(form.locator('[name=sleepNote]')).toHaveValue(HOSTILE);
  await expect(form.locator('[name=prevScreenNote]')).toHaveValue(HOSTILE);
  await expect(page.locator('#preview .glance-notes')).toContainText(HOSTILE);
  await expectNoInjection(page);

  await openRoute(page, 'profile');
  await expect(page.locator('#profile-form [name="name"]')).toHaveValue(HOSTILE);
  await expectNoInjection(page);
});
