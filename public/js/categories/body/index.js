// @ts-check
// Body category definition: weight and body composition, from a Bluetooth scale or by hand. See docs/body.md.
import { BODY_CATEGORY } from '../../../shared/categories.js';
import { html } from '../../core/dom.js';
import { fmt, fmtDay, fmtWeight } from './format.js';
import { renderHistory } from './history.js';
import { setupMeasureLifecycle } from './measure-dialog.js';
import { bmiOf, readingsOf } from './model/readings.js';
import { renderOverview } from './overview.js';
import { renderReport } from './report.js';
import { renderBodySettings } from './settings-page.js';
import { bodySettings, readings } from './store.js';
import { drawTrend, trendData } from './trend-chart.js';

/** @import { Reading } from './types.js' */

/**
 * Draws the page again only for changes Body can show: steps counted by another phone would redraw it all the time.
 * @param {(arg?: string) => void} render
 * @returns {(arg?: string, meta?: Record<string, any> | null) => void}
 */
const onRemoteChange = (render) => (arg, meta) => {
  if (!meta || meta.entriesChanged || meta.settingsChanged) render(arg);
};

/**
 * A CSV column on the Data page, from the last reading of the day.
 * @param {string} header
 * @param {(reading: Reading) => unknown} value
 */
const dayColumn = (header, value) => ({
  header,
  value: (/** @type {Record<string, any>} */ entries, /** @type {string} */ dateKey) => {
    const [last] = readingsOf(entries[dateKey], dateKey);
    return last ? value(last) : null;
  },
});

/** @type {import('../../../shared/types.js').CategoryDefinition} */
const body = {
  ...BODY_CATEGORY,
  name: 'Body',
  description: 'Weight & body composition',
  icon: 'body',
  theme: {
    accent: 'var(--body-accent)',
    cardBg: 'var(--cat-body-bg)',
    className: 'cat-body',
    themeColor: { light: '#0b7d8a', dark: '#0a4750' },
  },
  defaultRoute: 'overview',
  routes: [
    {
      path: 'overview',
      title: 'Overview',
      nav: true,
      icon: 'dashboard',
      pageTitle: 'Body',
      readOnly: true,
      rerenderOnResize: true,
      rerenderOnRemoteChange: onRemoteChange(renderOverview),
      render: (arg) => renderOverview(arg),
    },
    {
      path: 'history',
      title: 'History',
      nav: true,
      icon: 'history',
      pageTitle: 'History · Body',
      readOnly: true,
      rerenderOnRemoteChange: onRemoteChange(renderHistory),
      render: () => renderHistory(),
    },
    {
      path: 'report',
      title: 'Body report',
      nav: true,
      icon: 'body',
      pageTitle: 'Body report',
      readOnly: true,
      rerenderOnRemoteChange: onRemoteChange(renderReport),
      render: (arg) => renderReport(arg),
    },
  ],
  settings: {
    hubTitle: 'Body settings',
    hubDescription: 'Your height, date of birth and sex, weight and body fat goals, units, scale and Weighline import.',
    hubBadge: () => {
      const settings = bodySettings();
      return settings.goalGrams == null
        ? ''
        : html`<span class="rem-badge rem-badge-muted">Goal ${fmtWeight(settings.goalGrams, settings, 1)}</span>`;
    },
    title: 'Body settings',
    render: () => renderBodySettings(),
  },
  homeCard: {
    status: () => {
      const [latest] = readings();
      return latest ? { text: `Last reading: ${fmtDay(latest.at)}`, tone: 'muted' } : null;
    },
    metrics: () => {
      const [latest] = readings();
      const bodyFat = latest?.values.bodyFat;
      return [
        { label: 'Weight', value: latest ? fmtWeight(latest.grams, bodySettings(), 1) : '—' },
        { label: 'Body fat', value: bodyFat == null ? '—' : `${fmt(bodyFat, 1)}%` },
      ];
    },
    summary: {
      subtitle: 'Weight – last 12 months',
      render: (container) => {
        if (!container) return;
        const settings = bodySettings();
        const data = trendData(readings(), 'weight', settings, '365');
        drawTrend(container, { data, metric: 'weight', settings, height: 180 });
      },
    },
  },
  csv: {
    extraColumns: [
      dayColumn('bodyWeightKg', (r) => r.grams / 1000),
      dayColumn('bodyBmi', (r) => bmiOf(r)?.toFixed(1)),
      dayColumn('bodyFatPct', (r) => r.values.bodyFat),
      dayColumn('bodyMuscleKg', (r) => r.values.muscleMass),
    ],
  },
  hasData: (entry) => readingsOf(/** @type {Record<string, any> | undefined} */ (entry), '').length > 0,
  onStartup: () => setupMeasureLifecycle(),
};

export default body;

/** Read-only bridge for other categories. No device or composition data leaves Body. */
export const weightHistory = () => readings().map(({ at, grams }) => ({ at, grams }));
