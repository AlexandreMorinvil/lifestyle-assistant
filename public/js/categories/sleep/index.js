// @ts-check
// Sleep category definition: metadata, routes, home card, settings and CSV export hooks.
import * as S from '../../../shared/stats.js';
import { SLEEP_CATEGORY } from '../../../shared/categories.js';
import { context, entries } from '../../core/data.js';
import { todayKey } from '../../core/dates.js';
import { state } from '../../core/state.js';
import { renderAssist } from './assist.js';
import { renderDashboard } from './dashboard.js';
import { SLEEP_HEATMAP_LEGEND, renderSleepHeatmap } from './heatmap.js';
import { renderHistory } from './history.js';
import { renderLog } from './log.js';
import { scoreTrendTitle } from './metrics.js';
import { renderGoals } from './objectives.js';
import { renderSleepReminders, sleepRemindersStatusBadge } from './reminders-settings.js';
import { renderSleepSettingsHub } from './settings.js';
import { renderStats } from './stats.js';

/** @type {import('../../../shared/types.js').CategoryDefinition} */
const sleep = {
  ...SLEEP_CATEGORY,
  name: 'Sleep',
  description: 'Dashboard, logs & stats',
  icon: 'moon',
  theme: {
    accent: 'var(--sleep-accent)',
    cardBg: 'var(--cat-sleep-bg)',
    className: 'cat-sleep',
    themeColor: { light: '#27569b', dark: '#13284a' },
  },
  defaultRoute: 'dashboard',
  routes: [
    {
      path: 'dashboard',
      title: 'Dashboard',
      nav: true,
      icon: 'dashboard',
      pageTitle: 'Sleep',
      dateInTitle: true,
      readOnly: true,
      rerenderOnResize: true,
      render: (arg) => renderDashboard(arg),
    },
    {
      path: 'stats',
      title: 'Statistics',
      nav: true,
      icon: 'chart',
      pageTitle: 'Sleep',
      readOnly: true,
      rerenderOnResize: true,
      render: () => renderStats(),
    },
    {
      path: 'history',
      title: 'History',
      nav: true,
      icon: 'history',
      pageTitle: 'Sleep',
      readOnly: true,
      render: () => renderHistory(),
    },
    {
      path: 'log',
      title: 'Log',
      nav: true,
      icon: 'edit',
      pageTitle: 'Sleep',
      render: (arg) => renderLog(arg),
    },
    {
      path: 'assist',
      title: 'Assisted fill',
      nav: false,
      navTarget: 'log',
      pageTitle: 'Sleep',
      render: (arg) => renderAssist(arg),
    },
  ],
  settings: {
    navLabel: 'Settings',
    navIcon: 'settings',
    hubTitle: 'Sleep settings',
    hubDescription: 'Sleep objectives, Android wind-down & bedtime reminders, overnight sleep guard, and permissions.',
    hubBadge: () => sleepRemindersStatusBadge(),
    title: 'Sleep settings',
    readOnly: true,
    render: () => renderSleepSettingsHub(),
    subPages: {
      objectives: {
        title: 'Objectives · Sleep settings',
        readOnly: false,
        render: () => renderGoals(),
      },
      reminders: {
        title: 'Sleep reminders · Sleep settings',
        readOnly: true,
        render: () => renderSleepReminders(),
      },
    },
  },
  homeCard: {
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
  hasData: (entry) => S.hasSleepData(entry),
  csv: {
    extraColumns: [
      { header: 'score', value: (allEntries, key, settings) => S.dayScore(allEntries, key, settings)?.score },
      {
        header: 'sleepHours',
        value: (allEntries, key, settings) => {
          const sl = S.nightSleepHours(allEntries, key, S.napOptions(settings));
          return sl == null ? null : sl.toFixed(2);
        },
      },
    ],
    formatField: (field, entry) => (field === 'napMin' ? S.napMinutes(entry) : entry[field]),
  },
  legacyAliases: {
    dashboard: 'sleep/dashboard',
    stats: 'sleep/stats',
    history: 'sleep/history',
    log: 'sleep/log',
    assist: 'sleep/assist',
    goals: 'settings/sleep/objectives',
  },
};

export default sleep;
