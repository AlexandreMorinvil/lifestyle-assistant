// @ts-check
// Shared modal behaviour: the page scroll lock while an overlay is open, and the expanded chart dialog.
import { hideTooltip } from '../charts.js';
import { shortDate } from '../core/dates.js';
import { html, raw, setHtml } from '../core/dom.js';
import { state } from '../core/state.js';
import { segmentedControl } from './forms.js';
import { ico } from './icons.js';

/** @typedef {import('../core/dom.js').DataElement} DataElement */
/** @typedef {import('../core/dom.js').Markup} Markup */

/**
 * A chart that can be drawn in its card or expanded into the chart dialog.
 * @typedef {object} ExpandableChart
 * @property {Markup} title For now, a string is trusted HTML.
 * @property {string} label Plain text, for labels.
 * @property {'time' | 'heatmap'} kind
 * @property {{ name: string, color: string, line?: boolean, dashed?: boolean }[]} [legend]
 * @property {Markup} [legendHtml] Used instead of `legend`. For now, a string is trusted HTML.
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

  const legendHtml = chart.legendHtml
    ? raw(chart.legendHtml)
    : chart.legend?.length
      ? chart.legend.map(
          (item) =>
            html`<span class="chart-legend-item">${
              item.line
                ? html`<span class="chart-legend-line${item.dashed ? ' is-dashed' : ''}" style="color:${item.color}"></span>`
                : html`<span class="chart-legend-swatch" style="background:${item.color}"></span>`
            }${item.name}</span>`,
        )
      : '';

  const metricsHtml = chart.metrics?.length
    ? segmentedControl({
        options: chart.metrics.map((m) => [m.id, m.label]),
        active: chart.activeMetric,
        dataAttr: 'modal-metric',
        className: 'weekly-metric-pills chart-modal-metrics',
        tabsLabel: 'Weekly metric',
      })
    : '';

  setHtml(
    modal,
    html`
    <div class="chart-modal-panel">
      <div class="chart-modal-head">
        <div class="chart-modal-title">
          <h2>${raw(chart.title)}</h2>
          <span class="muted small">${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))}</span>
        </div>
        <button type="button" class="btn btn-sm" id="chart-modal-close" aria-label="Close expanded graph">${ico('x')} <span>Close</span></button>
      </div>
      <div class="chart-modal-bar">
        ${segmentedControl({ options: ranges, active: activeRange })}
        ${legendHtml ? html`<div class="chart-modal-legend">${legendHtml}</div>` : ''}
      </div>
      ${metricsHtml}
      <div class="chart-modal-body${chart.kind === 'heatmap' ? ' is-heatmap' : ''}">
        <div class="chart-modal-canvas" id="chart-modal-canvas"></div>
      </div>
    </div>`,
  );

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
