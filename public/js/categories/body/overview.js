// @ts-check
// Body overview (#/body/overview/<metric>): latest weight, key numbers, the trend of any metric and recent readings.
// Without readings it keeps the same sections, with dashes and empty bars in place of the values.
import { longDate, todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { isCardOpen, setCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { segmentedControl } from '../../ui/forms.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { openChartModal } from '../../ui/modal.js';
import { progressBar } from '../../ui/progress.js';
import { actionButtons, bindActions } from './actions.js';
import { changePill, changeText, fmt, fmtDay, fmtSigned, fmtTime, fmtWeight, numberHtml, valueHtml } from './format.js';
import { stance } from './illustrations.js';
import { trendHref } from './measurements.js';
import { METRICS, isMetric, metricUnit } from './model/metrics.js';
import { summarize, valueAt } from './model/readings.js';
import { weightGoal } from './model/scores.js';
import { trendLinesFor } from './model/trend-lines.js';
import { openReading } from './reading-dialogs.js';
import { bodySettings, readings } from './store.js';
import { RANGES, drawTrend, trendData } from './trend-chart.js';

/** @import { BodySettings, Reading } from './types.js' */

const EXPANDED_ID = 'body.trend';
const TRENDS = 'body.overview.trends';
const RECENT = 5;

/** What the trend card shows, kept while the app is open. */
const view = {
  metric: 'weight',
  range: '30',
  /** Trend lines turned off by their chip. @type {Set<string>} */
  hiddenLines: new Set(),
};

/**
 * @param {Reading | undefined} latest
 * @param {Reading | undefined} previous
 * @param {BodySettings} settings
 */
function heroHtml(latest, previous, settings) {
  const change = latest ? changeText(latest, previous, 'weight', settings) : '';
  return html`
    <section class="hero hero-body">
      <div>
        <h1>Body</h1>
        <p class="muted">${longDate(todayKey())}</p>
        <p class="body-hero-weight" data-testid="body-latest-weight">${valueHtml(latest, 'weight', settings)}</p>
        <p class="muted">${
          latest
            ? `${fmtDay(latest.at)} · ${fmtTime(latest.at)}${change ? ` · ${change} since the reading before` : ''}`
            : 'No readings yet. Step on your scale, or add one by hand.'
        }</p>
        ${actionButtons({ ghost: true })}
      </div>
      ${stance('body-hero')}
    </section>`;
}

/**
 * @param {Reading | undefined} latest
 * @param {Reading | undefined} previous
 * @param {readonly Reading[]} all
 * @param {BodySettings} settings
 */
function keyNumbersHtml(latest, previous, all, settings) {
  const card = (/** @type {string} */ key, /** @type {string} */ icon, /** @type {string} */ missing) => {
    const known = valueAt(latest, key, settings) !== null;
    return html`
      <a class="card body-kpi" href="${trendHref(key)}" data-kpi="${key}">
        <span class="muted">${ico(icon)} ${METRICS[key].label}</span>
        <strong>${valueHtml(latest, key, settings)}</strong>
        ${known ? changePill(latest, previous, key, settings) || html`<small class="muted">Latest reading</small>` : html`<small class="muted">${latest ? missing : 'No readings yet'}</small>`}
      </a>`;
  };
  const { goalGrams } = settings;
  const goal = latest ? weightGoal(all, latest, settings) : null;
  let goalText = goalGrams == null ? 'Set a goal' : 'No readings yet';
  if (goal) {
    goalText = goal.reached
      ? 'Goal reached'
      : `${fmtWeight(Math.abs(goal.leftGrams), settings)} to ${goal.leftGrams > 0 ? 'lose' : 'gain'}`;
  }
  return html`
    <section class="grid cards4">
      ${card('bodyFat', 'droplet', 'Not in the latest reading')}
      ${card('bmi', 'ruler', 'Needs your height')}
      ${card('recomp', 'activity', 'Needs your sex, height and body fat')}
      <a class="card body-kpi" href="#/settings/body" data-kpi="goal">
        <span class="muted">${ico('target')} Goal weight</span>
        <strong>${goalGrams == null ? numberHtml(null) : fmtWeight(goalGrams, settings)}</strong>
        ${progressBar((goal?.percent ?? 0) / 100)}
        <small class="muted">${goalText}</small>
      </a>
    </section>`;
}

/**
 * @param {readonly Reading[]} all
 * @param {BodySettings} settings
 */
function trendContext(all, settings) {
  const { metric: key } = view;
  const data = trendData(all, key, settings, view.range);
  const lines = trendLinesFor({ key, settings, readings: all });
  return { data, lines, shown: lines.filter((l) => !view.hiddenLines.has(l.id)) };
}

/**
 * @param {readonly Reading[]} all
 * @param {BodySettings} settings
 * @param {ReturnType<typeof trendContext>} context
 */
function trendCardHtml(all, settings, { data, lines }) {
  const { metric: key } = view;
  const { digits } = METRICS[key];
  const unit = metricUnit(key, settings);
  const summary = summarize(data.points);
  const options = Object.keys(METRICS).filter(
    (k) => ['weight', 'bmi', 'bodyFat', key].includes(k) || all.some((r) => valueAt(r, k, settings) !== null),
  );
  const stat = (/** @type {string} */ name, /** @type {string} */ value) =>
    html`<div><span class="muted small">${name}</span><b>${value}</b></div>`;
  return collapsibleCard({
    id: TRENDS,
    cardId: 'body-trend',
    label: 'Trends',
    titleHtml: html`${ico('chart')} Trends`,
    headExtraHtml: html`<button type="button" class="btn btn-sm" id="body-trend-expand">${ico('maximize')} Expand</button>`,
    bodyHtml: html`
      <div class="body-trend-controls">
        <select id="body-metric" aria-label="Measurement">
          ${options.map((k) => {
            const u = metricUnit(k, settings);
            return html`<option value="${k}" ${k === key ? 'selected' : ''}>${METRICS[k].label}${u ? ` (${u})` : ''}</option>`;
          })}
        </select>
        ${segmentedControl({ options: RANGES, active: view.range })}
        ${lines.map((l) => html`<button type="button" class="body-chip" data-line="${l.id}" aria-pressed="${!view.hiddenLines.has(l.id)}" style="--line:${l.color}">${l.chip}</button>`)}
      </div>
      <div id="body-trend-chart"></div>
      <div class="body-trend-stats">
        ${stat('Average', fmt(summary.average, digits))}
        ${stat('Lowest', fmt(summary.low, digits))}
        ${stat('Highest', fmt(summary.high, digits))}
        ${stat('Change', summary.change === null ? '—' : fmtSigned(summary.change, digits))}
        ${unit ? html`<span class="muted small">in ${unit}</span>` : ''}
      </div>
    `,
  });
}

/**
 * @param {readonly Reading[]} all
 * @param {BodySettings} settings
 */
function recentHtml(all, settings) {
  return collapsibleCard({
    id: 'body.overview.recent',
    label: 'Recent readings',
    titleHtml: html`${ico('history')} Recent readings`,
    headExtraHtml: html`<a href="#/body/history">View all</a>`,
    bodyHtml: html`
      ${all.length ? '' : html`<p class="muted">No readings yet.</p>`}
      <div class="body-recent">${all.slice(0, RECENT).map(
        (r, i) => html`
        <button type="button" data-reading="${r.id}">
          <span>${fmtDay(r.at)}<small class="muted">${fmtTime(r.at)}</small></span>
          <strong>${fmtWeight(r.grams, settings)}</strong>
          ${changePill(r, all[i + 1], 'weight', settings)}
        </button>`,
      )}</div>`,
  });
}

/** @param {string} [arg] Metric to show, from the address. */
export function renderOverview(arg) {
  const wasShown = document.getElementById('body-trend') !== null;
  const metric = isMetric(arg) ? arg : 'weight';
  const metricChanged = metric !== view.metric;
  const followMetric = isMetric(arg) && (!wasShown || metricChanged);
  if (followMetric && !isCardOpen(TRENDS)) setCardOpen(TRENDS, true);
  view.metric = metric;

  const settings = bodySettings();
  const all = readings();
  const [latest, previous] = all;
  const context = trendContext(all, settings);
  const rerender = () => renderOverview(view.metric);

  setHtml(
    main,
    html`
    ${heroHtml(latest, previous, settings)}
    ${keyNumbersHtml(latest, previous, all, settings)}
    <div class="grid body-columns">${trendCardHtml(all, settings, context)}${recentHtml(all, settings)}</div>`,
  );
  bindActions(main, rerender);

  const draw = (/** @type {HTMLElement} */ el, /** @type {number} */ height) =>
    drawTrend(el, { data: context.data, metric, settings, height, lines: context.shown });
  const drawInline = () => draw(/** @type {HTMLElement} */ (document.getElementById('body-trend-chart')), 260);
  wireCollapsibles(main, { [TRENDS]: drawInline });
  if (isCardOpen(TRENDS)) drawInline();

  // Clicking the current metric again doesn't change the hash or trigger a route render.
  const currentTile = main.querySelector(`a[data-kpi][href="${trendHref(metric)}"]`);
  currentTile?.addEventListener('click', (event) => {
    if (isCardOpen(TRENDS) || location.hash !== trendHref(metric)) return;
    event.preventDefault();
    setCardOpen(TRENDS, true);
    rerender();
    document.getElementById('body-trend')?.scrollIntoView({ block: 'nearest' });
  });

  const setRange = (/** @type {string} */ range) => {
    view.range = range;
    rerender();
  };
  const expand = () => {
    state.expandedChart = EXPANDED_ID;
    const { label } = METRICS[metric];
    openChartModal(
      { title: label, label, kind: 'time', render: draw },
      { keys: context.data.keys, ranges: RANGES, activeRange: view.range, onRangeSelect: setRange },
    );
  };
  if (state.expandedChart === EXPANDED_ID) expand();

  /** @type {HTMLElement} */ (document.getElementById('body-trend-expand')).onclick = expand;
  main.querySelectorAll('#body-trend [data-r]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => setRange(/** @type {string} */ (b.dataset.r));
  });
  const select = /** @type {HTMLSelectElement} */ (document.getElementById('body-metric'));
  select.onchange = () => {
    // Keep the address in step without a page change, which would scroll to the top.
    history.replaceState(null, '', trendHref(select.value));
    renderOverview(select.value);
    document.getElementById('body-metric')?.focus();
  };
  main.querySelectorAll('[data-line]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => {
      const id = /** @type {string} */ (b.dataset.line);
      if (!view.hiddenLines.delete(id)) view.hiddenLines.add(id);
      rerender();
    };
  });
  main.querySelectorAll('[data-reading]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => {
      const reading = all.find((r) => r.id === b.dataset.reading);
      if (reading) openReading(reading, rerender);
    };
  });

  // A link to a metric goes to its chart. The router scrolls to the top after rendering, so wait for that.
  if (followMetric) {
    requestAnimationFrame(() => document.getElementById('body-trend')?.scrollIntoView({ block: 'nearest' }));
  }
}
