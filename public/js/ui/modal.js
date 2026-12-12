// @ts-check
// Shared modal behaviour: the page scroll lock while an overlay is open, and the expanded chart dialog.
import { hideTooltip } from '../charts.js';
import { shortDate } from '../core/dates.js';
import { esc } from '../core/dom.js';
import { state } from '../core/state.js';
import { ico } from './icons.js';

/** @typedef {import('../core/dom.js').DataElement} DataElement */

/**
 * A chart that can be drawn in its card or expanded into the chart dialog.
 * @typedef {object} ExpandableChart
 * @property {string} title Trusted HTML.
 * @property {string} label Plain text, for labels.
 * @property {'time' | 'heatmap'} kind
 * @property {{ name: string, color: string, line?: boolean, dashed?: boolean }[]} [legend]
 * @property {string} [legendHtml] Trusted HTML, used instead of `legend`.
 * @property {{ id: string, label: string }[]} [metrics] Metric buttons shown in the dialog.
 * @property {string} [activeMetric]
 * @property {(id: string) => void} [onMetricSelect]
 * @property {(el: HTMLElement, height: number, options: { expanded: boolean }) => void} render
 */

export function syncModalScrollLock() {
  document.body.classList.toggle(
    'modal-open',
    Boolean(state.expandedChart || state.activeStampModal || state.sidebarOpen),
  );
}

export function closeChartModal() {
  hideTooltip();
  state.expandedChart = null;
  document.getElementById('chart-modal')?.remove();
  syncModalScrollLock();
}

/**
 * Opens a chart in the full-page dialog, with range buttons and, for some charts, metric buttons.
 * @param {ExpandableChart} chart
 * @param {object} options
 * @param {string[]} options.keys Date keys of the period shown.
 * @param {[string, string][]} options.ranges `[value, label]` of each range button.
 * @param {string} options.activeRange
 * @param {(range: string) => void} options.onRangeSelect Called with the range picked in the dialog. Callers
 *   re-render their page, which opens the dialog again because `state.expandedChart` is still set.
 */
export function openChartModal(chart, { keys, ranges, activeRange, onRangeSelect }) {
  hideTooltip();
  let modal = document.getElementById('chart-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'chart-modal';
    modal.className = 'chart-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
  }
  modal.setAttribute('aria-label', chart.label);
  document.body.classList.add('modal-open');

  const legendHtml =
    chart.legendHtml ||
    (chart.legend
      ? chart.legend
          .map(
            (item) =>
              `<span class="chart-legend-item">${
                item.line
                  ? `<span class="chart-legend-line${item.dashed ? ' is-dashed' : ''}" style="color:${item.color}"></span>`
                  : `<span class="chart-legend-swatch" style="background:${item.color}"></span>`
              }${esc(item.name)}</span>`,
          )
          .join('')
      : '');

  const metricsHtml = chart.metrics?.length
    ? `<div class="seg ranges weekly-metric-pills chart-modal-metrics" role="tablist" aria-label="Weekly metric">${chart.metrics.map((m) => `<button type="button" role="tab" aria-selected="${chart.activeMetric === m.id}" class="${chart.activeMetric === m.id ? 'active' : ''}" data-modal-metric="${m.id}">${esc(m.label)}</button>`).join('')}</div>`
    : '';

  modal.innerHTML = `
    <div class="chart-modal-panel">
      <div class="chart-modal-head">
        <div class="chart-modal-title">
          <h2>${chart.title}</h2>
          <span class="muted small">${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))}</span>
        </div>
        <button type="button" class="btn btn-sm" id="chart-modal-close" aria-label="Close expanded graph">${ico('x')} <span>Close</span></button>
      </div>
      <div class="chart-modal-bar">
        <div class="seg ranges">${ranges.map(([v, l]) => `<button type="button" class="${activeRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
        ${legendHtml ? `<div class="chart-modal-legend">${legendHtml}</div>` : ''}
      </div>
      ${metricsHtml}
      <div class="chart-modal-body${chart.kind === 'heatmap' ? ' is-heatmap' : ''}">
        <div class="chart-modal-canvas" id="chart-modal-canvas"></div>
      </div>
    </div>`;

  modal.onclick = (ev) => {
    if (ev.target === modal) closeChartModal();
  };
  /** @type {HTMLElement} */ (document.getElementById('chart-modal-close')).onclick = closeChartModal;
  modal.querySelectorAll('.ranges button[data-r]').forEach((/** @type {DataElement} */ b) => {
    b.onclick = () => onRangeSelect(b.dataset.r);
  });
  if (chart.onMetricSelect) {
    modal.querySelectorAll('[data-modal-metric]').forEach((/** @type {DataElement} */ b) => {
      b.onclick = () => /** @type {(id: string) => void} */ (chart.onMetricSelect)(b.dataset.modalMetric);
    });
  }

  const body = /** @type {HTMLElement} */ (modal.querySelector('.chart-modal-body'));
  const canvas = /** @type {HTMLElement} */ (document.getElementById('chart-modal-canvas'));
  const h = Math.max(300, Math.floor(body.clientHeight));
  chart.render(canvas, h, { expanded: true });
}
