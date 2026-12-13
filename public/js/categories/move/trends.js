// @ts-check
// Move calendar and trends (#/move/trends): the month calendar, weekly and daily step charts, and records.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { movingAverage, timeChart } from '../../charts.js';
import { activityLoggedKeys, activityOverviewHash, entries } from '../../core/data.js';
import { shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { openChartModal } from '../../ui/modal.js';
import { ACTIVITY_HEATMAP_LEGEND } from './heatmap.js';
import { ACTIVITY_TREND_RANGES, DOW_SHORT, activityLevelColor } from './metrics.js';

/** @typedef {import('../../core/dom.js').DataElement} DataElement */
/** @typedef {import('../../ui/modal.js').ExpandableChart} ExpandableChart */

/**
 * The small ring of one calendar day: its share of the daily goal, coloured by activity level.
 * @param {number} progress 0..1 of the daily goal.
 * @param {number | null} level Activity level 0..4, or null when the day is not logged (no ring).
 * @param {number} dayNum Day of the month, shown inside.
 */
function miniStepRing(progress, level, dayNum) {
  const size = 34;
  const stroke = 3.2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress || 0));
  const color = level == null ? 'transparent' : activityLevelColor(level);
  return `<span class="act-cal-ring-wrap">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg" fill="none"/>
      ${level != null ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" fill="none" stroke="${color}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0.05, p))}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}
    </svg>
    <span class="act-cal-day-num">${dayNum}</span>
  </span>`;
}

/**
 * The first and last day of a trends range (see ACTIVITY_TREND_RANGES).
 * @param {string} range
 * @returns {{ start: string, end: string }}
 */
function activityTrendDateBounds(range) {
  const today = todayKey();
  const all = activityLoggedKeys();
  if (range === 'logged' && all.length) {
    return { start: all[0], end: /** @type {string} */ (all.at(-1)) };
  }
  if (range === 'all' && all.length) {
    return { start: all[0] < today ? all[0] : today, end: today };
  }
  const weeks = range === '52w' ? 52 : range === '26w' ? 26 : range === '4w' ? 4 : range === '1w' ? 1 : 12;
  const start = S.addDays(S.weekStart(today), -(weeks - 1) * 7);
  return { start, end: today };
}

/** Calendar & Trends (#/move/trends). The month, range and expanded chart are kept in `state`. */
export function renderActivityTrends() {
  const today = todayKey();
  const todayDate = S.fromKey(today);
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const allKeys = activityLoggedKeys();

  if (state.activityCalYear == null || state.activityCalMonth == null) {
    const curMonthPrefix = today.slice(0, 7);
    const hasCurrentMonth = allKeys.some((k) => k.startsWith(curMonthPrefix));
    const anchor = hasCurrentMonth || !allKeys.length ? todayDate : S.fromKey(/** @type {string} */ (allKeys.at(-1)));
    state.activityCalYear = anchor.getFullYear();
    state.activityCalMonth = anchor.getMonth();
  }

  const cal = Act.monthCalendarData(e, state.activityCalYear, state.activityCalMonth, state.settings, today);
  const monthName = new Date(cal.year, cal.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isCurrentMonth = cal.year === todayDate.getFullYear() && cal.month === todayDate.getMonth();

  const bounds = activityTrendDateBounds(state.activityTrendsRange);
  const dailyKeys = S.dateRange(bounds.start, bounds.end);
  const weeklySeries = Act.activityWeeklySeries(e, state.settings, bounds.start, bounds.end, today);
  const weekKeys = weeklySeries.map((w) => w.weekStart);
  const weekTotals = weeklySeries.map((w) => (w.loggedDays > 0 ? w.totalSteps : null));
  const dailySteps = dailyKeys.map((k) => Act.daySteps(e, k));
  const rangeLabel = ACTIVITY_TREND_RANGES.find(([v]) => v === state.activityTrendsRange)?.[1] || 'Selected period';
  const isAllTimeRange = state.activityTrendsRange === 'all';
  const records = Act.activityRecords(e, state.settings, today, bounds);
  const wStreak = Act.weeklyStreak(e, state.settings, today, bounds);
  const periodAvg = records.totalLoggedDays > 0 ? Math.round(records.totalSteps / records.totalLoggedDays) : null;

  /** @type {Record<string, ExpandableChart>} */
  const charts = {
    weekly: {
      title: `${ico('activity')} Weekly volume`,
      label: 'Weekly volume',
      kind: 'time',
      legend: [
        ...(obj.stretchGoal ? [{ name: 'Peak week', color: 'var(--act-stretch)' }] : []),
        { name: 'Weekly goal met', color: 'var(--act-3)' },
        { name: 'Active days met', color: 'var(--act-4)' },
        { name: 'Moderate', color: 'var(--act-2)' },
        { name: 'Light / sedentary', color: 'var(--act-1)' },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: weekKeys,
          yMin: 0,
          yFormat: (v) => Act.formatCompactSteps(v),
          xTooltipFormat: (k) => `Week of ${shortDate(k)}`,
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal * 7,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal * 7)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            {
              y: obj.weeklySteps,
              label: `weekly goal ${Act.formatCompactSteps(obj.weeklySteps)}`,
              color: 'var(--act-3)',
            },
          ],
          series: [
            {
              name: 'Weekly steps',
              type: 'bar',
              values: weekTotals,
              color: 'var(--act-3)',
              colorAt: (_v, i) => {
                const w = weeklySeries[i];
                if (!w) return 'var(--act-1)';
                if (obj.stretchGoal && w.totalSteps >= obj.stretchGoal * 7) return 'var(--act-stretch)';
                if (w.weeklyGoalMet) return 'var(--act-3)';
                if (w.activeDaysGoalMet) return 'var(--act-4)';
                if (w.progress >= 0.6) return 'var(--act-2)';
                return w.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
              },
            },
          ],
        }),
    },
    daily: {
      title: `${ico('footprints')} Daily steps`,
      label: 'Daily steps',
      kind: 'time',
      legend: [
        { name: 'Steps', color: 'var(--act-3)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: dailyKeys,
          yMin: 0,
          yFormat: (v) => Act.formatSteps(v),
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            { y: obj.dailyGoal, label: `goal ${Act.formatCompactSteps(obj.dailyGoal)}`, color: 'var(--act-3)' },
          ],
          series: [
            {
              name: 'Steps',
              type: 'bar',
              values: dailySteps,
              color: 'var(--act-3)',
              colorAt: (v) => activityLevelColor(Act.stepIntensityLevel(v, obj)),
            },
            {
              name: '7-day avg',
              values: movingAverage(dailySteps),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
  };

  const loggedTrendWeeks = weeklySeries.filter((w) => w.loggedDays > 0).length;
  const calSummary = cal.loggedDays
    ? `<b>${Act.formatSteps(cal.totalSteps)}</b> steps · ${cal.activeDays} active ${cal.activeDays === 1 ? 'day' : 'days'}`
    : 'No logs yet';
  const recordsSummary =
    [
      records.bestDay ? `Best day <b>${Act.formatSteps(records.bestDay.steps)}</b>` : null,
      records.totalSteps ? `Total <b>${Act.formatCompactSteps(records.totalSteps)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || esc(rangeLabel);
  const trendChartSummaries = {
    weekly: `${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}`,
    daily: periodAvg != null ? `avg <b>${Act.formatSteps(periodAvg)}</b>/day` : 'No data',
  };

  const chartCard = (id) =>
    collapsibleCard({
      id: `move.trends.${id}`,
      titleHtml: charts[id].title,
      label: charts[id].label,
      summaryHtml: trendChartSummaries[id] || '',
      headClass: 'chart-card-head',
      headExtraHtml: `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${esc(charts[id].label)}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: `<div id="c-act-${id}"></div>`,
    });

  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('calendar')} Calendar &amp; Trends</h1>
  </div>

  ${collapsibleCard({
    id: 'move.trends.calendar',
    cardClass: 'act-cal-card',
    titleHtml: `${ico('calendar')} ${esc(monthName)}`,
    label: monthName,
    summaryHtml: calSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-cal-prev" title="Previous month" aria-label="Previous month">←</button>
        ${!isCurrentMonth ? '<button type="button" class="btn btn-sm" id="act-cal-today">This month</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-cal-next" title="Next month" aria-label="Next month" ${isCurrentMonth ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-cal-summary">
        <div class="act-cal-stat">
          <span>Month total</span>
          <b>${cal.loggedDays ? Act.formatSteps(cal.totalSteps) : '—'}</b>
          <small>${obj.showDistance && cal.totalSteps > 0 ? `~${Act.formatDistance(cal.totalSteps, obj)}` : `${cal.loggedDays} ${cal.loggedDays === 1 ? 'day' : 'days'} logged`}</small>
        </div>
        <div class="act-cal-stat">
          <span>Active days</span>
          <b style="color:var(--act-3)">${cal.activeDays}</b>
          <small>≥ ${Act.formatSteps(obj.dailyGoal)} steps</small>
        </div>
        <div class="act-cal-stat">
          <span>Daily average</span>
          <b>${cal.avgSteps != null ? Act.formatSteps(cal.avgSteps) : '—'}</b>
          <small>${cal.stretchDays > 0 ? `${cal.stretchDays} peak ${cal.stretchDays === 1 ? 'day' : 'days'}` : 'logged days'}</small>
        </div>
        <div class="act-cal-stat">
          <span>Best day</span>
          <b>${cal.bestDay ? Act.formatSteps(cal.bestDay.steps) : '—'}</b>
          <small>${cal.bestDay ? shortDate(cal.bestDay.key) : 'no logs yet'}</small>
        </div>
      </div>

      <div class="act-cal-dow">${DOW_SHORT.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="act-cal-grid">
        ${cal.cells
          .map((c) => {
            if (c.blank) return '<div class="act-cal-cell is-blank" aria-hidden="true"></div>';
            const cls = ['act-cal-cell', c.logged ? 'has-data' : '', c.isToday ? 'is-today' : '']
              .filter(Boolean)
              .join(' ');
            const tip = c.isFuture
              ? `${shortDate(c.key)} (upcoming)`
              : c.logged
                ? `${shortDate(c.key)}: ${Act.formatSteps(c.steps)} steps — view day`
                : `${shortDate(c.key)}: not logged — view day`;
            return `<button type="button" class="${cls}" data-cal-day="${c.key}" title="${esc(tip)}" ${c.isFuture ? 'disabled' : ''}>
            ${miniStepRing(c.goalProgress, c.level, c.day)}
            <span class="act-cal-steps">${c.logged ? Act.formatCompactSteps(c.steps) : '—'}</span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-cal-foot">
        <span class="small muted">Tap any day to view it on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  <div class="page-head" style="margin-top:20px">
    <h2>${ico('chart')} Volume &amp; trends</h2>
    <div class="seg ranges">${ACTIVITY_TREND_RANGES.map(([v, l]) => `<button type="button" class="${state.activityTrendsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
  </div>
  <p class="muted small">${shortDate(bounds.start)} → ${shortDate(bounds.end)} · ${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}</p>

  ${chartCard('weekly')}
  ${chartCard('daily')}

  ${collapsibleCard({
    id: 'move.trends.records',
    cardClass: 'act-records-card',
    titleHtml: `${ico('trophy')} Milestones &amp; records`,
    label: 'Milestones & records',
    summaryHtml: recordsSummary,
    headExtraHtml: `<span class="small muted">${esc(rangeLabel)}</span>`,
    bodyHtml: `
      <div class="act-records-list">
        ${records.bestDay ? `<a href="${activityOverviewHash(records.bestDay.key)}" class="act-record-row" title="View ${shortDate(records.bestDay.key)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('trophy')}</span>
            <span><strong>Best day</strong><br><small class="muted">${records.bestDay ? shortDate(records.bestDay.key) : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestDay ? Act.formatSteps(records.bestDay.steps) : '—'}</b>
            ${obj.showDistance && records.bestDay ? `<small class="muted">~${Act.formatDistance(records.bestDay.steps, obj)}</small>` : ''}
          </span>
        ${records.bestDay ? '</a>' : '</div>'}

        ${records.bestWeek ? `<a href="${activityOverviewHash(records.bestWeek.weekStart)}" class="act-record-row" title="View week of ${shortDate(records.bestWeek.weekStart)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Best week</strong><br><small class="muted">${records.bestWeek ? `Week of ${shortDate(records.bestWeek.weekStart)}` : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestWeek ? Act.formatSteps(records.bestWeek.totalSteps) : '—'}</b>
            ${records.bestWeek ? `<small class="muted">${records.bestWeek.activeDays} active ${records.bestWeek.activeDays === 1 ? 'day' : 'days'}</small>` : ''}
          </span>
        ${records.bestWeek ? '</a>' : '</div>'}

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('flame')}</span>
            <span><strong>Best streak</strong><br><small class="muted">${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${wStreak.best} ${wStreak.best === 1 ? 'wk' : 'wks'}</b>
            <small class="muted">${bounds.end >= today ? `${wStreak.current} current` : 'in period'}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('footprints')}</span>
            <span><strong>${isAllTimeRange ? 'All-time steps' : 'Total steps'}</strong><br><small class="muted">${records.totalLoggedDays} ${records.totalLoggedDays === 1 ? 'day' : 'days'} logged</small></span>
          </span>
          <span class="act-record-right">
            <b>${Act.formatCompactSteps(records.totalSteps)}</b>
            <small class="muted">${Act.formatSteps(records.totalSteps)}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('checkCircle')}</span>
            <span><strong>Active days</strong><br><small class="muted">≥ ${Act.formatSteps(obj.dailyGoal)} steps</small></span>
          </span>
          <span class="act-record-right">
            <b${records.totalActiveDays > 0 ? ' style="color:var(--act-3)"' : ''}>${records.totalActiveDays}</b>
            <small class="muted">${records.totalLoggedDays ? `${Math.round((records.totalActiveDays / records.totalLoggedDays) * 100)}% of logged` : 'no logs in period'}</small>
          </span>
        </div>

        ${
          obj.showDistance
            ? `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Est. distance</strong><br><small class="muted">${isAllTimeRange ? 'all-time walked' : 'walked in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.totalSteps ? Act.formatDistance(records.totalSteps, obj) : '—'}</b>
            ${periodAvg != null ? `<small class="muted">~${Act.formatSteps(periodAvg)}/day</small>` : ''}
          </span>
        </div>`
            : `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('chart')}</span>
            <span><strong>Daily average</strong><br><small class="muted">${isAllTimeRange ? 'all logged days' : 'logged days in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${periodAvg != null ? Act.formatSteps(periodAvg) : '—'}</b>
            <small class="muted">steps / day</small>
          </span>
        </div>`
        }
      </div>`,
  })}`;

  const trendsExpandHandlers = {};
  for (const [id, chart] of Object.entries(charts)) {
    const cardKey = `move.trends.${id}`;
    const draw = () =>
      chart.render(/** @type {HTMLElement} */ (document.getElementById(`c-act-${id}`)), 220, { expanded: false });
    trendsExpandHandlers[cardKey] = draw;
    if (isCardOpen(cardKey)) {
      draw();
    }
  }
  wireCollapsibles(main, trendsExpandHandlers);

  /** @type {HTMLElement} */ (document.getElementById('act-cal-prev')).onclick = () => {
    const prev = new Date(cal.year, cal.month - 1, 1);
    state.activityCalYear = prev.getFullYear();
    state.activityCalMonth = prev.getMonth();
    renderActivityTrends();
  };
  /** @type {HTMLElement} */ (document.getElementById('act-cal-next')).onclick = () => {
    if (isCurrentMonth) return;
    const next = new Date(cal.year, cal.month + 1, 1);
    state.activityCalYear = next.getFullYear();
    state.activityCalMonth = next.getMonth();
    renderActivityTrends();
  };
  const calTodayBtn = document.getElementById('act-cal-today');
  if (calTodayBtn) {
    calTodayBtn.onclick = () => {
      state.activityCalYear = todayDate.getFullYear();
      state.activityCalMonth = todayDate.getMonth();
      renderActivityTrends();
    };
  }

  main.querySelectorAll('[data-cal-day]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.calDay);
    };
  });

  main.querySelectorAll('.ranges button').forEach((/** @type {DataElement} */ b) => {
    b.onclick = () => {
      state.activityTrendsRange = b.dataset.r;
      renderActivityTrends();
    };
  });

  const expandModalOpts = {
    keys: dailyKeys,
    ranges: ACTIVITY_TREND_RANGES,
    activeRange: state.activityTrendsRange,
    onRangeSelect: (/** @type {string} */ r) => {
      state.activityTrendsRange = r;
      renderActivityTrends();
    },
  };

  main.querySelectorAll('[data-expand]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = () => {
      const id = btn.dataset.expand;
      if (!charts[id]) return;
      state.expandedChart = id;
      openChartModal(charts[id], expandModalOpts);
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], expandModalOpts);
  }
}
