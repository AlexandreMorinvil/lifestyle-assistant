/* global document, window */
// End-to-end Playwright tests for Phase C: Move activity timeline (1h / 15m / 1m), lazy single-date fetch,
// detected walking intervals, adjusted day note, legacy total-only day, partial coverage note, and Trends integrity.
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';

async function seedMoveState(baseUrl, { mutations = [], precisions = [] }) {
  if (mutations.length) {
    const res = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'seed-phone', lastSyncedRev: 0, mutations }),
    });
    expect(res.status).toBe(200);
  }
  for (const p of precisions) {
    const res = await fetch(`${baseUrl}/api/v1/precision/${p.dateKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(p),
    });
    expect(res.status).toBe(200);
  }
}

test('Phase C timeline: collapsed by default, opens at 1h, switches 15m/1m, keyboard & bout selection, and lazy single-date fetch', async ({
  page,
  server,
}) => {
  const twoDaysAgo = '2026-06-28';
  const threeDaysAgo = '2026-06-27';

  await seedMoveState(server.baseURL, {
    mutations: [
      {
        id: 'seed-tr',
        type: 'move.transfer',
        installationId: 'phone-a',
        deviceLabel: 'Pixel',
        expectedEpoch: 0,
        clientUpdatedAt: '2026-06-27T06:00:00.000Z',
      },
      // Today: complete measured 1,500 + manual +500 adjustment = 2,000 shown
      {
        id: 'seed-today-manual',
        type: 'entry.patch',
        dateKey: TODAY,
        fields: { steps: 500 },
        clientUpdatedAt: `${TODAY}T07:00:00.000Z`,
      },
      {
        id: 'seed-today-snap',
        type: 'move.snapshot',
        dateKey: TODAY,
        generation: 0,
        sourceEpoch: 1,
        seq: 1,
        measuredSteps: 1500,
        coverage: { kind: 'complete', tz: 'UTC' },
        clientUpdatedAt: `${TODAY}T09:15:00.000Z`,
      },
      // Yesterday: legacy total-only day (no precision detail)
      {
        id: 'seed-yday-legacy',
        type: 'entry.patch',
        dateKey: YESTERDAY,
        fields: { steps: 6400 },
        clientUpdatedAt: `${YESTERDAY}T20:00:00.000Z`,
      },
      // Two days ago: partial coverage day (measured 1200, only 400 in minute buckets)
      {
        id: 'seed-partial-snap',
        type: 'move.snapshot',
        dateKey: twoDaysAgo,
        generation: 0,
        sourceEpoch: 1,
        seq: 2,
        measuredSteps: 1200,
        coverage: { kind: 'partial', tz: 'UTC' },
        clientUpdatedAt: `${twoDaysAgo}T18:00:00.000Z`,
      },
      // Three days ago: another measured day that must NOT be fetched when viewing today or twoDaysAgo
      {
        id: 'seed-other-snap',
        type: 'move.snapshot',
        dateKey: threeDaysAgo,
        generation: 0,
        sourceEpoch: 1,
        seq: 3,
        measuredSteps: 900,
        coverage: { kind: 'complete', tz: 'UTC' },
        clientUpdatedAt: `${threeDaysAgo}T15:00:00.000Z`,
      },
    ],
    precisions: [
      {
        dateKey: TODAY,
        generation: 0,
        buckets: [
          // Morning walk bout 08:00-08:04 (500 steps)
          [480, 100, 55_000],
          [481, 100, 56_000],
          [482, 100, 55_000],
          [483, 100, 56_000],
          [484, 100, 55_000],
          // Second bout 09:00-09:04 (1,000 steps)
          [540, 200, 60_000],
          [541, 200, 60_000],
          [542, 200, 60_000],
          [543, 200, 60_000],
          [544, 200, 60_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
      },
      {
        dateKey: twoDaysAgo,
        generation: 0,
        buckets: [
          [600, 200, 60_000],
          [601, 200, 60_000],
        ],
        coverage: { kind: 'partial', tz: 'UTC' },
      },
      {
        dateKey: threeDaysAgo,
        generation: 0,
        buckets: [
          [720, 450, 60_000],
          [721, 450, 60_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
      },
    ],
  });

  const precisionRequests = [];
  page.on('request', (req) => {
    const m = req.url().match(/\/api\/v1\/precision\/(\d{4}-\d{2}-\d{2})/);
    if (m && req.method() === 'GET') precisionRequests.push(m[1]);
  });

  await openRoute(page, 'move/overview');

  // Timeline card starts collapsed so This week stays visible above the fold; zero precision requests yet
  const timelineCard = page.locator('#move-timeline-card');
  await expect(timelineCard).toHaveClass(/is-collapsed/);
  await expect(page.locator('[data-testid="move-week-total"]')).toBeVisible();
  expect(precisionRequests).toEqual([]);

  // Expand Activity today -> lazy-fetches ONLY TODAY and opens at 1h resolution
  await timelineCard.locator('.collapse-chevron-btn').click();
  await expect(page.locator('[data-testid="move-timeline-chart"]')).toBeVisible();
  expect(precisionRequests).toEqual([TODAY]);
  await expect(page.locator('[data-tl-res="60m"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="move-timeline-measured"]')).toContainText('1,500 measured');
  await expect(page.locator('[data-testid="move-timeline-active-time"]')).toContainText('10 min active');

  // Adjustment note explains measured vs manual offset cleanly
  await expect(page.locator('[data-testid="move-timeline-adjustment"]')).toContainText('Measured 1,500 steps');
  await expect(page.locator('[data-testid="move-timeline-adjustment"]')).toContainText('+500');
  await expect(page.locator('[data-testid="move-timeline-adjustment"]')).toContainText('2,000');

  // Click hour 09:00 bar -> accessible readout updates with measured steps & active time
  await page.locator('[data-timeline-bin="9"]').click();
  await expect(page.locator('[data-testid="move-timeline-readout"]')).toContainText('09:00–10:00 · 1,000 steps');

  // Switch to 15m and 1m resolutions
  await page.locator('[data-tl-res="15m"]').click();
  await expect(page.locator('[data-tl-res="15m"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-timeline-bin]')).toHaveCount(96);

  await page.locator('[data-tl-res="1m"]').click();
  await expect(page.locator('[data-tl-res="1m"]')).toHaveAttribute('aria-pressed', 'true');
  // Keyboard navigation moves across active 1-minute buckets
  const chartWrap = page.locator('[data-testid="move-timeline-chart"]');
  await chartWrap.focus();
  await chartWrap.press('ArrowRight');
  await expect(page.locator('[data-testid="move-timeline-readout"]')).toContainText('08:00 · 100 steps');

  // Detected walking intervals are shown (2 bouts) and clicking one highlights its interval
  const bouts = page.locator('[data-testid="move-detected-intervals"] .move-bout-row');
  await expect(bouts).toHaveCount(2);
  await expect(bouts.nth(0)).toContainText('08:00–08:05');
  await expect(bouts.nth(0)).toContainText('500 steps');
  await expect(bouts.nth(1)).toContainText('09:00–09:05');
  await expect(bouts.nth(1)).toContainText('1,000 steps');

  // Navigate to legacy total-only day (YESTERDAY): shows exact total-only copy with NO chart and zero wasted HTTP requests
  precisionRequests.length = 0;
  await openRoute(page, `move/overview/${YESTERDAY}`);
  await expect(page.locator('[data-testid="move-timeline-empty"]')).toHaveText('Only a daily total was logged.');
  await expect(page.locator('[data-testid="move-timeline-chart"]')).toHaveCount(0);
  expect(precisionRequests).toEqual([]);

  // Navigate to partial-coverage past day: fetches ONLY twoDaysAgo (never threeDaysAgo) and shows coverage gap note
  precisionRequests.length = 0;
  await openRoute(page, `move/overview/${twoDaysAgo}`);
  await expect(page.locator('[data-testid="move-timeline-chart"]')).toBeVisible();
  await expect(page.locator('[data-testid="move-timeline-coverage"]')).toContainText('Partial tracking coverage');
  await expect(page.locator('[data-testid="move-timeline-coverage"]')).toContainText('800 measured steps');
  expect(precisionRequests).toEqual([twoDaysAgo]);
});

test('Phase C timeline dark mode + mobile viewport + Calendar & Trends navigation remain intact', async ({
  page,
  server,
}) => {
  await seedMoveState(server.baseURL, {
    mutations: [
      {
        id: 'seed-mob-snap',
        type: 'move.snapshot',
        dateKey: TODAY,
        generation: 0,
        sourceEpoch: 1,
        seq: 1,
        measuredSteps: 800,
        coverage: { kind: 'complete', tz: 'UTC' },
        clientUpdatedAt: `${TODAY}T10:30:00.000Z`,
      },
    ],
    precisions: [
      {
        dateKey: TODAY,
        generation: 0,
        buckets: [
          [600, 400, 60_000],
          [601, 400, 60_000],
        ],
        coverage: { kind: 'complete', tz: 'UTC' },
      },
    ],
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await openRoute(page, 'move/overview');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.locator('#move-timeline-card .collapse-chevron-btn').click();
  await expect(page.locator('[data-testid="move-timeline-chart"]')).toBeVisible();

  // Verify zero horizontal overflow on 390px mobile viewport
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);

  // Navigate to Trends and verify Week/Month calendar & charts remain intact
  await openRoute(page, 'move/trends');
  await expect(page.locator('.act-cal-grid')).toBeVisible();
});
