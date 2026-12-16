// @ts-check
// Move category definition: metadata, routes, home card, settings and CSV export hooks.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { MOVE_CATEGORY } from '../../../shared/categories.js';
import { entries, onMoveLiveUpdate } from '../../core/data.js';
import { isValidDateKey, todayKey } from '../../core/dates.js';
import { html } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { patchMoveCountingLastReading, renderMoveCounting, renderMoveCountingSection } from './counting-settings.js';
import { ACTIVITY_HEATMAP_LEGEND, renderActivityHeatmap } from './heatmap.js';
import { renderMoveObjectives } from './objectives.js';
import { patchActivityOverviewLive, renderActivityOverview } from './overview.js';
import { computeMoveHomeStatus, onPedometerStateChange } from './pedometer-state.js';
import { patchMoveSettingsHubBadge, renderMoveSettingsHub } from './settings.js';
import { renderActivityTrends } from './trends.js';

/**
 * Handles remote sync updates on Move overview without tearing down the DOM when live patching suffices.
 * @param {string | undefined} arg
 * @param {Record<string, any> | null | undefined} meta
 */
function handleOverviewRemoteChange(arg, meta) {
  const focusKey = isValidDateKey(arg) ? arg : null;
  if (!meta || meta.settingsChanged || meta.moveSourceChanged || meta.conflictsChanged) {
    renderActivityOverview(focusKey, { preserveWeek: true });
    return;
  }
  // When `moveDaysChanged` or `changedPrecisionDates` fired, `onMoveLiveUpdate` already patched in place.
  if (meta.moveDaysChanged || meta.changedPrecisionDates?.length) {
    if (document.querySelector('.act-hero[data-view-date]')) return;
  }
  if (!patchActivityOverviewLive()) {
    renderActivityOverview(focusKey, { preserveWeek: true });
  }
}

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
      rerenderOnRemoteChange: (arg, meta) => handleOverviewRemoteChange(arg, meta),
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
      rerenderOnRemoteChange: (arg, meta) => handleOverviewRemoteChange(arg, meta),
      render: (arg) => {
        const key = isValidDateKey(arg) && arg <= todayKey() ? arg : todayKey();
        renderActivityOverview(key, { openEditorFor: key });
      },
    },
  ],
  settings: {
    navLabel: 'Settings',
    navIcon: 'settings',
    hubTitle: 'Move settings',
    hubDescription: 'Daily & weekly step goals, distance estimates, and automatic phone step counting.',
    hubBadge: () => {
      const actObj = Act.activityObjectives(state.settings);
      return html`<span class="rem-badge rem-badge-muted">${Act.formatCompactSteps(actObj.dailyGoal)}/day · ${Act.formatCompactSteps(actObj.weeklySteps)}/wk</span>`;
    },
    title: 'Move settings',
    readOnly: true,
    render: () => renderMoveSettingsHub(),
    subPages: {
      objectives: {
        title: 'Objectives · Move settings',
        readOnly: false,
        render: () => renderMoveObjectives(),
      },
      counting: {
        title: 'Automatic counting · Move settings',
        readOnly: true,
        render: () => renderMoveCounting(),
      },
    },
  },
  homeCard: {
    status: () => computeMoveHomeStatus(),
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
  onStartup: ({ getRoute, refreshHome }) => {
    onMoveLiveUpdate((event) => {
      if (!state.doc) return;
      const cur = getRoute();
      if (
        cur.kind === 'category' &&
        cur.category.id === 'move' &&
        (cur.route.path === 'overview' || cur.route.path === 'log')
      ) {
        if ((event.conflictsChanged || event.sourceChanged) && !state.activeStampModal) {
          const y = window.scrollY;
          renderActivityOverview(isValidDateKey(cur.arg) ? cur.arg : null, { preserveWeek: true });
          window.scrollTo(0, y);
        } else {
          const viewDate = isValidDateKey(cur.arg) ? cur.arg : todayKey();
          const precisionChanged = Boolean(event.changedPrecisionDates?.includes(viewDate));
          const deferPrecisionRefresh = Boolean(event.deferPrecisionRefresh);
          patchActivityOverviewLive({ precisionChanged, deferPrecisionRefresh });
        }
      } else if (cur.kind === 'app' && cur.view === 'home' && !state.activeStampModal) {
        refreshHome();
      } else if (cur.kind === 'category-settings' && cur.category.id === 'move') {
        if (cur.sub === 'counting') {
          if (event.sourceChanged || !patchMoveCountingLastReading()) {
            renderMoveCountingSection();
          }
        } else if (!cur.sub && event.sourceChanged) {
          patchMoveSettingsHubBadge();
        }
      }
    });

    onPedometerStateChange(() => {
      if (!state.doc || state.activeStampModal) return;
      const cur = getRoute();
      if (cur.kind === 'app' && cur.view === 'home') {
        refreshHome();
      } else if (
        cur.kind === 'category' &&
        cur.category.id === 'move' &&
        (cur.route.path === 'overview' || cur.route.path === 'log')
      ) {
        const y = window.scrollY;
        renderActivityOverview(isValidDateKey(cur.arg) ? cur.arg : null, { preserveWeek: true });
        window.scrollTo(0, y);
      } else if (cur.kind === 'category-settings' && cur.category.id === 'move') {
        if (cur.sub === 'counting') {
          renderMoveCountingSection();
        } else if (!cur.sub) {
          patchMoveSettingsHubBadge();
        }
      }
    });
  },
  legacyAliases: {
    activity: 'move',
    'move/stats': 'move/trends',
    'move/history': 'move/trends',
    'settings/activity': 'settings/move',
  },
};

export default move;
