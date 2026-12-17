// @ts-check
// The home page (#/home): greeting, then each registered category as a card or 12-month summary.
import * as I from '../../shared/insights.js';
import { hideTooltip } from '../charts.js';
import { longDate, todayKey } from '../core/dates.js';
import { html, main, setHtml } from '../core/dom.js';
import { saveHomeView } from '../core/prefs.js';
import { state } from '../core/state.js';
import { ico } from '../ui/icons.js';
import { connectionBannerHtml } from '../ui/sync-status.js';
import { categories, defaultCategoryHash } from '../categories/registry.js';
/** @typedef {import('../core/dom.js').DataElement} DataElement */
/** @typedef {import('../../shared/types.js').CategoryDefinition} CategoryDefinition */

const TREND_META = {
  up: { icon: 'trendUp', label: 'Trending up' },
  down: { icon: 'trendDown', label: 'Trending down' },
  flat: { icon: 'trendFlat', label: 'Stable' },
};

/** @param {CategoryDefinition} cat */
function categoryCard(cat) {
  const href = defaultCategoryHash(cat);
  const bg = cat.theme.cardBg;
  const status = cat.homeCard?.status?.() || null;
  const metrics = cat.homeCard?.metrics
    ? html`<div class="cat-metrics">${cat.homeCard.metrics().map((m) => {
        const trend = m.trend;
        const meta = trend && TREND_META[trend.direction];
        const tip = meta && trend ? trend.title || meta.label : '';
        const arrow =
          meta && trend
            ? html`<span class="cat-trend cat-trend-${trend.direction}" title="${tip}" aria-label="${tip}">${ico(meta.icon)}</span>`
            : '';
        return html`<div class="cat-metric"><span>${m.label}</span><b>${m.value}${arrow}</b></div>`;
      })}</div>`
    : '';
  return html`<a
    href="${href}"
    class="cat-card ${cat.theme.className}${bg ? ' cat-themed' : ''}"
    data-category="${cat.id}"
    style="${bg ? `--cat-bg: ${bg}` : ''}"
  >
    <div class="cat-head">
      <span class="cat-icon">${ico(cat.icon)}</span>
      <div class="cat-head-text">
        <h3>${cat.name}</h3>
        ${status ? html`<span class="cat-status cat-status-${status.tone || 'muted'}" data-cat-status="${cat.id}">${status.text}</span>` : ''}
      </div>
    </div>
    ${metrics}
  </a>`;
}

/** @param {CategoryDefinition} cat */
function summaryCard(cat) {
  const href = defaultCategoryHash(cat);
  const bg = cat.theme.cardBg;
  const summary = cat.homeCard?.summary;
  const hasSummary = Boolean(summary?.render);
  return html`<article
    class="card summary-card summary-${cat.id}${bg ? ' cat-themed' : ''}"
    data-summary="${cat.id}"
    style="${bg ? `--cat-bg: ${bg}` : ''}"
  >
    <a href="${href}" class="summary-head">
      <div class="summary-title">
        <span class="summary-icon">${ico(cat.icon)}</span>
        <div class="summary-title-text">
          <h3>${cat.name}</h3>
          ${summary?.subtitle ? html`<span class="summary-sub">${summary.subtitle}</span>` : ''}
        </div>
      </div>
      <span class="summary-open"><span>Open</span>${ico('chevronRight')}</span>
    </a>
    ${
      hasSummary && summary
        ? html`
    <div class="summary-content">
      ${summary.legendHtml ? html`<div class="summary-legend">${summary.legendHtml}</div>` : ''}
      <div id="home-summary-${cat.id}" class="scroll-x"></div>
    </div>`
        : ''
    }
  </article>`;
}

export function renderHome() {
  hideTooltip();
  const today = todayKey();
  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = I.homeGreeting(hour, name);
  const isSummary = state.homeView === 'summary';

  setHtml(
    main,
    html`
  ${connectionBannerHtml()}
  <section class="hero home-hero">
    <h1>${greet}</h1>
    <p class="muted">${longDate(today)}</p>
  </section>

  <section>
    <div class="section-head home-section-head">
      <h2>${isSummary ? 'Summary' : 'Categories'}</h2>
      <div class="seg ranges home-view-toggle" role="tablist" aria-label="Landing page view">
        <button type="button" role="tab" aria-selected="${!isSummary}" class="${!isSummary ? 'active' : ''}" data-home-view="categories">Categories</button>
        <button type="button" role="tab" aria-selected="${isSummary}" class="${isSummary ? 'active' : ''}" data-home-view="summary">Summary</button>
      </div>
    </div>
    ${
      isSummary
        ? html`<div class="summary-stack">${categories.map(summaryCard)}</div>`
        : html`<div class="category-grid">${categories.map(categoryCard)}</div>`
    }
  </section>`,
  );

  main.querySelectorAll('[data-home-view]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = () => {
      const next = btn.dataset.homeView;
      if (next === state.homeView) return;
      saveHomeView(next);
      renderHome();
    };
  });

  if (isSummary) {
    for (const cat of categories) {
      if (cat.homeCard?.summary?.render) {
        cat.homeCard.summary.render(document.getElementById(`home-summary-${cat.id}`));
      }
    }
  }
}
