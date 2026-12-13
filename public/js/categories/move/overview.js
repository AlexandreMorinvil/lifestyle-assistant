// @ts-check
// The Move overview (#/move/overview and #/move/overview/<date>): a day's steps, the week's bars and pace, the weekly streak.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { ring } from '../../charts.js';
import { activityOverviewHash, entries } from '../../core/data.js';
import { isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { progressBar } from '../../ui/progress.js';
import { connectionBannerHtml } from '../../ui/sync-status.js';
import { ACTIVITY_HEATMAP_LEGEND } from './heatmap.js';
import { DOW_SHORT } from './metrics.js';
import { openStepsModal } from './steps-modal.js';

/** @typedef {import('../../core/dom.js').DataElement} DataElement */

/**
 * @param {string | null} [focusKey] A past day to show; anything else shows today.
 * @param {{ openEditorFor?: string | null, preserveWeek?: boolean }} [options] `openEditorFor` opens the steps dialog
 *   for that day; `preserveWeek` keeps the week shown in the week card instead of the focused day's week.
 */
export function renderActivityOverview(focusKey, { openEditorFor = null, preserveWeek = false } = {}) {
  const today = todayKey();
  const viewDate = isValidDateKey(focusKey) && focusKey < today ? focusKey : today;
  const isPastDay = viewDate !== today;
  const obj = Act.activityObjectives(state.settings);
  const e = entries();
  const currentMonday = S.weekStart(today);

  if (!preserveWeek && isValidDateKey(focusKey) && focusKey <= today) {
    state.activityWeekStart = S.weekStart(focusKey);
  } else if (!preserveWeek || !state.activityWeekStart || state.activityWeekStart > currentMonday) {
    state.activityWeekStart = currentMonday;
  }

  const viewedMonday = state.activityWeekStart;
  const selectedDay = viewDate;
  const daySteps = Act.daySteps(e, viewDate);
  const dayStatus = Act.stepStatus(daySteps, obj);
  const thisWeek = Act.weekSummary(e, currentMonday, state.settings, today);
  const viewedWeek =
    viewedMonday === currentMonday ? thisWeek : Act.weekSummary(e, viewedMonday, state.settings, today);
  const wStreak = Act.weeklyStreak(e, state.settings, viewDate);
  const records = Act.activityRecords(e, state.settings, viewDate);
  const ins = Act.activityInsights(e, state.settings, viewDate);

  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const yesterday = S.addDays(today, -1);
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  const pastHeading =
    viewDate === yesterday
      ? 'Yesterday'
      : viewDate === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(viewDate);
  const pastMessage =
    daySteps != null
      ? 'You are viewing a previously logged day — you can still update its steps or navigate to another date.'
      : 'You are viewing a past day (not logged yet) — tap below to log steps for this date.';

  // Selected day's progress bar & ring math
  const dayGoalPct = daySteps != null ? Math.round((daySteps / Math.max(1, obj.dailyGoal)) * 100) : 0;
  const barScale =
    obj.stretchGoal && daySteps != null && daySteps > obj.dailyGoal
      ? Math.max(obj.stretchGoal, daySteps)
      : obj.stretchGoal || obj.dailyGoal;
  const dayBarPct = daySteps != null ? Math.min(100, (daySteps / Math.max(1, barScale)) * 100) : 0;
  const goalMarkerPct = obj.stretchGoal ? Math.min(98, (obj.dailyGoal / Math.max(1, barScale)) * 100) : null;
  const ringProgress = daySteps != null ? Math.min(1, daySteps / Math.max(1, obj.dailyGoal)) : 0;
  const ringColor = dayStatus === 'stretch' ? '#93c5fd' : dayStatus === 'goal' ? '#6ee7b7' : '#ffffff';

  // Mon–Sun bar chart scale
  const maxWeekVal = Math.max(
    obj.stretchGoal ? obj.stretchGoal * 1.1 : obj.dailyGoal * 1.15,
    obj.dailyGoal * 1.15,
    ...viewedWeek.days.map((d) => d.steps || 0),
  );
  const goalLineBottomPct = Math.max(4, Math.min(96, (obj.dailyGoal / maxWeekVal) * 100));
  const peakLineBottomPct = obj.stretchGoal ? Math.max(4, Math.min(96, (obj.stretchGoal / maxWeekVal) * 100)) : null;
  const goalLabelBelow = peakLineBottomPct != null && peakLineBottomPct - goalLineBottomPct < 20;

  // Weekly pace label & semantic bar color (Red → Amber → Green → Blue)
  const weeklyStretchTarget = obj.stretchGoal ? obj.stretchGoal * 7 : null;
  const weeklyStretchMet = weeklyStretchTarget != null && viewedWeek.totalSteps >= weeklyStretchTarget;
  const paceRatio =
    /** @type {any} */ (viewedWeek).expectedToDate > 0
      ? viewedWeek.totalSteps / /** @type {any} */ (viewedWeek).expectedToDate
      : 0;
  let paceBadgeHtml;
  let weeklyBarColor = 'var(--act-3)';
  if (weeklyStretchMet) {
    paceBadgeHtml = `<span class="pill pill-act-stretch">${ico('trophy')} Peak week reached!</span>`;
    weeklyBarColor = 'var(--act-stretch)';
  } else if (viewedWeek.weeklyGoalMet) {
    paceBadgeHtml = `<span class="pill pill-act-ok">${ico('trophy')} Weekly goal reached!</span>`;
    weeklyBarColor = 'var(--act-3)';
  } else if (viewedWeek.loggedDays === 0) {
    paceBadgeHtml = '<span class="pill pill-act-calm">No steps logged yet</span>';
  } else if (viewedWeek.isCurrentWeek) {
    if (viewedWeek.paceDelta >= 500) {
      paceBadgeHtml = `<span class="pill pill-act-ok">+${Act.formatSteps(viewedWeek.paceDelta)} ahead of pace</span>`;
      weeklyBarColor = 'var(--act-3)';
    } else if (viewedWeek.paceDelta <= -500) {
      const isCritical = paceRatio < 0.6;
      paceBadgeHtml = `<span class="pill ${isCritical ? 'pill-act-low' : 'pill-act-warn'}">${Act.formatSteps(Math.abs(viewedWeek.paceDelta))} behind pace</span>`;
      weeklyBarColor = isCritical ? 'var(--act-1)' : 'var(--act-2)';
    } else {
      paceBadgeHtml = '<span class="pill pill-act-ok">Right on pace</span>';
      weeklyBarColor = 'var(--act-3)';
    }
  } else {
    const pastCls = viewedWeek.progress >= 0.6 ? 'pill-act-warn' : 'pill-act-low';
    paceBadgeHtml = `<span class="pill ${pastCls}">${Math.round(viewedWeek.progress * 100)}% of weekly goal</span>`;
    weeklyBarColor =
      viewedWeek.progress >= 0.6 ? 'var(--act-2)' : viewedWeek.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
  }

  const prevMonday = S.addDays(viewedMonday, -7);
  const nextMonday = S.addDays(viewedMonday, 7);
  const weekRangeLabel = `${shortDate(viewedWeek.weekStart)} – ${shortDate(viewedWeek.weekEnd)}`;

  const actWeekTitleText = viewedWeek.isCurrentWeek ? 'This week' : `Week of ${shortDate(viewedWeek.weekStart)}`;
  const actWeekSummary = `<b>${Act.formatSteps(viewedWeek.totalSteps)}</b> / ${Act.formatSteps(obj.weeklySteps)} steps · ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active`;
  const actStreakSummary = `<b>${wStreak.current}</b> ${wStreak.current === 1 ? 'week' : 'weeks'} · best ${wStreak.best}`;

  main.innerHTML = `
  ${connectionBannerHtml()}

  <section class="hero ${isPastDay ? 'hero-past' : 'hero-activity'} act-hero">
    ${
      isPastDay
        ? `
    <div class="hero-past-bar">
      <span class="hero-past-badge">${ico('history')} ${daySteps != null ? 'Previously logged day' : 'Past day'}</span>
      <div class="hero-day-nav">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
        <input type="date" id="act-date-pick" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="Choose overview date">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
      </div>
    </div>`
        : ''
    }
    <div class="act-hero-body">
      <div class="act-hero-left">
        <div class="act-hero-head">
          <h1>${isPastDay ? esc(pastHeading) : `${greet}${name ? `, ${esc(name)}` : ''}`}</h1>
          <p class="muted act-hero-date">${longDate(viewDate)}</p>
        </div>
        <button type="button" id="act-today-edit" class="act-hero-count-btn" title="${isPastDay ? 'Tap to log or update steps for this day' : "Tap to log or update today's steps"}">
          <span class="act-hero-count">${daySteps == null ? '—' : Act.formatSteps(daySteps)}</span>
          <span class="act-hero-target">/ ${Act.formatSteps(obj.dailyGoal)} steps</span>
        </button>
        <div class="act-hero-pills">
          ${dayStatus ? `<span class="act-hero-pill ${dayStatus === 'stretch' ? 'is-stretch' : dayStatus === 'goal' ? 'is-goal' : ''}">${dayStatus === 'stretch' ? ico('trophy') : dayStatus === 'goal' ? ico('checkCircle') : ico('footprints')} ${Act.STEP_STATUS_LABELS[dayStatus]}</span>` : ''}
          ${obj.showDistance && daySteps != null ? `<span class="act-hero-pill">~${Act.formatDistance(daySteps, obj)}</span>` : ''}
          ${obj.stretchGoal ? `<span class="act-hero-pill">Peak ${Act.formatSteps(obj.stretchGoal)}</span>` : ''}
        </div>
        <div class="act-hero-progress" aria-hidden="true">
          <div class="act-hero-progress-fill${dayStatus === 'stretch' ? ' is-stretch' : ''}" style="width:${dayBarPct.toFixed(1)}%"></div>
          ${goalMarkerPct != null ? `<span class="act-hero-progress-marker" style="left:${goalMarkerPct.toFixed(1)}%" title="Daily goal: ${Act.formatSteps(obj.dailyGoal)}"></span>` : ''}
        </div>
        <p class="act-hero-msg">${esc(isPastDay ? pastMessage : Act.activityOverviewMessage(daySteps, thisWeek, obj, records.totalLoggedDays > 0))}</p>
        ${
          isPastDay
            ? `
        <div class="hero-actions act-hero-actions">
          <a class="btn hero-ghost" href="#/move/overview">${ico('arrowLeft')} Back to today</a>
        </div>`
            : ''
        }
      </div>
      <div class="act-hero-right">
        <button type="button" id="act-today-ring" class="act-hero-ring-btn" title="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}" aria-label="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}">
          ${ring(ringProgress, { size: 112, stroke: 9, color: ringColor, label: daySteps == null ? 'Log' : `${dayGoalPct}%`, sub: daySteps == null ? (isPastDay ? 'day' : 'today') : 'of goal' })}
        </button>
        <button type="button" id="act-today-btn" class="btn primary">${ico('footprints')} ${daySteps != null ? (isPastDay ? 'Edit this day' : 'Update steps') : isPastDay ? 'Log this day' : 'Log steps'}</button>
      </div>
    </div>
  </section>

  ${collapsibleCard({
    id: 'move.overview.week',
    cardClass: 'act-week-card',
    titleHtml: `${ico('activity')} ${esc(actWeekTitleText)} <small class="muted collapsible-title-sub">${weekRangeLabel}</small>`,
    label: actWeekTitleText,
    summaryHtml: actWeekSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-week-prev" title="Previous week" aria-label="Previous week">←</button>
        ${!viewedWeek.isCurrentWeek ? '<button type="button" class="btn btn-sm" id="act-week-now">This week</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-week-next" title="Next week" aria-label="Next week" ${nextMonday > currentMonday ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-pace-box">
        <div class="act-pace-top">
          <div class="act-pace-total" data-testid="move-week-total">
            <strong>${Act.formatSteps(viewedWeek.totalSteps)}</strong>
            <span class="muted">/ ${Act.formatSteps(obj.weeklySteps)} steps</span>
            ${obj.showDistance && viewedWeek.totalSteps > 0 ? `<span class="small muted">· ~${Act.formatDistance(viewedWeek.totalSteps, obj)}</span>` : ''}
          </div>
          <div class="act-pace-pills">
            ${paceBadgeHtml}
            <span class="pill ${viewedWeek.activeDaysGoalMet ? 'pill-act-ok' : 'pill-act-calm'}">${ico('checkCircle')} ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active ${obj.activeDaysPerWeek === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
        ${progressBar(viewedWeek.progress, weeklyBarColor)}
      </div>

      <div class="act-week-strip">
        ${
          peakLineBottomPct != null
            ? `
        <div class="act-week-goal-line act-week-peak-line" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(peakLineBottomPct / 100).toFixed(4)})">
          <span>Peak ${Act.formatCompactSteps(obj.stretchGoal)}</span>
        </div>`
            : ''
        }
        <div class="act-week-goal-line${goalLabelBelow ? ' is-below' : ''}" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(goalLineBottomPct / 100).toFixed(4)})">
          <span>Goal ${Act.formatCompactSteps(obj.dailyGoal)}</span>
        </div>
        ${viewedWeek.days
          // d.steps is only read when d.logged, which means it is a number.
          .map((/** @type {import('../../../shared/activity.js').WeekDay & { steps: number }} */ d) => {
            const hPct = d.logged ? Math.max(6, Math.min(100, (d.steps / maxWeekVal) * 100)) : 0;
            const barCls = d.level != null ? `act-level-${d.level}` : '';
            const colCls = [
              'act-day-col',
              d.logged ? 'has-data' : '',
              d.isToday ? 'is-today' : '',
              selectedDay === d.key ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tip = d.isFuture
              ? `${shortDate(d.key)} (upcoming)`
              : d.key === viewDate
                ? `${shortDate(d.key)}: ${d.logged ? `${Act.formatSteps(d.steps)} steps` : 'not logged'} (selected)`
                : d.logged
                  ? `${shortDate(d.key)}: ${Act.formatSteps(d.steps)} steps — view day`
                  : `${shortDate(d.key)}: not logged — view day`;
            return `<button type="button" class="${colCls}" data-view-day="${d.key}" title="${esc(tip)}" ${d.isFuture ? 'disabled' : ''}>
            <span class="act-day-val">${d.logged ? Act.formatCompactSteps(d.steps) : '—'}</span>
            <span class="act-day-track">
              <span class="act-day-bar ${barCls}" style="height:${hPct.toFixed(1)}%"></span>
            </span>
            <span class="act-day-lbl">
              <strong>${DOW_SHORT[d.dowIndex]}</strong>
              <small>${S.fromKey(d.key).getDate()}</small>
            </span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-week-foot">
        <span class="small muted">Tap any day bar to view that day on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  ${collapsibleCard({
    id: 'move.overview.streak',
    cardClass: 'act-streak-card',
    titleHtml: `${ico('flame')} Weekly consistency`,
    label: 'Weekly consistency',
    summaryHtml: actStreakSummary,
    bodyHtml: `
      <div class="act-streak-row">
        <div class="act-streak-hero">
          <span class="act-streak-badge">${ico('flame')}</span>
          <div>
            <div class="act-streak-num">${wStreak.current} ${wStreak.current === 1 ? 'week' : 'weeks'}</div>
            <div class="small muted">Best: <b>${wStreak.best}</b> ${wStreak.best === 1 ? 'week' : 'weeks'} · ${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'} total</div>
          </div>
        </div>
        <p class="small muted act-streak-note">Hit either your <b>${Act.formatSteps(obj.weeklySteps)}</b> weekly steps target or <b>${obj.activeDaysPerWeek}</b> active days/week — planned rest days never break your streak.</p>
      </div>`,
  })}

  ${
    ins.length
      ? collapsibleCard({
          id: 'move.overview.insights',
          titleHtml: `${ico('bulb')} Move insights`,
          label: 'Move insights',
          summaryHtml: `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}`,
          bodyHtml: `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>`,
        })
      : ''
  }`;

  wireCollapsibles(main);

  const actDatePick = document.getElementById('act-date-pick');
  if (actDatePick) {
    actDatePick.onchange = (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) location.hash = activityOverviewHash(ev.target.value);
    };
  }

  const openEditor = (k) =>
    openStepsModal({
      key: k,
      onSaved: () => renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true }),
    });

  /** @type {HTMLElement} */ (document.getElementById('act-today-edit')).onclick = () => openEditor(viewDate);
  /** @type {HTMLElement} */ (document.getElementById('act-today-ring')).onclick = () => openEditor(viewDate);
  /** @type {HTMLElement} */ (document.getElementById('act-today-btn')).onclick = () => openEditor(viewDate);

  /** @type {HTMLElement} */ (document.getElementById('act-week-prev')).onclick = () => {
    state.activityWeekStart = prevMonday;
    renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
  };
  /** @type {HTMLElement} */ (document.getElementById('act-week-next')).onclick = () => {
    if (nextMonday <= currentMonday) {
      state.activityWeekStart = nextMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    }
  };
  const nowWeekBtn = document.getElementById('act-week-now');
  if (nowWeekBtn) {
    nowWeekBtn.onclick = () => {
      state.activityWeekStart = currentMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    };
  }

  main.querySelectorAll('[data-view-day]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.viewDay);
    };
  });

  if (openEditorFor) {
    openEditor(openEditorFor);
  }
}
