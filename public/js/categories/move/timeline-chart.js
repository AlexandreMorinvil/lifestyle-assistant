// @ts-check
// Move day activity timeline chart (1h / 15m / 1m) and detected walking intervals.
// Pure geometry (`prepareTimelineGeometry`, `niceYAxis`, `describeTimelineBin`) has zero DOM access so it can be
// unit-tested directly under Node.js. All DOM rendering uses escaped `html` templates + `setHtml()`.
import * as Act from '../../../shared/activity.js';
import {
  aggregateMinuteBins,
  evaluatePrecisionCoverage,
  extractWalkingBouts,
  formatActiveDuration,
  formatMinuteOfDay,
} from '../../../shared/pedometer-precision.js';
import { html, setHtml } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';

/** @import { HourlyRollup, MinuteBucket, MoveDayState, PrecisionDayRecord } from '../../../shared/types.js' */

const DAY_X_TICKS = Object.freeze([0, 6, 12, 18, 24]);

/** @type {ReadonlyArray<{ key: '60m' | '15m' | '1m', binSizeMin: number, label: string, fullLabel: string }>} */
export const TIMELINE_RESOLUTIONS = Object.freeze([
  { key: '60m', binSizeMin: 60, label: '1h', fullLabel: '1-hour intervals' },
  { key: '15m', binSizeMin: 15, label: '15m', fullLabel: '15-minute intervals' },
  { key: '1m', binSizeMin: 1, label: '1m', fullLabel: '1-minute detail' },
]);

/**
 * Computes human-friendly Y-axis bounds and ticks starting at 0.
 * @param {number} maxValue
 * @param {number} [tickCount]
 */
export function niceYAxis(maxValue, tickCount = 4) {
  const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 100;
  const roughStep = safeMax / Math.max(1, tickCount);
  const mag = 10 ** Math.floor(Math.log10(roughStep));
  const norm = roughStep / mag;
  let niceNorm = 10;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  const step = niceNorm * mag;
  const yMax = Math.max(step, Math.ceil(safeMax / step) * step);
  /** @type {number[]} */
  const ticks = [];
  for (let v = 0; v <= yMax + step * 1e-6; v += step) {
    ticks.push(Math.round(v));
  }
  return { yMin: 0, yMax, step, ticks };
}

/**
 * @param {number} v
 * @returns {string}
 */
function formatAxisSteps(v) {
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return String(Math.round(v));
}

/**
 * Computes an edge-clamped tooltip box positioned inside the plot area.
 * @param {{ anchorX: number, anchorY: number, titleText: string, valueText: string, plotLeft: number, plotRight: number, plotTop: number }} opts
 */
function clampTooltip({ anchorX, anchorY, titleText, valueText, plotLeft, plotRight, plotTop }) {
  const charLen = Math.max(String(titleText).length, String(valueText).length);
  const boxWidth = Math.max(108, Math.min(220, charLen * 7.2 + 24));
  const boxHeight = 40;
  const desiredLeft = anchorX - boxWidth / 2;
  const maxLeft = Math.max(plotLeft, plotRight - boxWidth);
  const left = Math.max(plotLeft, Math.min(maxLeft, desiredLeft));
  const top = Math.max(4, Math.min(plotTop + 96, anchorY - boxHeight - 10));
  return {
    x: left,
    y: top,
    width: boxWidth,
    height: boxHeight,
    textX: left + boxWidth / 2,
    titleText,
    valueText,
  };
}

/**
 * Formats a concise accessible description of a selected timeline bin.
 * @param {{ rangeLabel: string, steps: number, activeDurationMs: number } | null | undefined} bin
 * @returns {string}
 */
export function describeTimelineBin(bin) {
  if (!bin) return '';
  const stepText = `${Act.formatSteps(bin.steps)} ${bin.steps === 1 ? 'step' : 'steps'}`;
  if (bin.activeDurationMs > 0) {
    return `${bin.rangeLabel} · ${stepText} · ${formatActiveDuration(bin.activeDurationMs)} active`;
  }
  return `${bin.rangeLabel} · ${stepText}`;
}

/**
 * Pure geometry builder for the Move day activity timeline (`60m` = 24 bars, `15m` = 96 bars, `1m` = 1440 bars).
 * Zero DOM access so it can be verified directly in Node unit tests.
 *
 * @param {{
 *   buckets?: MinuteBucket[],
 *   hourly?: HourlyRollup | null,
 *   resolution?: '60m' | '15m' | '1m',
 *   maxMinute?: number,
 *   width?: number,
 *   height?: number,
 *   selectedIndex?: number | null,
 * }} [options]
 */
export function prepareTimelineGeometry({
  buckets = [],
  hourly = null,
  resolution = '60m',
  maxMinute = 1440,
  width = 640,
  height = 200,
  selectedIndex = null,
} = {}) {
  const binSizeMin = resolution === '1m' ? 1 : resolution === '15m' ? 15 : 60;
  const safeRes = binSizeMin === 1 ? '1m' : binSizeMin === 15 ? '15m' : '60m';
  const safeWidth = Math.max(280, Math.round(Number(width) || 640));
  const safeHeight = Math.max(160, Math.round(Number(height) || 200));
  const pad = { l: 44, r: 14, t: 46, b: 28 };
  const plotW = Math.max(100, safeWidth - pad.l - pad.r);
  const plotH = Math.max(70, safeHeight - pad.t - pad.b);
  const baselineY = pad.t + plotH;

  const rawBins = aggregateMinuteBins(buckets, binSizeMin, { cumulative: false, hourly });
  const rawMaxMin = Number(maxMinute);
  const safeMaxMin = Math.max(0, Math.min(1440, Number.isFinite(rawMaxMin) ? rawMaxMin : 1440));
  const n = rawBins.length;

  let maxVal = 0;
  for (const b of rawBins) {
    const isFuture = b.startMinute >= safeMaxMin && b.steps === 0;
    if (!isFuture && b.steps > maxVal) maxVal = b.steps;
  }

  const defaultMax = binSizeMin === 1 ? 100 : binSizeMin === 15 ? 500 : 1000;
  const yScale = niceYAxis(maxVal > 0 ? maxVal : defaultMax, 4);
  const yAt = (val) => pad.t + (1 - Math.max(0, Math.min(yScale.yMax, val)) / yScale.yMax) * plotH;

  const slotW = plotW / n;
  const barGap = binSizeMin === 1 ? 0 : binSizeMin === 15 ? Math.min(1.6, slotW * 0.2) : Math.min(6, slotW * 0.24);
  const barWidth = Math.max(0.8, slotW - barGap);

  const bins = rawBins.map((b, idx) => {
    const isFuture = b.startMinute >= safeMaxMin && b.steps === 0;
    const selectable = !isFuture;
    const x = pad.l + idx * slotW + barGap / 2;
    const y = yAt(b.steps);
    const h = b.steps > 0 ? Math.max(2, baselineY - y) : 0;
    const rangeLabel =
      binSizeMin === 1
        ? formatMinuteOfDay(b.startMinute)
        : `${formatMinuteOfDay(b.startMinute)}–${formatMinuteOfDay(b.endMinute)}`;
    return {
      index: idx,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      steps: b.steps,
      activeDurationMs: b.activeDurationMs,
      isFuture,
      selectable,
      x,
      centerX: pad.l + (idx + 0.5) * slotW,
      y: baselineY - h,
      width: barWidth,
      height: h,
      rangeLabel,
    };
  });

  const xTicks = DAY_X_TICKS.map((h) => ({
    hour: h,
    x: pad.l + (h / 24) * plotW,
    label: `${String(h).padStart(2, '0')}:00`,
  }));

  const yTicks = yScale.ticks.map((v) => ({
    value: v,
    y: yAt(v),
    label: formatAxisSteps(v),
  }));

  /** @type {ReturnType<typeof clampTooltip> | null} */
  let tooltip = null;
  /** @type {number | null} */
  let validSelectedIndex = null;
  if (
    selectedIndex != null &&
    Number.isInteger(selectedIndex) &&
    selectedIndex >= 0 &&
    selectedIndex < bins.length &&
    bins[selectedIndex].selectable
  ) {
    validSelectedIndex = selectedIndex;
    const sel = bins[selectedIndex];
    const durSuffix = sel.activeDurationMs > 0 ? ` · ${formatActiveDuration(sel.activeDurationMs)}` : '';
    tooltip = clampTooltip({
      anchorX: sel.centerX,
      anchorY: sel.height > 0 ? sel.y : baselineY - 8,
      titleText: sel.rangeLabel,
      valueText: `${Act.formatSteps(sel.steps)} steps${durSuffix}`,
      plotLeft: pad.l,
      plotRight: safeWidth - pad.r,
      plotTop: pad.t,
    });
  }

  return {
    resolution: safeRes,
    binSizeMin,
    width: safeWidth,
    height: safeHeight,
    pad,
    plotW,
    plotH,
    baselineY,
    slotW,
    yScale,
    yTicks,
    xTicks,
    bins,
    selectedIndex: validSelectedIndex,
    selectedBin: validSelectedIndex != null ? bins[validSelectedIndex] : null,
    tooltip,
  };
}

/**
 * Renders the escaped SVG markup for a prepared timeline geometry.
 * @param {ReturnType<typeof prepareTimelineGeometry>} geom
 * @param {{ ariaLabel: string }} options
 */
export function timelineSvgHtml(geom, { ariaLabel }) {
  const rx = geom.binSizeMin === 1 ? 0 : geom.binSizeMin === 15 ? 1.5 : 3;
  // For 1-minute resolution (1440 bins), emit only non-zero bars plus interactive 15-minute hit columns
  // (or exact bar click via pointer coordinate) so the SVG DOM stays crisp and fast on mobile WebViews.
  const barsToRender = geom.binSizeMin === 1 ? geom.bins.filter((b) => b.steps > 0) : geom.bins;

  return html`<svg
    viewBox="0 0 ${geom.width} ${geom.height}"
    width="100%"
    height="${geom.height}"
    class="move-tl-svg"
    role="img"
    aria-label="${ariaLabel}"
    data-plot-left="${geom.pad.l}"
    data-plot-width="${geom.plotW}"
    data-bin-count="${geom.bins.length}"
  >
    ${geom.yTicks.map(
      (tick) => html`
        <line
          x1="${geom.pad.l}"
          x2="${geom.width - geom.pad.r}"
          y1="${tick.y.toFixed(1)}"
          y2="${tick.y.toFixed(1)}"
          class="${tick.value === 0 ? 'move-tl-axis-line' : 'move-tl-grid'}"
        />
        <text x="${geom.pad.l - 8}" y="${(tick.y + 4).toFixed(1)}" text-anchor="end" class="move-tl-axis-text">
          ${tick.label}
        </text>
      `,
    )}
    ${geom.xTicks.map((tick) => {
      const anchor = tick.hour === 0 ? 'start' : tick.hour === 24 ? 'end' : 'middle';
      return html`
        <line
          x1="${tick.x.toFixed(1)}"
          x2="${tick.x.toFixed(1)}"
          y1="${geom.pad.t}"
          y2="${geom.baselineY}"
          class="move-tl-grid move-tl-grid-v"
        />
        <text x="${tick.x.toFixed(1)}" y="${geom.height - 6}" text-anchor="${anchor}" class="move-tl-axis-text">
          ${tick.label}
        </text>
      `;
    })}
    ${
      geom.selectedBin
        ? html`<line
            x1="${geom.selectedBin.centerX.toFixed(1)}"
            x2="${geom.selectedBin.centerX.toFixed(1)}"
            y1="${geom.pad.t}"
            y2="${geom.baselineY}"
            class="move-tl-guide"
          />`
        : ''
    }
    ${barsToRender.map((bar) => {
      const isSelected = bar.index === geom.selectedIndex;
      const barH = bar.height > 0 ? bar.height : bar.isFuture ? 0 : 1.5;
      if (barH <= 0) return '';
      const barY = geom.baselineY - barH;
      const cls = [
        'move-tl-bar',
        bar.steps > 0 ? 'has-steps' : 'is-zero',
        isSelected ? 'is-selected' : '',
        bar.isFuture ? 'is-future' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return html`<rect
        x="${bar.x.toFixed(2)}"
        y="${barY.toFixed(2)}"
        width="${Math.max(1, bar.width).toFixed(2)}"
        height="${barH.toFixed(2)}"
        rx="${rx}"
        class="${cls}"
        data-timeline-bar="${bar.index}"
      />`;
    })}
    ${
      geom.binSizeMin !== 1
        ? geom.bins.map(
            (bar) => html`<rect
              x="${(geom.pad.l + bar.index * geom.slotW).toFixed(2)}"
              y="${geom.pad.t}"
              width="${geom.slotW.toFixed(2)}"
              height="${geom.plotH}"
              class="move-tl-hit${bar.selectable ? '' : ' is-disabled'}"
              data-timeline-bin="${bar.index}"
            />`,
          )
        : html`<rect
            x="${geom.pad.l}"
            y="${geom.pad.t}"
            width="${geom.plotW}"
            height="${geom.plotH}"
            class="move-tl-hit"
            data-timeline-scrub="1"
          />`
    }
    ${
      geom.tooltip
        ? html`<g class="move-tl-tooltip" pointer-events="none">
            <rect
              x="${geom.tooltip.x.toFixed(1)}"
              y="${geom.tooltip.y.toFixed(1)}"
              width="${geom.tooltip.width.toFixed(1)}"
              height="${geom.tooltip.height.toFixed(1)}"
              rx="8"
              class="move-tl-tt-bg"
            />
            <text
              x="${geom.tooltip.textX.toFixed(1)}"
              y="${(geom.tooltip.y + 15).toFixed(1)}"
              text-anchor="middle"
              class="move-tl-tt-title"
            >
              ${geom.tooltip.titleText}
            </text>
            <text
              x="${geom.tooltip.textX.toFixed(1)}"
              y="${(geom.tooltip.y + 31).toFixed(1)}"
              text-anchor="middle"
              class="move-tl-tt-val"
            >
              ${geom.tooltip.valueText}
            </text>
          </g>`
        : ''
    }
  </svg>`;
}

/**
 * Renders the full interactive timeline panel (resolution tabs, SVG chart, accessible selected-interval readout,
 * adjustment/coverage notes, and detected walking intervals) into `container`.
 *
 * @param {HTMLElement} container
 * @param {{
 *   dateKey: string,
 *   precision: PrecisionDayRecord,
 *   moveDay?: MoveDayState | null,
 *   shownSteps?: number | null,
 *   isToday?: boolean,
 *   resolution?: '60m' | '15m' | '1m',
 *   selectedIndex?: number | null,
 *   boutsOpen?: boolean,
 *   offlineStale?: boolean,
 *   onStateChange?: (next: { resolution: '60m' | '15m' | '1m', selectedIndex: number | null, boutsOpen: boolean }) => void,
 * }} options
 */
export function renderTimelinePanel(
  container,
  {
    dateKey,
    precision,
    moveDay = null,
    shownSteps = null,
    isToday = false,
    resolution = '60m',
    selectedIndex = null,
    boutsOpen = false,
    offlineStale = false,
    onStateChange = undefined,
  },
) {
  const diag = evaluatePrecisionCoverage(precision, moveDay);
  const canSubHour = diag.hasMinuteDetail;
  const activeRes = canSubHour ? resolution : '60m';

  const now = new Date();
  const maxMinute = isToday ? Math.min(1440, now.getHours() * 60 + now.getMinutes() + 1) : 1440;
  const width = Math.max(300, Math.round(container.clientWidth || 640));

  const geom = prepareTimelineGeometry({
    buckets: precision.buckets,
    hourly: precision.hourly,
    resolution: activeRes,
    maxMinute,
    width,
    height: 204,
    selectedIndex,
  });

  const bouts = diag.hasMinuteDetail ? extractWalkingBouts(precision.buckets) : [];
  const boutsBodyId = `move-bouts-body-${dateKey}`;
  const boutsOverflow = bouts.length > 5;
  const prevBoutsEl = /** @type {HTMLElement | null} */ (container.querySelector('.move-bouts'));
  const prevBoutsList = /** @type {HTMLElement | null} */ (container.querySelector('.move-bouts-list'));
  const prevBoutsScrollTop =
    boutsOpen && prevBoutsEl?.dataset.dateKey === dateKey && prevBoutsList ? prevBoutsList.scrollTop : 0;
  const selectedDesc = geom.selectedBin ? describeTimelineBin(geom.selectedBin) : '';
  const adj = diag.adjustment;
  const adjSign = adj > 0 ? '+' : '−';
  const resMeta = TIMELINE_RESOLUTIONS.find((r) => r.key === activeRes) || TIMELINE_RESOLUTIONS[0];
  const ariaLabel = `Measured step timeline for ${dateKey} at ${resMeta.fullLabel}`;

  setHtml(
    container,
    html`
      <div class="move-tl-bar-head">
        <div class="move-tl-meta">
          <span class="pill pill-act-calm" data-testid="move-timeline-measured">
            ${ico('footprints')} ${Act.formatSteps(diag.measuredSteps)} measured
          </span>
          ${
            diag.totalActiveDurationMs > 0
              ? html`<span class="pill pill-act-calm" data-testid="move-timeline-active-time">
                  ${ico('clock')} ${formatActiveDuration(diag.totalActiveDurationMs)} active
                </span>`
              : ''
          }
          ${offlineStale ? html`<span class="pill pill-act-warn">Cached offline</span>` : ''}
        </div>
        <div class="move-tl-res-group" role="group" aria-label="Timeline resolution">
          ${TIMELINE_RESOLUTIONS.map((r) => {
            const disabled = r.key !== '60m' && !canSubHour;
            const active = activeRes === r.key;
            return html`<button
              type="button"
              class="btn btn-sm move-tl-res-btn${active ? ' is-active' : ''}"
              data-tl-res="${r.key}"
              aria-pressed="${active}"
              title="${disabled ? `${r.fullLabel} unavailable (hourly data only)` : r.fullLabel}"
              ${disabled ? 'disabled' : ''}
            >
              ${r.label}
            </button>`;
          })}
        </div>
      </div>

      <div
        class="move-tl-chart-wrap"
        tabindex="0"
        role="group"
        aria-label="${ariaLabel}. Use left and right arrow keys to inspect intervals."
        data-testid="move-timeline-chart"
      >
        ${timelineSvgHtml(geom, { ariaLabel })}
      </div>

      <div class="move-tl-readout small" role="status" aria-live="polite" data-testid="move-timeline-readout">
        ${
          selectedDesc
            ? html`<strong>${selectedDesc}</strong>`
            : html`<span class="muted">Tap a bar or use arrow keys to inspect steps and active time.</span>`
        }
      </div>

      ${
        adj !== 0
          ? html`<p class="move-tl-note small" data-testid="move-timeline-adjustment">
              Measured <b>${Act.formatSteps(diag.measuredSteps)}</b> steps · Manual adjustment
              <b>${adjSign}${Act.formatSteps(Math.abs(adj))}</b>${
                shownSteps != null ? html` · Shown total <b>${Act.formatSteps(shownSteps)}</b>` : ''
              }. Raw timeline bars stay unedited.
            </p>`
          : ''
      }
      ${
        diag.hasUncoveredGap
          ? html`<p class="move-tl-note move-tl-note-warn small" data-testid="move-timeline-coverage">
              ${
                diag.uncoveredSteps > 0
                  ? `Partial tracking coverage — ${Act.formatSteps(diag.uncoveredSteps)} measured steps have no per-minute breakdown; uncovered periods are left blank.`
                  : 'Partial tracking coverage for this day — paused or uncovered periods are left blank.'
              }
            </p>`
          : ''
      }
      ${
        bouts.length > 0
          ? html`<div
              class="move-bouts${boutsOpen ? '' : ' is-collapsed'}"
              data-testid="move-detected-intervals"
              data-date-key="${dateKey}"
            >
              <button
                type="button"
                class="move-bouts-toggle"
                aria-expanded="${boutsOpen}"
                aria-controls="${boutsBodyId}"
                data-testid="move-detected-intervals-toggle"
              >
                <span class="move-bouts-title">
                  Detected walking intervals
                  <span class="move-bouts-count">${bouts.length}</span>
                </span>
                <span class="move-bouts-chevron" aria-hidden="true">${ico('chevronDown')}</span>
              </button>
              <div
                id="${boutsBodyId}"
                class="move-bouts-body"
                data-testid="move-detected-intervals-body"
                ${boutsOpen ? '' : 'hidden'}
              >
                <ul
                  class="move-bouts-list${boutsOverflow ? ' has-overflow' : ''}"
                  data-testid="move-detected-intervals-list"
                >
                  ${bouts.map((b) => {
                    const range = `${formatMinuteOfDay(b.startMinute)}–${formatMinuteOfDay(b.endMinute + 1)}`;
                    const durText =
                      b.durationMs > 0
                        ? formatActiveDuration(b.durationMs)
                        : `${Math.max(1, b.endMinute - b.startMinute + 1)} min`;
                    return html`<li>
                      <button
                        type="button"
                        class="move-bout-row"
                        data-bout-minute="${b.startMinute}"
                        title="Highlight ${range} on timeline"
                      >
                        <span class="move-bout-time">${range}</span>
                        <span class="move-bout-stats">
                          <b>${Act.formatSteps(b.steps)} steps</b>
                          <span class="small muted">· ${durText}</span>
                        </span>
                      </button>
                    </li>`;
                  })}
                </ul>
              </div>
            </div>`
          : ''
      }
    `,
  );

  let isBoutsOpen = Boolean(boutsOpen);
  const boutsEl = /** @type {HTMLElement | null} */ (container.querySelector('.move-bouts'));
  const boutsToggle = /** @type {HTMLButtonElement | null} */ (container.querySelector('.move-bouts-toggle'));
  const boutsBody = /** @type {HTMLElement | null} */ (container.querySelector('.move-bouts-body'));
  const boutsList = /** @type {HTMLElement | null} */ (container.querySelector('.move-bouts-list'));
  if (isBoutsOpen && prevBoutsScrollTop > 0 && boutsList) {
    boutsList.scrollTop = prevBoutsScrollTop;
  }

  const rerender = (nextRes, nextSel) => {
    onStateChange?.({ resolution: nextRes, selectedIndex: nextSel, boutsOpen: isBoutsOpen });
    renderTimelinePanel(container, {
      dateKey,
      precision,
      moveDay,
      shownSteps,
      isToday,
      resolution: nextRes,
      selectedIndex: nextSel,
      boutsOpen: isBoutsOpen,
      offlineStale,
      onStateChange,
    });
  };

  if (boutsEl && boutsToggle && boutsBody) {
    boutsToggle.onclick = () => {
      isBoutsOpen = !isBoutsOpen;
      boutsEl.classList.toggle('is-collapsed', !isBoutsOpen);
      boutsBody.hidden = !isBoutsOpen;
      boutsToggle.setAttribute('aria-expanded', String(isBoutsOpen));
      onStateChange?.({ resolution: activeRes, selectedIndex: geom.selectedIndex, boutsOpen: isBoutsOpen });
    };
  }

  container.querySelectorAll('[data-tl-res]').forEach((el) => {
    const btn = /** @type {HTMLButtonElement} */ (el);
    btn.onclick = () => {
      const nextRes = /** @type {'60m' | '15m' | '1m'} */ (btn.dataset.tlRes || '60m');
      if (nextRes === activeRes || btn.disabled) return;
      rerender(nextRes, null);
    };
  });

  if (geom.binSizeMin !== 1) {
    container.querySelectorAll('[data-timeline-bin]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(/** @type {SVGElement} */ (el).dataset.timelineBin);
        if (!Number.isInteger(idx) || !geom.bins[idx]?.selectable) return;
        rerender(activeRes, geom.selectedIndex === idx ? null : idx);
      });
    });
  } else {
    const scrub = container.querySelector('[data-timeline-scrub]');
    if (scrub) {
      scrub.addEventListener('click', (ev) => {
        const svg = container.querySelector('svg');
        if (!svg) return;
        const rect = svg.getBoundingClientRect();
        if (!rect.width) return;
        const mouseEv = /** @type {MouseEvent} */ (ev);
        const relX = ((mouseEv.clientX - rect.left) / rect.width) * geom.width;
        const frac = Math.max(0, Math.min(0.99999, (relX - geom.pad.l) / geom.plotW));
        const rawIdx = Math.floor(frac * geom.bins.length);
        // Snap to nearest active minute within ±5 minutes when clicking near a spike
        let chosen = rawIdx;
        if (geom.bins[rawIdx]?.steps === 0) {
          let bestDist = 6;
          for (let d = -5; d <= 5; d += 1) {
            const probe = rawIdx + d;
            if (probe >= 0 && probe < geom.bins.length && geom.bins[probe].steps > 0 && Math.abs(d) < bestDist) {
              bestDist = Math.abs(d);
              chosen = probe;
            }
          }
        }
        if (geom.bins[chosen]?.selectable) {
          rerender(activeRes, geom.selectedIndex === chosen ? null : chosen);
        }
      });
    }
  }

  const chartWrap = /** @type {HTMLElement | null} */ (container.querySelector('.move-tl-chart-wrap'));
  if (chartWrap) {
    chartWrap.onkeydown = (ev) => {
      const selectableIndices = geom.bins.filter((b) => b.selectable).map((b) => b.index);
      if (!selectableIndices.length) return;
      const nonZeroIndices = geom.bins.filter((b) => b.selectable && b.steps > 0).map((b) => b.index);
      const navList = geom.binSizeMin === 1 && nonZeroIndices.length ? nonZeroIndices : selectableIndices;
      const curPos = geom.selectedIndex != null ? navList.indexOf(geom.selectedIndex) : -1;

      if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        const nextIdx = curPos < 0 ? navList[0] : navList[Math.min(navList.length - 1, curPos + 1)];
        rerender(activeRes, nextIdx);
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const nextIdx = curPos < 0 ? navList[navList.length - 1] : navList[Math.max(0, curPos - 1)];
        rerender(activeRes, nextIdx);
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        rerender(activeRes, navList[0]);
      } else if (ev.key === 'End') {
        ev.preventDefault();
        rerender(activeRes, navList[navList.length - 1]);
      } else if (ev.key === 'Escape' && geom.selectedIndex != null) {
        ev.preventDefault();
        rerender(activeRes, null);
      }
    };
  }

  container.querySelectorAll('[data-bout-minute]').forEach((el) => {
    const btn = /** @type {HTMLButtonElement} */ (el);
    btn.onclick = () => {
      const minute = Number(btn.dataset.boutMinute);
      if (!Number.isInteger(minute)) return;
      const binIdx = Math.floor(minute / geom.binSizeMin);
      if (geom.bins[binIdx]?.selectable) {
        rerender(activeRes, binIdx);
      }
    };
  });
}
