// Shared UI pieces every page relies on: the sidebar, collapsible cards, the bedtime stamp dialog and Escape.
import { test, expect, openRoute, TODAY } from './fixtures.mjs';

test('the sidebar opens, marks the current category, and closes with Escape and on navigation', async ({ page }) => {
  await openRoute(page, 'dashboard');
  const sidebar = page.locator('#app-sidebar');
  const body = page.locator('body');

  await page.locator('#sidebar-open').click();
  await expect(sidebar).toHaveClass(/is-open/);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'false');
  await expect(body).toHaveClass(/modal-open/);
  await expect(sidebar.locator('[data-sidebar-route="sleep"]')).toHaveClass(/active/);

  await page.keyboard.press('Escape');
  await expect(sidebar).not.toHaveClass(/is-open/);
  await expect(body).not.toHaveClass(/modal-open/);

  await page.locator('#sidebar-open').click();
  await sidebar.locator('[data-sidebar-route="move"]').click();
  await expect(page).toHaveURL(/#\/move\/overview$/);
  await expect(sidebar).not.toHaveClass(/is-open/);
  await expect(sidebar.locator('[data-sidebar-route="move"]')).toHaveClass(/active/);
  await expect(page.locator('html')).toHaveAttribute('data-category', 'move');
  await expect(page).toHaveTitle('Move · Lifestyle Assistant');
});

test('a collapsed card stays collapsed after a reload', async ({ page }) => {
  await openRoute(page, 'dashboard');
  const card = page.locator('[data-collapsible="sleep.dash.metrics"]');
  const chevron = card.locator('.collapse-chevron-btn');

  await expect(chevron).toHaveAttribute('aria-expanded', 'true');
  await chevron.click();
  await expect(card).toHaveClass(/is-collapsed/);
  await expect(card.locator('.collapsible-body')).toBeHidden();
  await expect(chevron).toHaveAttribute('aria-label', 'Expand Key metrics');

  await page.reload();
  await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
  await expect(card).toHaveClass(/is-collapsed/);

  // A click anywhere on the head (not only the chevron) opens it again.
  await card.locator('.collapsible-head h3').click();
  await expect(card).not.toHaveClass(/is-collapsed/);
  await expect(card.locator('.collapsible-body')).toBeVisible();
});

test('the bedtime quick stamp asks about screen use, saves the night and confirms', async ({ page, server }) => {
  await openRoute(page, 'dashboard');
  const quick = page.locator('#quick-stamp');
  await expect(quick).toHaveClass(/quick-stamp-sleep/);

  // Escape cancels the dialog and gives the button back.
  await quick.click();
  await expect(page.locator('#stamp-modal')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/modal-open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#stamp-modal')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/modal-open/);
  await expect(quick).toBeEnabled();

  await quick.click();
  await page.locator('#stamp-ans-no').click();
  const confirm = page.locator('#stamp-confirm');
  await expect(confirm).toContainText('Bedtime registered');
  await expect(confirm).toContainText('20:00');
  await expect(confirm).toContainText('No screen in bed');
  await expect.poll(() => server.entry(TODAY)).toMatchObject({ bedtime: '20:00', screenInBedMin: 0 });

  // Logged, so the dashboard no longer offers the bedtime stamp.
  await expect(quick).toHaveCount(0);
});

test('a long press on the bedtime stamp defers it and records the screen time', async ({ page, server }) => {
  await openRoute(page, 'dashboard');
  const box = await page.locator('#quick-stamp').boundingBox();
  if (!box) throw new Error('no quick stamp button');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#stamp-modal-title')).toHaveText('In how many minutes are you going to sleep?');
  await page.mouse.up();

  await page.locator('.stamp-defer-btn[data-delay="10"]').click();
  await expect(page.locator('#stamp-modal-title')).toHaveText('Will you use a screen in bed?');
  await page.locator('#stamp-ans-yes').click();
  await page.locator('.stamp-dur-btn[data-min="30"]').click();

  const confirm = page.locator('#stamp-confirm');
  await expect(confirm).toContainText('20:10');
  await expect(confirm).toContainText('In 10 min · Screen: 30 min');
  await expect.poll(() => server.entry(TODAY)).toMatchObject({ bedtime: '20:10', screenInBedMin: 30 });
});

test('the bedtime stamp can leave the screen time for tomorrow', async ({ page, server }) => {
  await openRoute(page, 'dashboard');
  await page.locator('#quick-stamp').click();
  await page.locator('#stamp-ans-yes').click();
  await page.locator('#stamp-idk').click();

  const confirm = page.locator('#stamp-confirm');
  await expect(confirm).toContainText('20:00');
  await expect(confirm).toContainText('Screen time: ask tomorrow');
  await expect.poll(() => server.entry(TODAY)).toMatchObject({ bedtime: '20:00', screenInBedPending: true });
});
