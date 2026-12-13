// @ts-check
// Move category definition: metadata, routes, home card, settings and CSV export hooks.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { MOVE_CATEGORY } from '../../../shared/categories.js';
import { entries } from '../../core/data.js';
import { isValidDateKey, todayKey } from '../../core/dates.js';
import { html } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { renderActivityGoals } from './goals.js';
import { ACTIVITY_HEATMAP_LEGEND, renderActivityHeatmap } from './heatmap.js';
import { renderActivityOverview } from './overview.js';
import { renderActivityTrends } from './trends.js';

/** @type {import('../../../shared/types.js').CategoryDefinition} */
const move = {
  ...MOVE_CATEGORY,
  name: 'Move',
  description: 'Steps, weekly pace & trends',
  icon: 'activity',
  theme: {
    accent: 'var(--move-accent)',
    cardBg: 'var(--cat-activity-bg)',
    className: 'cat-move',
    themeColor: { light: '#bf1f2f', dark: '#63131b' },
  },
  defaultRoute: 'overview',
  routes: [
    {
      path: 'overview',
      title: 'Overview',
      nav: true,
      icon: 'dashboard',
      pageTitle: 'Move',
      dateInTitle: true,
      readOnly: true,
      canRerenderOnRemoteChange: () => !state.activeStampModal,
      rerenderOnRemoteChange: (arg) => renderActivityOverview(isValidDateKey(arg) ? arg : null, { preserveWeek: true }),
      render: (arg) => renderActivityOverview(arg),
    },
    {
      path: 'trends',
      title: 'Calendar & Trends',
      nav: true,
      icon: 'calendar',
      pageTitle: 'Calendar & Trends · Move',
      readOnly: true,
      rerenderOnResize: true,
      canRerenderOnRemoteChange: () => !state.activeStampModal,
      render: () => renderActivityTrends(),
    },
    {
      path: 'log',
      title: 'Log steps',
      nav: false,
      navTarget: 'overview',
      pageTitle: 'Move',
      readOnly: true,
      canRerenderOnRemoteChange: () => !state.activeStampModal,
      render: (arg) => {
        const key = isValidDateKey(arg) && arg <= todayKey() ? arg : todayKey();
        renderActivityOverview(key, { openEditorFor: key });
      },
    },
  ],
  settings: {
    navLabel: 'Goals',
    navIcon: 'target',
    hubTitle: 'Move goals',
    hubDescription: 'Daily & peak step goals, weekly volume and active-days rhythm, and distance estimates.',
    hubBadge: () => {
      const actObj = Act.activityObjectives(state.settings);
      return html`<span class="rem-badge rem-badge-muted">${Act.formatCompactSteps(actObj.dailyGoal)}/day · ${Act.formatCompactSteps(actObj.weeklySteps)}/wk</span>`;
    },
    title: 'Goals · Move',
    readOnly: false,
    render: () => renderActivityGoals(),
  },
  homeCard: {
    metrics: () => {
      const today = todayKey();
      const obj = Act.activityObjectives(state.settings);
      const todaySteps = Act.daySteps(entries(), today);
      const week = Act.weekSummary(entries(), S.weekStart(today), state.settings, today);
      const paceTrend =
        week.loggedDays > 0
          ? week.weeklyGoalMet || week.paceDelta >= 500
            ? {
                direction: /** @type {'up'} */ ('up'),
                title: week.weeklyGoalMet
                  ? `Weekly goal reached (${Act.formatSteps(week.totalSteps)} steps)`
                  : `${Act.formatSteps(week.paceDelta)} steps ahead of weekly pace`,
              }
            : week.paceDelta > -1500
              ? {
                  direction: /** @type {'flat'} */ ('flat'),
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
  hasData: (entry) => Act.hasActivityData(entry),
  legacyAliases: {
    activity: 'move',
    'move/stats': 'move/trends',
    'move/history': 'move/trends',
    'settings/activity': 'settings/move',
  },
};

export default move;
