// @ts-check
// The Move overview (#/move/overview and #/move/overview/<date>): a day's steps, counting controls, conflicts,
// the week's bars and pace, and the weekly streak.
import * as Act from '../../../shared/activity.js';
import * as I from '../../../shared/insights.js';
import * as S from '../../../shared/stats.js';
import { computeMeasuredSteps } from '../../../shared/move-reconcile.js';
import { ring } from '../../charts.js';
import {
  activityOverviewHash,
  entries,
  loadDayPrecision,
  moveConflicts,
  moveDay,
  moveSource,
  resolveMoveConflict,
} from '../../core/data.js';
import { dayHeading, isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { html, main, setHtml } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { pastDayBarHtml, periodNavHtml, wireDayPicker } from '../../ui/period-nav.js';
import { progressBar } from '../../ui/progress.js';
import { connectionBannerHtml } from '../../ui/sync-status.js';
import { toast } from '../../ui/toast.js';
import { ACTIVITY_HEATMAP_LEGEND } from './heatmap.js';
import { DOW_SHORT } from './metrics.js';
import {
  dismissCountingPrompt,
  formatLocalTimeHHMM,
  getPedometerState,
  isCountingPromptDismissed,
  pauseCountingOnThisPhone,
  resumeCountingOnThisPhone,
} from './pedometer-state.js';
import { openCountingSetupModal } from './setup-modal.js';
import { openStepsModal } from './steps-modal.js';
import { renderTimelinePanel } from './timeline-chart.js';

/** @typedef {import('../../core/dom.js').DataElement} DataElement */

let timelineMountSeq = 0;
/** @type {string | null} */
let timelineDateKey = null;
/** @type {'60m' | '15m' | '1m'} */
let timelineResolution = '60m';
/** @type {number | null} */
let timelineSelectedIndex = null;
let timelineBoutsOpen = false;

/**
 * Lazy-loads and mounts the timeline panel for `viewDate` inside `#move-timeline-slot`.
 * Only fetches the single requested date from `/api/v1/precision/:dateKey` when not fresh in IndexedDB.
 * @param {string} viewDate
 * @param {{ forceRefresh?: boolean }} [options]
 */
async function mountTimelineForDate(viewDate, { forceRefresh = false } = {}) {
  const slot = document.getElementById('move-timeline-slot');
  if (!slot || slot.dataset.dateKey !== viewDate) return;

  if (timelineDateKey !== viewDate) {
    timelineDateKey = viewDate;
    timelineResolution = '60m';
    timelineSelectedIndex = null;
    timelineBoutsOpen = false;
  }

  const daySteps = Act.daySteps(entries(), viewDate);
  const mDay = moveDay(viewDate);
  const isToday = viewDate === todayKey();
  const measured = computeMeasuredSteps(mDay);

  // Legacy total-only or blank days with zero measured sensor steps never need a precision HTTP request.
  if (measured === 0) {
    slot.style.minHeight = '';
    setHtml(
      slot,
      html`<p class="small muted move-tl-empty" data-testid="move-timeline-empty">
        ${daySteps != null ? 'Only a daily total was logged.' : 'No activity recorded for this day yet.'}
      </p>`,
    );
    return;
  }

  const seq = ++timelineMountSeq;
  if (!slot.querySelector('[data-testid="move-timeline-chart"]') && !slot.style.minHeight) {
    setHtml(slot, html`<p class="small muted move-tl-empty">Loading activity timeline…</p>`);
  }

  const res = await loadDayPrecision(viewDate, { forceRefresh });
  const liveSlot = document.getElementById('move-timeline-slot');
  if (seq !== timelineMountSeq || !liveSlot || liveSlot.dataset.dateKey !== viewDate) return;

  const latestDaySteps = Act.daySteps(entries(), viewDate);
  const latestMDay = moveDay(viewDate);

  if (res.status === 'ready' && res.data) {
    const hasMinutes = Array.isArray(res.data.buckets) && res.data.buckets.length > 0;
    const hasHourly = Array.isArray(res.data.hourly?.steps) && res.data.hourly.steps.some((v) => v > 0);
    if (hasMinutes || hasHourly) {
      renderTimelinePanel(liveSlot, {
        dateKey: viewDate,
        precision: res.data,
        moveDay: latestMDay,
        shownSteps: latestDaySteps,
        isToday,
        resolution: timelineResolution,
        selectedIndex: timelineSelectedIndex,
        boutsOpen: timelineBoutsOpen,
        offlineStale: Boolean(res.offlineStale),
        onStateChange: ({ resolution, selectedIndex, boutsOpen }) => {
          timelineResolution = resolution;
          timelineSelectedIndex = selectedIndex;
          timelineBoutsOpen = boutsOpen;
        },
      });
      liveSlot.style.minHeight = '';
      return;
    }
  }

  liveSlot.style.minHeight = '';
  if (res.status === 'offline-uncached') {
    setHtml(
      liveSlot,
      html`<p class="small muted move-tl-empty" data-testid="move-timeline-empty">
        Connect to load this day's activity timeline.
      </p>`,
    );
    return;
  }

  if (latestDaySteps != null) {
    setHtml(
      liveSlot,
      html`<p class="small muted move-tl-empty" data-testid="move-timeline-empty">Only a daily total was logged.</p>`,
    );
    return;
  }

  setHtml(
    liveSlot,
    html`<p class="small muted move-tl-empty" data-testid="move-timeline-empty">
      No activity recorded for this day yet.
    </p>`,
  );
}

/** @param {string} viewDate */
function describeConflict(c, viewDate) {
  const datePart = c.dateKey ? (c.dateKey === viewDate ? 'today' : shortDate(c.dateKey)) : 'your account';
  if (c.type === 'move.transfer') {
    return 'Another phone updated automatic counting before your transfer synced.';
  }
  const serverSteps = c.serverState?.publicSteps;
  const serverText = serverSteps == null ? 'blank' : `${Act.formatSteps(serverSteps)} steps`;
  if (c.type === 'move.clear') {
    return `Your clear on ${datePart} clashed with another update (server currently has ${serverText}).`;
  }
  const desired = c.mutation?.resetAdjustment
    ? 'phone count'
    : `${Act.formatSteps(c.mutation?.desiredSteps ?? 0)} steps`;
  return `Your edit on ${datePart} (${desired}) clashed with another update (server currently has ${serverText}).`;
}

function conflictBannerHtml(conflicts, today) {
  if (!conflicts.length) return '';
  return html`
    <section class="card move-conflict-card" id="move-conflicts-banner" data-testid="move-conflicts-banner" role="region" aria-label="Move sync conflicts">
      <div class="move-conflict-head">
        <strong>${ico('alert')} ${conflicts.length === 1 ? 'Step edit needs review' : `${conflicts.length} step edits need review`}</strong>
        <p class="small muted">Another device changed the same day before your edit synced. Choose which value to keep.</p>
      </div>
      <div class="move-conflict-list">
        ${conflicts.map(
          (c) => html`
            <div class="move-conflict-item" data-conflict-id="${c.id}">
              <p class="small">${describeConflict(c, today)}</p>
              <div class="row">
                <button type="button" class="btn btn-sm" data-conflict-action="keep_server" data-conflict-id="${c.id}">Keep server value</button>
                <button type="button" class="btn btn-sm primary" data-conflict-action="apply_mine" data-conflict-id="${c.id}">Apply my edit</button>
              </div>
            </div>
          `,
        )}
      </div>
    </section>
  `;
}

function buildHeroMetrics(daySteps, obj, isPastDay, viewDate) {
  const dayStatus = Act.stepStatus(daySteps, obj);
  const dayGoalPct = daySteps != null ? Math.round((daySteps / Math.max(1, obj.dailyGoal)) * 100) : 0;
  const barScale =
    obj.stretchGoal && daySteps != null && daySteps > obj.dailyGoal
      ? Math.max(obj.stretchGoal, daySteps)
      : obj.stretchGoal || obj.dailyGoal;
  const dayBarPct = daySteps != null ? Math.min(100, (daySteps / Math.max(1, barScale)) * 100) : 0;
  const goalMarkerPct = obj.stretchGoal ? Math.min(98, (obj.dailyGoal / Math.max(1, barScale)) * 100) : null;
  const ringProgress = daySteps != null ? Math.min(1, daySteps / Math.max(1, obj.dailyGoal)) : 0;
  const ringColor = dayStatus === 'stretch' ? '#93c5fd' : dayStatus === 'goal' ? '#6ee7b7' : '#ffffff';
  const mDay = moveDay(viewDate);
  const measured = computeMeasuredSteps(mDay);
  const adjustment = mDay?.adjustment || 0;
  return { dayStatus, dayGoalPct, dayBarPct, goalMarkerPct, ringProgress, ringColor, mDay, measured, adjustment };
}

function heroPillsHtml(daySteps, dayStatus, obj) {
  return html`
    ${dayStatus ? html`<span class="act-hero-pill ${dayStatus === 'stretch' ? 'is-stretch' : dayStatus === 'goal' ? 'is-goal' : ''}">${dayStatus === 'stretch' ? ico('trophy') : dayStatus === 'goal' ? ico('checkCircle') : ico('footprints')} ${Act.STEP_STATUS_LABELS[dayStatus]}</span>` : ''}
    ${obj.showDistance && daySteps != null ? html`<span class="act-hero-pill">~${Act.formatDistance(daySteps, obj)}</span>` : ''}
    ${obj.stretchGoal ? html`<span class="act-hero-pill">Peak ${Act.formatSteps(obj.stretchGoal)}</span>` : ''}
  `;
}

function heroMessageText({ isPastDay, daySteps, thisWeek, obj, hasAnyLogged, ped }) {
  if (isPastDay) {
    return daySteps != null
      ? 'You are viewing a previously logged day — you can still update its steps or navigate to another date.'
      : 'You are viewing a past day (not logged yet) — tap below to log steps for this date.';
  }
  if (daySteps == null && ped.supported && ped.status.enabled && ped.status.running && !ped.status.paused) {
    return 'Waiting for first steps';
  }
  return Act.activityOverviewMessage(daySteps, thisWeek, obj, hasAnyLogged);
}

function adjustmentNoteText(measured, adjustment) {
  if (measured <= 0 || adjustment === 0) return '';
  const sign = adjustment > 0 ? '+' : '−';
  return `Phone counted ${Act.formatSteps(measured)} · Manual adjustment ${sign}${Act.formatSteps(Math.abs(adjustment))}`;
}

function countingBarHtml({ isPastDay, ped, mDay, source }) {
  if (isPastDay) return '';
  if (ped.supported && ped.status.enabled) {
    const isRunning = ped.status.running && !ped.status.paused;
    const clearedToday = Boolean(mDay?.clearedAt) || (mDay != null && mDay.generation > 0 && !mDay.hasExplicitValue);
    return html`
      <div class="act-counting-bar" data-testid="move-counting-bar">
        <span class="act-counting-label">
          <span class="act-counting-dot ${isRunning ? 'is-active' : 'is-paused'}" aria-hidden="true"></span>
          <span>${isRunning ? 'Counting on this phone' : clearedToday ? 'Counting paused for today' : 'Counting paused'}</span>
        </span>
        ${
          isRunning
            ? html`<button type="button" class="btn hero-ghost act-counting-btn" id="move-pause-btn">${ico('pause')} Pause</button>`
            : html`<button type="button" class="btn hero-ghost act-counting-btn" id="move-resume-btn">${ico('play')} ${clearedToday ? 'Resume from now' : 'Resume'}</button>`
        }
      </div>
      ${ped.status.sensorWarning ? html`<p class="act-counting-warn small">${ped.status.sensorWarning}</p>` : ''}
    `;
  }

  const lastCapturedAt =
    mDay?.coverage?.lastCapturedAt || (mDay && computeMeasuredSteps(mDay) > 0 ? mDay.updatedAt : null);
  if (source?.installationId) {
    const hhmm = formatLocalTimeHHMM(lastCapturedAt);
    return html`
      <div class="act-counting-meta" data-testid="move-remote-status">
        <span>${hhmm ? `Updated ${hhmm}` : 'Waiting for phone'}</span>
      </div>
    `;
  }
  return '';
}

function announceMoveStatus(message) {
  const el = document.getElementById('move-status-live');
  if (el) el.textContent = message;
}

function timelineSummaryMarkup(measured, daySteps) {
  return measured > 0
    ? html`<b>${Act.formatSteps(measured)}</b> measured · 1h / 15m / 1m`
    : daySteps != null
      ? 'Daily total only'
      : 'No activity yet';
}

function buildWeekPaceState(viewedWeek, obj) {
  const weeklyStretchTarget = obj.stretchGoal ? obj.stretchGoal * 7 : null;
  const weeklyStretchMet = weeklyStretchTarget != null && viewedWeek.totalSteps >= weeklyStretchTarget;
  const paceRatio = viewedWeek.expectedByNow > 0 ? viewedWeek.totalSteps / viewedWeek.expectedByNow : 0;
  let paceBadgeHtml;
  let weeklyBarColor = 'var(--act-3)';
  if (weeklyStretchMet) {
    paceBadgeHtml = html`<span class="pill pill-act-stretch">${ico('trophy')} Peak week reached!</span>`;
    weeklyBarColor = 'var(--act-stretch)';
  } else if (viewedWeek.weeklyGoalMet) {
    paceBadgeHtml = html`<span class="pill pill-act-ok">${ico('trophy')} Weekly goal reached!</span>`;
    weeklyBarColor = 'var(--act-3)';
  } else if (viewedWeek.loggedDays === 0) {
    paceBadgeHtml = html`<span class="pill pill-act-calm">No steps logged yet</span>`;
  } else if (viewedWeek.isCurrentWeek) {
    if (viewedWeek.paceDelta >= 500) {
      paceBadgeHtml = html`<span class="pill pill-act-ok">+${Act.formatSteps(viewedWeek.paceDelta)} ahead of pace</span>`;
      weeklyBarColor = 'var(--act-3)';
    } else if (viewedWeek.paceDelta <= -500) {
      const isCritical = paceRatio < 0.6;
      paceBadgeHtml = html`<span class="pill ${isCritical ? 'pill-act-low' : 'pill-act-warn'}">${Act.formatSteps(Math.abs(viewedWeek.paceDelta))} behind pace</span>`;
      weeklyBarColor = isCritical ? 'var(--act-1)' : 'var(--act-2)';
    } else {
      paceBadgeHtml = html`<span class="pill pill-act-ok">Right on pace</span>`;
      weeklyBarColor = 'var(--act-3)';
    }
  } else {
    const pastCls = viewedWeek.progress >= 0.6 ? 'pill-act-warn' : 'pill-act-low';
    paceBadgeHtml = html`<span class="pill ${pastCls}">${Math.round(viewedWeek.progress * 100)}% of weekly goal</span>`;
    weeklyBarColor =
      viewedWeek.progress >= 0.6 ? 'var(--act-2)' : viewedWeek.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
  }
  const pacePillsHtml = html`
    ${paceBadgeHtml}
    <span class="pill ${viewedWeek.activeDaysGoalMet ? 'pill-act-ok' : 'pill-act-calm'}">${ico('checkCircle')} ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active ${obj.activeDaysPerWeek === 1 ? 'day' : 'days'}</span>
  `;
  return { paceBadgeHtml, pacePillsHtml, weeklyBarColor };
}

/**
 * Patches visible today count, ring, progress bar, pills, week bar, week total, pace pills, card summaries,
 * and open timeline in place when a live step tick or precision update arrives — without rebuilding `#view`,
 * stealing focus, resetting scroll, or closing open dialogs.
 * @param {{ precisionChanged?: boolean, deferPrecisionRefresh?: boolean }} [options]
 */
export function patchActivityOverviewLive({ precisionChanged = false, deferPrecisionRefresh = false } = {}) {
  const hero = document.querySelector('.act-hero[data-view-date]');
  if (!hero) return false;
  const viewDate = /** @type {HTMLElement} */ (hero).dataset.viewDate || todayKey();
  const today = todayKey();
  const isPastDay = viewDate !== today;
  const obj = Act.activityObjectives(state.settings);
  const e = entries();
  const daySteps = Act.daySteps(e, viewDate);
  const ped = getPedometerState();
  const currentMonday = S.weekStart(today);
  const thisWeek = Act.weekSummary(e, currentMonday, state.settings, today);
  const records = Act.activityRecords(e, state.settings, viewDate);
  const { dayStatus, dayGoalPct, dayBarPct, goalMarkerPct, ringProgress, ringColor, mDay, measured, adjustment } =
    buildHeroMetrics(daySteps, obj, isPastDay, viewDate);

  const countEl = hero.querySelector('.act-hero-count');
  if (countEl) countEl.textContent = daySteps == null ? '—' : Act.formatSteps(daySteps);

  const pillsEl = hero.querySelector('.act-hero-pills');
  if (pillsEl) setHtml(pillsEl, heroPillsHtml(daySteps, dayStatus, obj));

  const fillEl = /** @type {HTMLElement | null} */ (hero.querySelector('.act-hero-progress-fill'));
  if (fillEl) {
    fillEl.style.width = `${dayBarPct.toFixed(1)}%`;
    fillEl.classList.toggle('is-stretch', dayStatus === 'stretch');
  }

  const markerEl = /** @type {HTMLElement | null} */ (hero.querySelector('.act-hero-progress-marker'));
  if (markerEl && goalMarkerPct != null) {
    markerEl.style.left = `${goalMarkerPct.toFixed(1)}%`;
  }

  const msgEl = hero.querySelector('.act-hero-msg');
  if (msgEl) {
    msgEl.textContent = heroMessageText({
      isPastDay,
      daySteps,
      thisWeek,
      obj,
      hasAnyLogged: records.totalLoggedDays > 0,
      ped,
    });
  }

  const adjEl = document.getElementById('act-hero-adjustment');
  if (adjEl) {
    const adjText = adjustmentNoteText(measured, adjustment);
    adjEl.textContent = adjText;
    adjEl.hidden = !adjText;
  }

  const remoteStatusSpan = hero.querySelector('[data-testid="move-remote-status"] span');
  if (remoteStatusSpan) {
    const lastCapturedAt = mDay?.coverage?.lastCapturedAt || (mDay && measured > 0 ? mDay.updatedAt : null);
    const hhmm = formatLocalTimeHHMM(lastCapturedAt);
    remoteStatusSpan.textContent = hhmm ? `Updated ${hhmm}` : 'Waiting for phone';
  }

  const ringBtn = document.getElementById('act-today-ring');
  if (ringBtn) {
    setHtml(
      ringBtn,
      ring(ringProgress, {
        size: 112,
        stroke: 9,
        color: ringColor,
        label: daySteps == null ? 'Log' : `${dayGoalPct}%`,
        sub: daySteps == null ? (isPastDay ? 'day' : 'today') : 'of goal',
      }),
    );
  }

  const todayBtn = document.getElementById('act-today-btn');
  if (todayBtn) {
    setHtml(
      todayBtn,
      html`${ico('footprints')} ${daySteps != null ? (isPastDay ? 'Edit this day' : 'Update steps') : isPastDay ? 'Log this day' : 'Log steps'}`,
    );
  }

  const timelineSummaryEl = document.querySelector('#move-timeline-card > .collapsible-head .collapsible-summary');
  if (timelineSummaryEl) {
    setHtml(timelineSummaryEl, html`${timelineSummaryMarkup(measured, daySteps)}`);
  }

  const viewedMonday = state.activityWeekStart || currentMonday;
  const viewedWeek =
    viewedMonday === currentMonday ? thisWeek : Act.weekSummary(e, viewedMonday, state.settings, today);
  const weekSummaryEl = document.querySelector(
    '[data-collapsible="move.overview.week"] > .collapsible-head .collapsible-summary',
  );
  if (weekSummaryEl) {
    setHtml(
      weekSummaryEl,
      html`<b>${Act.formatSteps(viewedWeek.totalSteps)}</b> / ${Act.formatSteps(obj.weeklySteps)} steps · ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active`,
    );
  }

  const weekTotalEl = document.querySelector('[data-testid="move-week-total"]');
  if (weekTotalEl) {
    setHtml(
      weekTotalEl,
      html`
        <strong>${Act.formatSteps(viewedWeek.totalSteps)}</strong>
        <span class="muted">/ ${Act.formatSteps(obj.weeklySteps)} steps</span>
        ${obj.showDistance && viewedWeek.totalSteps > 0 ? html`<span class="small muted">· ~${Act.formatDistance(viewedWeek.totalSteps, obj)}</span>` : ''}
      `,
    );
  }

  const { pacePillsHtml, weeklyBarColor } = buildWeekPaceState(viewedWeek, obj);
  const pacePillsEl = main.querySelector('.act-pace-pills');
  if (pacePillsEl) setHtml(pacePillsEl, pacePillsHtml);
  const weekBarFillEl = /** @type {HTMLElement | null} */ (main.querySelector('.act-pace-box .bar > div'));
  if (weekBarFillEl) {
    const pct = +(Math.max(0, Math.min(1, viewedWeek.progress)) * 100).toFixed(1);
    weekBarFillEl.style.width = `${pct}%`;
    weekBarFillEl.style.background = weeklyBarColor;
  }

  const maxWeekVal = Math.max(
    obj.stretchGoal ? obj.stretchGoal * 1.1 : obj.dailyGoal * 1.15,
    obj.dailyGoal * 1.15,
    ...viewedWeek.days.map((d) => d.steps || 0),
  );
  const goalLineBottomPct = Math.max(4, Math.min(96, (obj.dailyGoal / maxWeekVal) * 100));
  const peakLineBottomPct = obj.stretchGoal ? Math.max(4, Math.min(96, (obj.stretchGoal / maxWeekVal) * 100)) : null;
  const goalLabelBelow = peakLineBottomPct != null && peakLineBottomPct - goalLineBottomPct < 20;
  const goalLineEl = /** @type {HTMLElement | null} */ (
    main.querySelector('.act-week-goal-line:not(.act-week-peak-line)')
  );
  if (goalLineEl) {
    goalLineEl.style.bottom = `calc(49px + (var(--track-h, 118px) - 4px) * ${(goalLineBottomPct / 100).toFixed(4)})`;
    goalLineEl.classList.toggle('is-below', goalLabelBelow);
  }
  const peakLineEl = /** @type {HTMLElement | null} */ (main.querySelector('.act-week-peak-line'));
  if (peakLineEl && peakLineBottomPct != null) {
    peakLineEl.style.bottom = `calc(49px + (var(--track-h, 118px) - 4px) * ${(peakLineBottomPct / 100).toFixed(4)})`;
  }

  for (const d of viewedWeek.days) {
    const col = main.querySelector(`[data-view-day="${d.key}"]`);
    if (!col) continue;
    col.classList.toggle('has-data', d.logged);
    const valEl = col.querySelector('.act-day-val');
    if (valEl) valEl.textContent = d.logged ? Act.formatCompactSteps(/** @type {number} */ (d.steps)) : '—';
    const barEl = /** @type {HTMLElement | null} */ (col.querySelector('.act-day-bar'));
    if (barEl) {
      const hPct = d.logged ? Math.max(6, Math.min(100, ((d.steps || 0) / maxWeekVal) * 100)) : 0;
      barEl.style.height = `${hPct.toFixed(1)}%`;
      barEl.className = `act-day-bar${d.level != null ? ` act-level-${d.level}` : ''}`;
    }
  }

  const wStreak = Act.weeklyStreak(e, state.settings, viewDate);
  const streakSummaryEl = document.querySelector(
    '[data-collapsible="move.overview.streak"] > .collapsible-head .collapsible-summary',
  );
  if (streakSummaryEl) {
    setHtml(
      streakSummaryEl,
      html`<b>${wStreak.current}</b> ${wStreak.current === 1 ? 'week' : 'weeks'} · best ${wStreak.best}`,
    );
  }
  const streakNumEl = main.querySelector('.act-streak-num');
  if (streakNumEl) {
    streakNumEl.textContent = `${wStreak.current} ${wStreak.current === 1 ? 'week' : 'weeks'}`;
  }

  if (isCardOpen('move.overview.timeline') && (precisionChanged || (!isPastDay && !deferPrecisionRefresh))) {
    mountTimelineForDate(viewDate);
  }
  return true;
}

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
  const ped = getPedometerState();
  const source = moveSource();
  const conflicts = moveConflicts();

  if (!preserveWeek && isValidDateKey(focusKey) && focusKey <= today) {
    state.activityWeekStart = S.weekStart(focusKey);
  } else if (!preserveWeek || !state.activityWeekStart || state.activityWeekStart > currentMonday) {
    state.activityWeekStart = currentMonday;
  }

  const viewedMonday = state.activityWeekStart;
  const selectedDay = viewDate;
  const daySteps = Act.daySteps(e, viewDate);
  const { dayStatus, dayGoalPct, dayBarPct, goalMarkerPct, ringProgress, ringColor, mDay, measured, adjustment } =
    buildHeroMetrics(daySteps, obj, isPastDay, viewDate);
  const thisWeek = Act.weekSummary(e, currentMonday, state.settings, today);
  const viewedWeek =
    viewedMonday === currentMonday ? thisWeek : Act.weekSummary(e, viewedMonday, state.settings, today);
  const wStreak = Act.weeklyStreak(e, state.settings, viewDate);
  const records = Act.activityRecords(e, state.settings, viewDate);
  const ins = Act.activityInsights(e, state.settings, viewDate);

  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = I.greeting(hour, name);
  const pastHeading = dayHeading(viewDate, today);
  const heroMsg = heroMessageText({
    isPastDay,
    daySteps,
    thisWeek,
    obj,
    hasAnyLogged: records.totalLoggedDays > 0,
    ped,
  });
  const adjText = adjustmentNoteText(measured, adjustment);
  const showOptInPrompt =
    !isPastDay &&
    ped.supported &&
    ped.loaded &&
    ped.capabilities.supportedModes.length > 0 &&
    !ped.status.enabled &&
    !isCountingPromptDismissed();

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
  const { pacePillsHtml, weeklyBarColor } = buildWeekPaceState(viewedWeek, obj);

  const prevMonday = S.addDays(viewedMonday, -7);
  const nextMonday = S.addDays(viewedMonday, 7);
  const weekRangeLabel = `${shortDate(viewedWeek.weekStart)} – ${shortDate(viewedWeek.weekEnd)}`;

  const actWeekTitleText = viewedWeek.isCurrentWeek ? 'This week' : `Week of ${shortDate(viewedWeek.weekStart)}`;
  const actWeekSummary = html`<b>${Act.formatSteps(viewedWeek.totalSteps)}</b> / ${Act.formatSteps(obj.weeklySteps)} steps · ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active`;
  const actStreakSummary = html`<b>${wStreak.current}</b> ${wStreak.current === 1 ? 'week' : 'weeks'} · best ${wStreak.best}`;
  const timelineTitleText = isPastDay ? 'Activity breakdown' : 'Activity today';
  const timelineSummaryHtml = timelineSummaryMarkup(measured, daySteps);

  const existingSlot = document.getElementById('move-timeline-slot');
  if (!existingSlot) {
    timelineBoutsOpen = false;
  }
  const preservedTimelineHeight =
    existingSlot &&
    existingSlot.dataset.dateKey === viewDate &&
    existingSlot.querySelector('[data-testid="move-timeline-chart"]')
      ? existingSlot.offsetHeight
      : 0;

  setHtml(
    main,
    html`
  ${connectionBannerHtml()}
  ${conflictBannerHtml(conflicts, today)}

  <section class="hero ${isPastDay ? 'hero-past' : 'hero-activity'} act-hero" data-view-date="${viewDate}">
    <div id="move-status-live" class="sr-only" role="status" aria-live="polite"></div>
    ${
      isPastDay
        ? html`
    ${pastDayBarHtml({
      viewDate,
      today,
      logged: daySteps != null,
      hashFor: activityOverviewHash,
      pickerId: 'act-date-pick',
      pickerLabel: 'Choose overview date',
    })}`
        : ''
    }
    <div class="act-hero-body">
      <div class="act-hero-left">
        <div class="act-hero-head">
          <h1>${isPastDay ? pastHeading : greet}</h1>
          <p class="muted act-hero-date">${longDate(viewDate)}</p>
        </div>
        <button type="button" id="act-today-edit" class="act-hero-count-btn" title="${isPastDay ? 'Tap to log or update steps for this day' : "Tap to log or update today's steps"}">
          <span class="act-hero-count">${daySteps == null ? '—' : Act.formatSteps(daySteps)}</span>
          <span class="act-hero-target">/ ${Act.formatSteps(obj.dailyGoal)} steps</span>
        </button>
        <div class="act-hero-pills">
          ${heroPillsHtml(daySteps, dayStatus, obj)}
        </div>
        <div class="act-hero-progress" aria-hidden="true">
          <div class="act-hero-progress-fill${dayStatus === 'stretch' ? ' is-stretch' : ''}" style="width:${dayBarPct.toFixed(1)}%"></div>
          ${goalMarkerPct != null ? html`<span class="act-hero-progress-marker" style="left:${goalMarkerPct.toFixed(1)}%" title="Daily goal: ${Act.formatSteps(obj.dailyGoal)}"></span>` : ''}
        </div>
        <p class="act-hero-msg">${heroMsg}</p>
        <p id="act-hero-adjustment" class="act-hero-adjustment small" data-testid="move-adjustment-note" ${adjText ? '' : 'hidden'}>${adjText}</p>
        ${countingBarHtml({ isPastDay, ped, mDay, source })}
        ${
          isPastDay
            ? html`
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

  ${
    showOptInPrompt
      ? html`
  <section class="card move-optin-card" id="move-optin-prompt" data-testid="move-optin-prompt">
    <div class="move-optin-text">
      <strong>${ico('smartphone')} Count automatically on this phone</strong>
      <p class="small muted">Counts steps without location. You can still edit the total.</p>
    </div>
    <div class="row">
      <button type="button" class="btn primary btn-sm" id="move-optin-setup">Set up counting</button>
      <button type="button" class="btn btn-sm" id="move-optin-later">Later</button>
    </div>
  </section>`
      : ''
  }

  ${collapsibleCard({
    id: 'move.overview.timeline',
    cardClass: 'move-timeline-card',
    cardId: 'move-timeline-card',
    titleHtml: html`${ico('chart')} ${timelineTitleText}`,
    label: timelineTitleText,
    summaryHtml: timelineSummaryHtml,
    bodyHtml: html`<div id="move-timeline-slot" class="move-tl-slot" data-date-key="${viewDate}"${preservedTimelineHeight > 0 ? html` style="min-height:${preservedTimelineHeight}px"` : ''}></div>`,
  })}

  ${collapsibleCard({
    id: 'move.overview.week',
    cardClass: 'act-week-card',
    titleHtml: html`${ico('activity')} ${actWeekTitleText} <small class="muted collapsible-title-sub">${weekRangeLabel}</small>`,
    label: actWeekTitleText,
    summaryHtml: actWeekSummary,
    headExtraHtml: periodNavHtml({
      unit: 'week',
      ids: { prev: 'act-week-prev', now: 'act-week-now', next: 'act-week-next' },
      showNow: !viewedWeek.isCurrentWeek,
      nextDisabled: nextMonday > currentMonday,
    }),
    bodyHtml: html`
      <div class="act-pace-box">
        <div class="act-pace-top">
          <div class="act-pace-total" data-testid="move-week-total">
            <strong>${Act.formatSteps(viewedWeek.totalSteps)}</strong>
            <span class="muted">/ ${Act.formatSteps(obj.weeklySteps)} steps</span>
            ${obj.showDistance && viewedWeek.totalSteps > 0 ? html`<span class="small muted">· ~${Act.formatDistance(viewedWeek.totalSteps, obj)}</span>` : ''}
          </div>
          <div class="act-pace-pills">
            ${pacePillsHtml}
          </div>
        </div>
        ${progressBar(viewedWeek.progress, weeklyBarColor)}
      </div>

      <div class="act-week-strip">
        ${
          peakLineBottomPct != null
            ? html`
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
            return html`<button type="button" class="${colCls}" data-view-day="${d.key}" title="${tip}" ${d.isFuture ? 'disabled' : ''}>
            <span class="act-day-val">${d.logged ? Act.formatCompactSteps(d.steps) : '—'}</span>
            <span class="act-day-track">
              <span class="act-day-bar ${barCls}" style="height:${hPct.toFixed(1)}%"></span>
            </span>
            <span class="act-day-lbl">
              <strong>${DOW_SHORT[d.dowIndex]}</strong>
              <small>${S.fromKey(d.key).getDate()}</small>
            </span>
          </button>`;
          })}
      </div>

      <div class="act-week-foot">
        <span class="small muted">Tap any day bar to view that day on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  ${collapsibleCard({
    id: 'move.overview.streak',
    cardClass: 'act-streak-card',
    titleHtml: html`${ico('flame')} Weekly consistency`,
    label: 'Weekly consistency',
    summaryHtml: actStreakSummary,
    bodyHtml: html`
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
          titleHtml: html`${ico('bulb')} Move insights`,
          label: 'Move insights',
          summaryHtml: `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}`,
          bodyHtml: html`<ul class="insights">${ins.map((i) => html`<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${i.text}</li>`)}</ul>`,
        })
      : ''
  }`,
  );

  wireCollapsibles(main, {
    'move.overview.timeline': () => {
      mountTimelineForDate(viewDate);
    },
  });
  if (isCardOpen('move.overview.timeline')) {
    mountTimelineForDate(viewDate);
  }
  wireDayPicker('act-date-pick', activityOverviewHash);

  const openEditor = (k) =>
    openStepsModal({
      key: k,
      onSaved: () => renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true }),
    });

  /** @type {HTMLElement} */ (document.getElementById('act-today-edit')).onclick = () => openEditor(viewDate);
  /** @type {HTMLElement} */ (document.getElementById('act-today-ring')).onclick = () => openEditor(viewDate);
  /** @type {HTMLElement} */ (document.getElementById('act-today-btn')).onclick = () => openEditor(viewDate);

  const pauseBtn = document.getElementById('move-pause-btn');
  if (pauseBtn) {
    pauseBtn.onclick = async () => {
      pauseBtn.setAttribute('disabled', 'true');
      const res = await pauseCountingOnThisPhone();
      if (res?.ok) {
        announceMoveStatus('Step counting paused');
        toast('Step counting paused');
      } else {
        announceMoveStatus('Could not pause step counting');
        toast('Could not pause step counting', 'error');
      }
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    };
  }

  const resumeBtn = document.getElementById('move-resume-btn');
  if (resumeBtn) {
    resumeBtn.onclick = async () => {
      resumeBtn.setAttribute('disabled', 'true');
      const res = await resumeCountingOnThisPhone();
      if (res?.ok && res?.running) {
        announceMoveStatus('Step counting resumed');
        toast('Step counting resumed');
      } else {
        announceMoveStatus('Could not resume step counting');
        toast('Could not resume step counting', 'error');
      }
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    };
  }

  const setupBtn = document.getElementById('move-optin-setup');
  if (setupBtn) {
    setupBtn.onclick = () => {
      openCountingSetupModal({
        onComplete: () => {
          announceMoveStatus('Automatic step counting enabled');
          renderActivityOverview(null, { preserveWeek: true });
        },
      });
    };
  }

  const laterBtn = document.getElementById('move-optin-later');
  if (laterBtn) {
    laterBtn.onclick = () => {
      dismissCountingPrompt();
      document.getElementById('move-optin-prompt')?.remove();
    };
  }

  main.querySelectorAll('[data-conflict-action]').forEach((/** @type {DataElement} */ btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.conflictId;
      const action = btn.dataset.conflictAction;
      if (!id || (action !== 'keep_server' && action !== 'apply_mine')) return;
      btn.setAttribute('disabled', 'true');
      try {
        await resolveMoveConflict(id, action);
        toast(action === 'apply_mine' ? 'Applied your edit' : 'Kept server value');
        renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
      } catch (err) {
        toast(`Could not resolve conflict: ${err.message}`, 'error');
        btn.removeAttribute('disabled');
      }
    };
  });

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
