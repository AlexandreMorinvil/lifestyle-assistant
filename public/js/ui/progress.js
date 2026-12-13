// @ts-check
// Progress bars with optional day markers (spread apart when they overlap), used by Sleep and Move.
import { html } from '../core/dom.js';

/**
 * A dot on a progress bar. With `key` it stands for a day: it gets `data-day` and `data-metric` and can be focused.
 * @typedef {{ progress: number, color: string, key?: string, metric?: string, title?: string }} BarMarker
 */

/**
 * Positions the markers, nudging those that would overlap apart by a few pixels.
 * @param {BarMarker[]} markers
 */
function spreadMarkers(markers) {
  const items = markers.map((m, idx) => ({
    ...m,
    idx,
    pct: +(Math.max(0, Math.min(1, m.progress)) * 100).toFixed(1),
    dx: 0,
  }));
  const groups = new Map();
  for (const item of items) {
    const bucket = Math.round(item.pct * 2);
    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(item);
  }
  const step = 4;
  for (const group of groups.values()) {
    const n = group.length;
    if (n <= 1) continue;
    const pct = group[0].pct;
    group.forEach((item, i) => {
      if (pct >= 96) item.dx = -(n - 1 - i) * step;
      else if (pct <= 4) item.dx = i * step;
      else item.dx = (i - (n - 1) / 2) * step;
    });
  }
  return items;
}

/**
 * A horizontal progress bar, as HTML.
 * @param {number} p Progress from 0 to 1.
 * @param {string} [color] CSS colour of the filled part.
 * @param {BarMarker[]} [markers]
 * @returns {import('../core/dom.js').SafeHtml}
 */
export function progressBar(p, color = 'var(--accent)', markers = []) {
  const pct = +(Math.max(0, Math.min(1, p)) * 100).toFixed(1);
  if (!markers.length) {
    return html`<div class="bar"><div style="width:${pct}%;background:${color}"></div></div>`;
  }
  const dots = spreadMarkers(markers).map((m, i) => {
    const left = m.dx ? `calc(${m.pct}% + ${m.dx}px)` : `${m.pct}%`;
    const attrs = m.key
      ? html` data-day="${m.key}" data-metric="${m.metric || ''}" title="" tabindex="0" role="button" aria-label="${m.title || m.key}"`
      : m.title
        ? html` title="${m.title}"`
        : '';
    return html`<span class="bar-marker" style="left:${left};--marker-color:${m.color};z-index:${i + 1}"${attrs}></span>`;
  });
  return html`<div class="bar has-markers"><div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>${dots}</div>`;
}
