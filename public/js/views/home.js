// @ts-check
// The home page (#/home): greeting, then each category as a card with today's figures or as a 12-month summary.
import * as Act from '../../shared/activity.js';
import * as I from '../../shared/insights.js';
import * as S from '../../shared/stats.js';
import { hideTooltip } from '../charts.js';
import { context, entries } from '../core/data.js';
import { longDate, todayKey } from '../core/dates.js';
import { esc, main } from '../core/dom.js';
import { saveHomeView } from '../core/prefs.js';
import { state } from '../core/state.js';
import { ico } from '../ui/icons.js';
import { connectionBannerHtml } from '../ui/sync-status.js';
import { ACTIVITY_HEATMAP_LEGEND, renderActivityHeatmap } from '../categories/move/heatmap.js';
import { SLEEP_HEATMAP_LEGEND, renderSleepHeatmap } from '../categories/sleep/heatmap.js';
import { scoreTrendTitle } from '../categories/sleep/metrics.js';
/** @typedef {import('../core/dom.js').DataElement} DataElement */

const TREND_META = {
  up: { icon: 'trendUp', label: 'Trending up' },
  down: { icon: 'trendDown', label: 'Trending down' },
  flat: { icon: 'trendFlat', label: 'Stable' },
};

// Add future categories (and their landing-page summaries) here as they are implemented.
const CATEGORIES = [
  {
    id: 'sleep',
    name: 'Sleep',
    icon: 'moon',
    route: '#/dashboard',
    metrics: () => {
      const ctx = context();
      const today = todayKey();
      const score = ctx.scores[today];
      const trend = S.recentScoreTrend(entries(), state.settings, today);
      return [
        { label: 'Score', value: score == null ? '—' : `${score}` },
        {
          label: '14-day avg',
          value: trend.average == null ? '—' : `${Math.round(trend.average)}`,
          trend: trend.direction
            ? {
                direction: trend.direction,
                title: scoreTrendTitle(trend, today),
              }
            : null,
        },
      ];
    },
    summary: {
      subtitle: 'Sleep score – last 12 months',
      legendHtml: SLEEP_HEATMAP_LEGEND,
      render: (container) => renderSleepHeatmap(container),
    },
  },
  {
    id: 'activity',
    name: 'Move',
    icon: 'activity',
    route: '#/move/overview',
    metrics: () => {
      const today = todayKey();
      const obj = Act.activityObjectives(state.settings);
      const todaySteps = Act.daySteps(entries(), today);
      const week = Act.weekSummary(entries(), S.weekStart(today), state.settings, today);
      const paceTrend =
        week.loggedDays > 0
          ? week.weeklyGoalMet || week.paceDelta >= 500
            ? {
                direction: 'up',
                title: week.weeklyGoalMet
                  ? `Weekly goal reached (${Act.formatSteps(week.totalSteps)} steps)`
                  : `${Act.formatSteps(week.paceDelta)} steps ahead of weekly pace`,
              }
            : week.paceDelta > -1500
              ? {
                  direction: 'flat',
                  title: `On pace (${week.activeDays}/${obj.activeDaysPerWeek} active days this week)`,
                }
              : null
          : null;
      return [
        { label: 'Today', value: todaySteps == null ? '—' : Act.formatSteps(todaySteps) },
        {
          label: 'This week',
          value: `${Act.formatCompactSteps(week.totalSteps)} / ${Act.formatCompactSteps(obj.weeklySteps)}`,
          trend: paceTrend,
        },
      ];
    },
    summary: {
      subtitle: 'Daily steps – last 12 months',
      legendHtml: ACTIVITY_HEATMAP_LEGEND,
      render: (container) => renderActivityHeatmap(container),
    },
  },
];

function categoryCard(cat) {
  const metrics = cat.metrics
    ? `<div class="cat-metrics">${cat
        .metrics()
        .map((m) => {
          const meta = m.trend && TREND_META[m.trend.direction];
          const tip = meta ? m.trend.title || meta.label : '';
          const arrow = meta
            ? `<span class="cat-trend cat-trend-${esc(m.trend.direction)}" title="${esc(tip)}" aria-label="${esc(tip)}">${ico(meta.icon)}</span>`
            : '';
          return `<div class="cat-metric"><span>${esc(m.label)}</span><b>${esc(m.value)}${arrow}</b></div>`;
        })
        .join('')}</div>`
    : '';
  return `<a href="${cat.route}" class="cat-card cat-${cat.id}" data-category="${cat.id}">
    <div class="cat-head">
      <span class="cat-icon">${ico(cat.icon)}</span>
      <h3>${esc(cat.name)}</h3>
    </div>
    ${metrics}
  </a>`;
}

function summaryCard(cat) {
  const hasSummary = Boolean(cat.summary?.render);
  return `<article class="card summary-card summary-${cat.id}" data-summary="${cat.id}">
    <a href="${cat.route}" class="summary-head">
      <div class="summary-title">
        <span class="summary-icon">${ico(cat.icon)}</span>
        <div class="summary-title-text">
          <h3>${esc(cat.name)}</h3>
          ${cat.summary?.subtitle ? `<span class="summary-sub">${esc(cat.summary.subtitle)}</span>` : ''}
        </div>
      </div>
      <span class="summary-open"><span>Open</span>${ico('chevronRight')}</span>
    </a>
    ${
      hasSummary
        ? `
    <div class="summary-body">
      ${cat.summary.legendHtml ? `<div class="summary-legend">${cat.summary.legendHtml}</div>` : ''}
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

  main.innerHTML = `
  ${connectionBannerHtml()}
  <section class="hero home-hero">
    <h1>${esc(greet)}</h1>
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
        ? `<div class="summary-stack">${CATEGORIES.map(summaryCard).join('')}</div>`
        : `<div class="category-grid">${CATEGORIES.map(categoryCard).join('')}</div>`
    }
  </section>`;

  main.querySelectorAll('[data-home-view]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = () => {
      const next = btn.dataset.homeView;
      if (next === state.homeView) return;
      saveHomeView(next);
      renderHome();
    };
  });

  if (isSummary) {
    for (const cat of CATEGORIES) {
      if (cat.summary?.render) {
        cat.summary.render(document.getElementById(`home-summary-${cat.id}`));
      }
    }
  }
}
