// Body: measuring with a simulated scale (Android plugin and Web Bluetooth), readings by hand, trends, report, history,
// settings, goals, and import and export. The demo data holds 30 readings, the latest on 2026-06-26 (70.60 kg).
/* global window, location */
import fs from 'node:fs';
import { test, expect, openRoute, TODAY } from './fixtures.mjs';
import { resultPacket, weightPacket } from '../helpers/scale-packets.mjs';

const LATEST = '2026-06-26';
const dialog = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#body-dialog');

/** The Body readings the server holds for a day. */
async function serverReadings(server, dateKey) {
  const entry = (await server.entry(dateKey)) ?? {};
  return Object.entries(entry).flatMap(([field, value]) => (field.startsWith('bodyReading_') ? [value] : []));
}
async function saveSettings(server, body) {
  const res = await fetch(`${server.baseURL}/api/v1/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sections: { body }, clientUpdatedAt: '2026-06-30T19:00:00.000Z' }),
  });
  expect(res.ok).toBe(true);
}

/** Replaces every entry on the server. */
async function replaceEntries(server, entries) {
  const res = await fetch(`${server.baseURL}/api/v1/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'replace', document: { entries } }),
  });
  expect(res.ok).toBe(true);
}

/** Installs a fake Android plugin, driven from the test with `scale.state()`, `scale.weight()` and `scale.result()`. */
async function installNativeScale(page) {
  await page.addInitScript(
    ({ weight, result }) => {
      let emit = (_) => {};
      let session = '';
      const send = (channel, bytes, id = session) =>
        emit({ session: id, channel, data: btoa(String.fromCharCode(...bytes)) });
      const scale = {
        starts: [],
        stops: 0,
        exported: null,
        state: (state) => emit({ session, state }),
        end: (end) => emit({ session, end }),
        weight: (id) => send('fff1', weight, id),
        result() {
          send('fff3', result.slice(0, 20));
          send('fff3', result.slice(20));
        },
      };
      Object.assign(window, {
        scale,
        Capacitor: {
          isNativePlatform: () => true,
          Plugins: {
            Body: {
              addListener: async (_type, fn) => {
                emit = fn;
                return { remove() {} };
              },
              async startScale(options) {
                session = options.session;
                scale.starts.push(options);
                emit({ session, state: 'scan' });
              },
              async stopScale() {
                scale.stops += 1;
              },
              async exportFile(file) {
                scale.exported = file;
                return { saved: true };
              },
              getPermissionStatus: async () => ({ granted: false }),
            },
          },
        },
      });
      // The Android app has no same-origin server, so it needs an address.
      localStorage.setItem('la.serverUrl', location.origin);
    },
    { weight: weightPacket(), result: resultPacket },
  );
}
/** Runs `scale.<method>(...args)` in the page. */
const scale = (page, method, ...args) =>
  page.evaluate(([m, a]) => /** @type {any} */ (window).scale[/** @type {string} */ (m)](...a), [method, args]);

test('a first measurement asks for missing details, guides, and saves the full result', async ({ page, server }) => {
  await saveSettings(server, { birthDate: null });
  await installNativeScale(page);
  await openRoute(page, 'body/overview');
  await page.locator('[data-body-measure]').click();

  const d = dialog(page);
  await expect(d.locator('h2')).toHaveText('About you');
  await d.locator('[name=birthDate]').fill('1990-06-15');
  await d.locator('[name=heightCm]').fill('175');
  await d.getByRole('button', { name: 'Continue' }).click();

  const step = d.locator('.body-measure h3');
  await expect(step).toHaveText('Step on the scale');
  const [start] = await page.evaluate(() => /** @type {any} */ (window).scale.starts);
  expect(start.profile).toMatchObject({ companyId: 0x1880, service: 'fff0', streamMs: 42_000 });
  await scale(page, 'state', 'connect');
  await expect(step).toHaveText('Connecting to your scale');
  await scale(page, 'state', 'stream');
  await expect(step).toHaveText('Stand still');
  // Packets of an earlier session are ignored.
  await scale(page, 'weight', 'earlier');
  await expect(d.locator('.body-live')).toBeEmpty();
  await scale(page, 'weight');
  await expect(d.locator('.body-live')).toHaveText('70.00 kg');
  await expect(d.locator('.body-steps .is-now')).toHaveText('Body composition');
  await scale(page, 'result');

  await expect(d.locator('h2')).toHaveText('Your results');
  await expect(d.locator('.body-result')).toContainText('70.00 kg');
  await expect(d.locator('.body-tiles [data-metric=bodyFat]')).toContainText('14.3 %');
  expect(await serverReadings(server, TODAY)).toEqual([]);
  await d.getByText('Before bed').click();
  await d.getByRole('button', { name: 'Save' }).click();

  await expect(page.locator('#toasts')).toContainText('Measurement saved');
  await expect(page).toHaveURL(/#\/body\/report\/[\w-]+$/);
  await expect(page.getByTestId('body-all-measurements').locator('[data-metric]')).toHaveCount(64);
  await expect.poll(() => serverReadings(server, TODAY)).toHaveLength(1);
  const [saved] = await serverReadings(server, TODAY);
  expect(saved).toMatchObject({ grams: 70_000, heightCm: 175, source: 'scale', scale: 'sampo-bf-z2401bl' });
  expect(saved.tags).toEqual(['Before bed']);
  expect(Object.keys(saved).sort()).toEqual(
    ['at', 'display', 'grams', 'heightCm', 'model', 'scale', 'source', 'tags', 'values'].sort(),
  );
});

test('weight only, an interruption, and closing the dialog', async ({ page, server }) => {
  await installNativeScale(page);
  await openRoute(page, 'body/overview');
  const d = dialog(page);
  await page.locator('[data-body-measure]').click();
  await scale(page, 'state', 'stream');
  await expect(d.getByRole('button', { name: 'Use weight only' })).toBeHidden();
  await scale(page, 'weight');
  await d.getByRole('button', { name: 'Use weight only' }).click();
  await expect(d.locator('.body-notice')).toContainText('Body composition wasn’t measured');

  // Measuring again, then losing the scale before the weight settles.
  await d.getByRole('button', { name: 'Measure again' }).click();
  await scale(page, 'state', 'stream');
  await scale(page, 'end', 'disconnected');
  await expect(d.getByRole('alert').first()).toContainText('Your weight didn’t settle');
  await expect(d.locator('.body-technical')).toContainText('Ended: disconnected');

  // Closing stops the session, and nothing was saved.
  await d.getByRole('button', { name: 'Try again' }).click();
  await expect(d.locator('.body-measure h3')).toHaveText('Step on the scale');
  const stops = await page.evaluate(() => /** @type {any} */ (window).scale.stops);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
  expect(await page.evaluate(() => /** @type {any} */ (window).scale.stops)).toBe(stops + 1);
  expect(await serverReadings(server, TODAY)).toEqual([]);
});

test('a browser measures over Web Bluetooth, and says so when it cannot', async ({ page }) => {
  await page.addInitScript(
    ({ weight, result }) => {
      const characteristic = (bytes) =>
        Object.assign(new EventTarget(), {
          properties: { notify: true, indicate: true },
          async startNotifications() {
            setTimeout(() => {
              Object.assign(this, { value: new DataView(Uint8Array.from(bytes).buffer) });
              this.dispatchEvent(new Event('characteristicvaluechanged'));
            }, 300);
          },
        });
      const channels = { [0xfff1]: characteristic(weight), [0xfff3]: characteristic(result) };
      const device = Object.assign(new EventTarget(), {
        gatt: {
          disconnect() {},
          connect: async () => ({
            getPrimaryService: async () => ({ getCharacteristic: async (id) => channels[id] }),
          }),
        },
      });
      Object.defineProperty(navigator, 'bluetooth', {
        value: {
          async requestDevice(options) {
            Object.assign(window, { bluetoothFilters: options.filters });
            if (sessionStorage.getItem('cancel')) throw new DOMException('', 'NotFoundError');
            return device;
          },
        },
      });
    },
    { weight: weightPacket(), result: resultPacket },
  );
  await openRoute(page, 'body/overview');
  await page.locator('[data-body-measure]').click();
  await expect(dialog(page).locator('h2')).toHaveText('Your results');
  await expect(dialog(page).locator('.body-tiles')).toContainText('Body fat');
  const filters = await page.evaluate(() => /** @type {any} */ (window).bluetoothFilters);
  expect(filters[0].services).toEqual([0xfff0]);

  await page.evaluate(() => sessionStorage.setItem('cancel', '1'));
  await dialog(page).getByRole('button', { name: 'Measure again' }).click();
  await expect(dialog(page).getByRole('alert').first()).toContainText('No scale chosen');
});

test('readings can be added, edited, moved to another day and deleted by hand', async ({ page, server }) => {
  await openRoute(page, 'body/overview');
  const d = dialog(page);
  await expect(page.getByTestId('body-latest-weight')).toHaveText('70.60 kg');

  await page.locator('[data-body-add]').click();
  await d.locator('[name=weight]').fill('70.2');
  await d.locator('[data-new-tag]').fill('<b>Gym</b>');
  await d.locator('[name=note]').fill('After a run');
  await d.getByText('Body composition').click();
  await d.locator('[name=bodyFat]').fill('15.1');
  await d.getByRole('button', { name: 'Save reading' }).click();
  await expect(page.getByTestId('body-latest-weight')).toHaveText('70.20 kg');
  await expect
    .poll(() => serverReadings(server, TODAY))
    .toMatchObject([
      {
        grams: 70_200,
        heightCm: 174,
        source: 'manual',
        values: { bodyFat: 15.1 },
        tags: ['<b>Gym</b>'],
        note: 'After a run',
      },
    ]);

  await page.locator('.body-recent button').first().click();
  await expect(d).toContainText('<b>Gym</b>');
  await d.locator('[data-edit]').click();
  await d.locator('[name=at]').fill('2026-06-29T08:15');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => serverReadings(server, '2026-06-29')).toMatchObject([{ grams: 70_200 }]);
  expect(await serverReadings(server, TODAY)).toEqual([]);

  await page.locator('.body-recent button').first().click();
  await d.locator('[data-delete]').click();
  await d.getByRole('button', { name: 'Delete reading' }).click();
  await expect(page.getByTestId('body-latest-weight')).toHaveText('70.60 kg');
  await expect.poll(() => serverReadings(server, '2026-06-29')).toEqual([]);
  // The steps of that day are untouched.
  expect((await server.entry('2026-06-29')).steps).toBeGreaterThan(0);
});

test('the device is typed in by hand, suggested the next time, and fixed for a Bluetooth reading', async ({
  page,
  server,
}) => {
  await openRoute(page, 'body/history');
  const d = dialog(page);
  const rows = page.locator('button.body-row');
  await expect(rows.first()).toContainText('SAMPO BF-Z2401BL');
  await page.locator('[data-body-add]').click();
  await d.locator('[name=weight]').fill('70.2');
  await d.locator('[name=device]').fill(' InBody  570 ');
  await d.getByRole('button', { name: 'Save reading' }).click();
  await expect(rows.first()).toContainText('InBody 570');
  await expect.poll(() => serverReadings(server, TODAY)).toMatchObject([{ source: 'manual', device: 'InBody 570' }]);

  // Phones show the device too.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(rows.first().getByText('InBody 570')).toBeVisible();

  await rows.first().click();
  await expect(d).toContainText('Measured with InBody 570. Entered manually.');
  await d.locator('[data-edit]').click();
  await expect(d.locator('[name=device]')).toHaveValue('InBody 570');
  await expect(d.locator('#body-devices option')).toHaveCount(2);
  await d.locator('[name=device]').fill('');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(rows.first()).toContainText('Manual');
  await expect.poll(async () => 'device' in (await serverReadings(server, TODAY))[0]).toBe(false);
});

test('a weight-only reading of the scale keeps its scale when it is edited', async ({ page, server }) => {
  const reading = {
    at: Date.UTC(2026, 5, 30, 18),
    grams: 70_000,
    heightCm: 175,
    source: 'scale',
    scale: 'sampo-bf-z2401bl',
    values: {},
  };
  const res = await fetch(`${server.baseURL}/api/v1/entries/${TODAY}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { bodyReading_w: reading }, clientUpdatedAt: '2026-06-30T19:00:00.000Z' }),
  });
  expect(res.ok).toBe(true);
  await openRoute(page, 'body/history');
  await page.locator('button.body-row').first().click();
  const d = dialog(page);
  await d.locator('[data-edit]').click();
  await expect(d.locator('[name=device]')).toHaveValue('SAMPO BF-Z2401BL');
  await expect(d.locator('[name=device]')).toHaveAttribute('readonly', '');
  await d.locator('[name=note]').fill('Evening');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => serverReadings(server, TODAY)).toEqual([{ ...reading, note: 'Evening' }]);
});

test('an imported body report can say which device made it', async ({ page, server }, info) => {
  await openRoute(page, 'settings/body');
  const file = info.outputPath('report.json');
  const report = { kg: 70, cm: 175, measuredAt: '2025-01-01T08:00:00Z', bodyInfo: { bhBodyFatRate: 15 } };
  fs.writeFileSync(file, JSON.stringify(report));
  await page.locator('#body-import').setInputFiles(file);
  await dialog(page).locator('[name=device]').fill('InBody 570');
  await dialog(page).getByRole('button', { name: 'Import' }).click();
  await expect
    .poll(() => serverReadings(server, '2025-01-01'))
    .toMatchObject([{ source: 'report', device: 'InBody 570' }]);
});

test('values measured by the scale cannot be edited, only the note and tags', async ({ page, server }) => {
  await openRoute(page, 'body/report');
  await page.locator('#body-report-edit').click();
  const d = dialog(page);
  await expect(d.locator('[name=weight]')).toHaveCount(0);
  await d.locator('[name=note]').fill('Before breakfast');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main')).toContainText('Before breakfast');
  await expect
    .poll(async () => (await serverReadings(server, LATEST))[0])
    .toMatchObject({ grams: 70_600, note: 'Before breakfast', model: { revision: 'type2-2.2.2-r1' } });
});

test('the trend shows any metric, range and goal, also expanded', async ({ page }) => {
  await openRoute(page, 'body/overview');
  const chart = page.locator('#body-trend-chart');
  await expect(chart.locator('.ref-label')).toHaveText('goal 68.00 kg');
  await page.locator('[data-line=goalWeight]').click();
  await expect(chart.locator('.ref-label')).toHaveCount(0);
  await expect(chart.locator('circle')).toHaveCount(7);
  await page.locator('#body-trend [data-r="90"]').click();
  await expect(chart.locator('circle')).toHaveCount(22);

  await page.locator('#body-metric').selectOption('bodyFat');
  await expect(page).toHaveURL(/#\/body\/overview\/bodyFat$/);
  await expect(chart.locator('.ref-label')).toHaveText('goal 13.0%');

  await page.locator('#body-trend-expand').click();
  await page.locator('#chart-modal [data-r="all"]').click();
  await expect(page.locator('#chart-modal-canvas circle')).toHaveCount(30);
  await page.keyboard.press('Escape');
  await expect(page.locator('#chart-modal')).toHaveCount(0);

  await page.locator('[data-kpi=bmi]').click();
  await expect(page.locator('#body-metric')).toHaveValue('bmi');
});

test('the report compares with an older reading and links to trends', async ({ page }) => {
  await openRoute(page, 'body/report');
  await expect(page.locator('.body-change')).toHaveCount(0);
  await expect(page.locator('[data-goal=weight]')).toContainText('2.60 kg to lose');
  await expect(page.locator('.body-rail')).toHaveCount(8);
  await expect(page.locator('.body-region')).toHaveCount(10);
  await page.locator('#body-report-compare').selectOption({ index: 8 });
  await expect(page.locator('.body-highlight[data-tone=weight] .body-change')).toHaveText('−1.30 kg');
  await expect(page.getByTestId('body-mass-changes')).toContainText('Fat mass −');
  await page.locator('#body-report-reading').selectOption({ index: 29 });
  await expect(page.locator('#body-report-compare')).toHaveCount(0);
  await page.locator('[data-map=fat] [data-metric=fat4]').click();
  await expect(page.locator('#body-metric')).toHaveValue('fat4');
});

test('history filters by month and tag, and pages', async ({ page }) => {
  await openRoute(page, 'body/history');
  const count = page.getByTestId('body-history-count');
  const rows = page.locator('button.body-row');
  await expect(count).toHaveText('30 readings');
  await expect(rows).toHaveCount(20);
  await page.locator('[data-page="1"]').click();
  await expect(rows).toHaveCount(10);
  await page.locator('#body-month').fill('2026-06');
  await page.locator('#body-month').dispatchEvent('change');
  await expect(count).toHaveText('7 readings');
  await page.locator('#body-clear').click();
  await page.locator('#body-tag').selectOption('After waking');
  await expect(count).toHaveText('30 readings');
  await rows.first().click();
  await dialog(page).getByRole('link', { name: 'Body report' }).click();
  await expect(page.locator('main h1')).toHaveText('Body report');
  await expect(dialog(page)).toHaveCount(0);
});

test('settings keep the exact goal across units, and a Weighline backup imports once', async ({
  page,
  server,
}, info) => {
  await openRoute(page, 'settings/body');
  await page.locator('[name=weightUnit]').selectOption('lb');
  await expect(page.locator('[name=goal]')).toHaveValue('149.91');
  await page.locator('#body-settings button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Body settings saved');
  const settings = async () => (await (await fetch(`${server.baseURL}/api/v1/settings`)).json()).settings.body;
  await expect.poll(settings).toMatchObject({ weightUnit: 'lb', goalGrams: 68_000, sex: 1 });

  const file = info.outputPath('weighline.json');
  const row = { grams: 80_000, cm: 180, source: 'manual', note: '', values: {} };
  const entries = [
    { ...row, id: 'first', at: Date.UTC(2025, 0, 1, 8) },
    { ...row, id: 'second', at: Date.UTC(2025, 0, 1, 20) },
  ];
  const profile = { name: 'Alex', unit: 'kg', cm: 180, goal: 75_000, entries };
  fs.writeFileSync(file, JSON.stringify({ format: 'weighline/1', profile }));
  await page.locator('#body-import').setInputFiles(file);
  const d = dialog(page);
  await expect(d).toContainText('2 new readings');
  // The details are complete already, so the file does not replace them unless asked.
  await expect(d.locator('[name=details]')).not.toBeChecked();
  await d.getByRole('button', { name: 'Import' }).click();
  await expect(page.locator('#body-export')).toContainText('Export 32 readings');
  await expect.poll(() => serverReadings(server, '2025-01-01')).toHaveLength(2);
  expect(await settings()).toMatchObject({ goalGrams: 68_000 });

  await page.locator('#body-import').setInputFiles(file);
  await expect(d).toContainText('0 new readings, 2 you already have');
  await page.keyboard.press('Escape');

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#body-export').click()]);
  expect(download.suggestedFilename()).toBe(`body-readings-${TODAY}.csv`);
  expect(fs.readFileSync(await download.path(), 'utf8').split('\r\n')).toHaveLength(33);
});

test('the home page, the CSV export and the Android permissions include Body', async ({ page }) => {
  await openRoute(page, 'home');
  const card = page.locator('.cat-card[data-category=body]');
  await expect(card).toContainText('Last reading: Fri, Jun 26');
  await expect(card.locator('.cat-metric b').first()).toHaveText('70.6 kg');
  await page.locator('[data-home-view=summary]').click();
  await expect(page.locator('#home-summary-body svg circle').first()).toBeAttached();

  await page.goto('/#/data');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exp-csv').click()]);
  const lines = fs.readFileSync(await download.path(), 'utf8').split('\n');
  const column = lines[0].split(',').indexOf('bodyWeightKg');
  expect(lines.find((l) => l.startsWith(LATEST))?.split(',')[column]).toBe('70.6');

  await page.goto('/#/settings/android/permissions');
  await expect(page.locator('#android-perms-content')).toContainText('Nearby devices');
});

test('a reading from another device appears without a reload', async ({ page, openDevice }) => {
  await openRoute(page, 'body/overview');
  const other = await openDevice();
  await openRoute(other, 'body/overview');
  await other.locator('[data-body-add]').click();
  await dialog(other).locator('[name=weight]').fill('69.9');
  await dialog(other).getByRole('button', { name: 'Save reading' }).click();
  await expect(page.getByTestId('body-latest-weight')).toHaveText('69.90 kg', { timeout: 10_000 });
});

test('the empty Body summary has an edge-to-edge header and dated grid @smoke', async ({ page, server }) => {
  await replaceEntries(server, {});
  await openRoute(page, 'home');
  await page.locator('[data-home-view=summary]').click();
  const card = page.locator('[data-summary=body]');
  await expect(card).toHaveCSS('padding', '0px');
  await expect(card).toHaveCSS('overflow', 'hidden');
  const chart = card.locator('svg.chart');
  await expect(chart.locator('.chart-empty')).toBeVisible();
  await expect(chart.locator('.gridline')).toHaveCount(6);
  await expect(chart.locator('.axis').first()).toBeVisible();
});

test('Body cards remember their state and measurement links reveal Trends @smoke', async ({ page }) => {
  await openRoute(page, 'body/overview');
  const trends = page.locator('#body-trend');
  await trends.getByRole('button', { name: 'Collapse Trends' }).click();
  await expect(page.locator('#body-trend-chart')).toBeHidden();
  await expect(page.locator('.body-recent')).toBeVisible();
  await openRoute(page, 'body/history');
  await page.getByRole('button', { name: 'Collapse Readings' }).click();
  await expect(page.locator('#body-month')).toBeHidden();
  await openRoute(page, 'body/report');
  const measurements = page.getByTestId('body-all-measurements');
  await expect(page.getByRole('button', { name: 'Expand All measurements' })).toBeVisible();
  await expect(measurements).toBeHidden();
  await page.getByRole('button', { name: 'Expand All measurements' }).click();
  await page.getByRole('heading', { name: 'Muscle balance' }).click();
  await expect(page.locator('[data-map=muscle]')).toBeHidden();
  await expect(page.locator('[data-map=fat]')).toBeVisible();
  await page.reload();
  await expect(measurements).toBeVisible();
  await measurements.locator('[data-metric=weight]').click();
  await expect(page.locator('#body-trend-chart svg')).toBeVisible();
  await trends.getByRole('button', { name: 'Collapse Trends' }).click();
  await openRoute(page, 'body/overview');
  await trends.getByRole('button', { name: 'Expand Trends' }).click();
  await expect(page.locator('#body-trend-chart svg')).toBeVisible();
  await page.locator('[data-kpi=bmi]').click();
  await expect(page.locator('#body-metric')).toHaveValue('bmi');
  await trends.getByRole('button', { name: 'Collapse Trends' }).click();
  await page.locator('[data-kpi=bmi]').click();
  await expect(page.locator('#body-trend-chart svg')).toBeVisible();
});

test('without readings, every page keeps its sections, empty', async ({ page, server }) => {
  await replaceEntries(server, {});
  await saveSettings(server, { goalGrams: 68_000, goalBodyFat: 13 });
  await openRoute(page, 'body/overview');
  const view = page.locator('main');
  await expect(page.getByTestId('body-latest-weight')).toHaveText('— kg');
  await expect(view).toContainText('No readings yet. Step on your scale, or add one by hand.');
  await expect(page.locator('[data-kpi]')).toHaveCount(4);
  await expect(page.locator('[data-kpi=bodyFat]')).toContainText('No readings yet');
  await expect(page.locator('[data-kpi=goal]')).toContainText('68.00 kg');
  await expect(page.locator('section', { hasText: 'Recent readings' })).toContainText('No readings yet.');
  const chart = page.locator('#body-trend-chart');
  await expect(chart.locator('.chart-empty')).toHaveText('No data for this period yet');
  await expect(chart.locator('.gridline')).toHaveCount(6);
  // The controls work without data too.
  await page.locator('#body-trend [data-r="all"]').click();
  await page.locator('#body-metric').selectOption('bodyFat');
  await expect(page).toHaveURL(/#\/body\/overview\/bodyFat$/);
  await page.locator('#body-trend-expand').click();
  await expect(page.locator('#chart-modal-canvas .chart-empty')).toBeAttached();
  await page.keyboard.press('Escape');

  await openRoute(page, 'body/history');
  await expect(page.getByTestId('body-history-count')).toHaveText('0 readings');
  await expect(view).toContainText('No readings yet. Step on your scale, or add one by hand.');
  await expect(page.locator('.body-row')).toHaveCount(0);

  await openRoute(page, 'body/report');
  await expect(page.locator('#body-report-reading')).toBeDisabled();
  await expect(page.locator('#body-report-edit')).toBeDisabled();
  await expect(page.locator('.body-highlight')).toHaveCount(2);
  await expect(page.locator('[data-goal]')).toHaveCount(2);
  await expect(page.locator('[data-goal=weight]')).toContainText('No readings yet');
  await expect(page.locator('.body-rail')).toHaveCount(8);
  await expect(page.locator('.body-rail > span')).toHaveCount(0);
  await expect(page.locator('.body-map .body-region')).toHaveCount(10);
  await expect(view.getByRole('heading', { name: 'Reported targets' }).first()).toBeVisible();
  // The same measurements as a full result of the scale, and the ones it does not give.
  expect(await page.getByTestId('body-all-measurements').locator('[data-metric]').count()).toBeGreaterThan(64);
  expect(await view.textContent()).not.toMatch(/NaN|undefined|null/);

  // The first reading fills the report in, and what it lacks stays empty.
  await page.locator('[data-body-add]').click();
  await dialog(page).locator('[name=weight]').fill('70');
  await dialog(page).getByRole('button', { name: 'Save reading' }).click();
  await expect(page.locator('.body-highlight[data-tone=weight]')).toContainText('70.00 kg');
  await expect(page.locator('.body-highlight[data-tone=bodyFat]')).toContainText('Not in this reading');
  await expect(page.locator('[data-goal=weight]')).toContainText('2.00 kg to lose');
  await expect(page.locator('[data-goal=bodyFat]')).toContainText('Not in this reading');
  await expect(page.locator('.body-rail')).toHaveCount(8);
  await expect(page.locator('.body-map.is-empty[data-map]')).toHaveCount(2);
  await expect(page.locator('#body-report-edit')).toBeEnabled();
});
