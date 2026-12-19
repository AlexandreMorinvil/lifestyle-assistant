// @ts-check
// The Sleep dashboard (#/sleep/dashboard and #/sleep/dashboard/<date>): today's or a past day's score, metrics and streaks.
import * as A from '../../../shared/assisted.js';
import * as I from '../../../shared/insights.js';
import * as S from '../../../shared/stats.js';
import { hideTooltip, ring, showTooltip } from '../../charts.js';
import { dashboardHash, entries, isLogged, saveEntries } from '../../core/data.js';
import { clockTime, dayHeading, isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { html, joinHtml, main, setHtml } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { pastDayBarHtml, wireDayPicker } from '../../ui/period-nav.js';
import { progressBar } from '../../ui/progress.js';
import {
  bedtimeConfirmDetail,
  closeStampModal,
  openSleepScreenModal,
  showStampConfirm,
  sleepScreenFields,
} from '../../ui/stamp-modal.js';
import { connectionBannerHtml } from '../../ui/sync-status.js';
import { toast } from '../../ui/toast.js';
import { glance } from './glance.js';
import { SLEEP_HEATMAP_LEGEND, renderSleepHeatmap } from './heatmap.js';
import { STATUS_COLOR, STATUS_TEXT, scoreColor } from './metrics.js';
import { dayMarkerTooltip, weeklyObjectives } from './week.js';

/** @typedef {import('../../../shared/types.js').Tier} Tier */

export function renderDashboard(dateKey) {
  const today = todayKey();
  const viewDate = isValidDateKey(dateKey) && dateKey < today ? dateKey : today;
  const isPastDay = viewDate !== today;
  const e = S.entriesUpTo(entries(), viewDate);
  const ctx = I.buildContext(e, state.settings, viewDate);
  const hasDayData = S.hasSleepData(e[viewDate]) || S.hasNightLog(e, viewDate);
  const hasGlanceData = S.hasNightLog(e, viewDate) || Boolean(e[S.addDays(viewDate, -1)]?.screenInBedPending);
  const glanceKey = hasGlanceData ? viewDate : null;
  const dayScoreVal = ctx.scores[viewDate];
  const focus = I.weeklyFocus(e, state.settings, viewDate);
  const ins = I.insights(e, state.settings, viewDate);
  const obj = state.settings.objectives;
  const recent14Keys = S.dateRange(S.addDays(viewDate, -13), viewDate);
  const recent14 = S.periodSummary(e, recent14Keys, state.settings);
  const usualSleep = recent14.sleepHours;
  const usualSleepStatus = S.tierStatus(usualSleep, S.tiers(obj, 'sleepHours'));
  const usualWake = recent14.wake;
  const usualWakeStatus = S.tierStatus(usualWake, S.tiers(obj, 'wake'));
  const wakeGoal = /** @type {Tier} */ (S.tiers(obj, 'wake')).goal;
  const recentDebt = S.sleepDebtSeries(
    e,
    S.dateRange(S.addDays(viewDate, -14), S.addDays(viewDate, -1)),
    obj.sleepNeed ?? 7,
    S.napOptions(state.settings),
  );
  const trackedNights = recentDebt.filter((d) => d.hours != null).length;
  const debt = trackedNights ? /** @type {{ debt: number }} */ (recentDebt.at(-1)).debt : null;
  const weekStartKey = S.weekStart(viewDate);
  const weekKeys = S.dateRange(weekStartKey, viewDate);
  const week = S.periodSummary(e, weekKeys, state.settings);
  const name = state.settings.profile.name;
  const now = new Date();
  const hour = now.getHours();
  const greet = I.greeting(hour, name);
  const quickAction = isPastDay ? null : A.quickStampAction(e, { today, hour, time: clockTime(now) });
  const quickIcon = quickAction?.mode === 'wake' ? 'sun' : quickAction?.mode === 'outOfBed' ? 'outOfBed' : 'moonStars';

  const yesterday = S.addDays(today, -1);
  const pastHeading = dayHeading(viewDate, today);
  const pastMessage = hasDayData
    ? 'You are viewing a previously logged day — statistics below are calculated as of this date. You can still edit or use assisted fill to update it.'
    : 'You are viewing a past day (not logged yet) — statistics below are calculated as of this date. You can still edit or use assisted fill to fill it in.';
  const scoreCardTitle = !isPastDay
    ? "Today's sleep score"
    : viewDate === yesterday
      ? "Yesterday's sleep score"
      : `${shortDate(viewDate)} score`;
  const glanceTitle = !isPastDay
    ? 'Today at a glance'
    : viewDate === yesterday
      ? 'Yesterday at a glance'
      : `${shortDate(viewDate)} at a glance`;
  const glanceHeaderLink = html`<a href="#/sleep/log/${viewDate}" class="small glance-link">${hasGlanceData ? 'Edit log →' : isPastDay ? 'Log day →' : 'Log today →'}</a>`;
  const weekCardTitle = isPastDay ? `Week of ${shortDate(weekStartKey)}` : 'This week';
  const hmEndDate = viewDate >= S.addDays(today, -364) ? today : viewDate;
  const hmTitle =
    hmEndDate === today ? 'Sleep score – last 12 months' : `Sleep score – 12 months to ${shortDate(hmEndDate)}`;

  const heroHtml = isPastDay
    ? html`<section class="hero hero-past">
      <div class="hero-main">
        ${pastDayBarHtml({
          viewDate,
          today,
          logged: hasDayData,
          hashFor: dashboardHash,
          pickerId: 'dash-date-pick',
          pickerLabel: 'Choose dashboard date',
        })}
        <h1>${pastHeading}</h1>
        <p class="muted">${longDate(viewDate)}</p>
        <p class="motivation">${pastMessage}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/sleep/assist/${viewDate}">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/sleep/log/${viewDate}">${hasDayData ? html`${ico('edit')} Edit this day` : html`${ico('plus')} Full form`}</a>
          <a class="btn hero-ghost big" href="#/sleep/dashboard">${ico('arrowLeft')} Back to today</a>
        </div>
      </div>
    </section>`
    : html`<section class="hero hero-sleep${quickAction ? ' hero-split' : ''}">
      <div class="hero-main">
        <h1>${greet}</h1>
        <p class="muted">${longDate(today)}</p>
        <p class="motivation">${I.motivationMessage(ctx)}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/sleep/assist">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/sleep/log/${today}">${isLogged(today) ? html`${ico('edit')} Edit today` : html`${ico('plus')} Full form`}</a>
        </div>
      </div>
      ${
        quickAction
          ? html`
      <div class="hero-quick">
        <button type="button" id="quick-stamp" class="quick-stamp quick-stamp-${quickAction.mode}">
          <span class="quick-stamp-ico">${ico(quickIcon)}</span>
          <span class="quick-stamp-text">
            <strong>${quickAction.label}</strong>
            <small>${quickAction.sub}</small>
          </span>
        </button>
      </div>`
          : ''
      }
    </section>`;

  const metricParts = [
    dayScoreVal != null ? html`Score <b>${dayScoreVal}</b>` : null,
    usualSleep != null ? html`Sleep <b>${S.formatHours(usualSleep)}</b>` : null,
    debt != null ? html`Debt <b>${debt < 0 ? S.formatHours(debt) : '0h'}</b>` : null,
    usualWake != null ? html`Wake <b>${S.formatMinutes(usualWake)}</b>` : null,
  ].filter(Boolean);
  const metricsSummary = metricParts.length ? joinHtml(metricParts, ' · ') : 'No recent data';
  const glanceMetrics = glanceKey ? S.dayMetrics(e, glanceKey, S.napOptions(state.settings)) : null;
  const glanceParts = glanceKey
    ? [
        glanceMetrics?.sleepHours != null ? html`<b>${S.formatHours(glanceMetrics.sleepHours)}</b>` : null,
        glanceMetrics?.bedtime != null ? `Bed ${S.formatBedtime(glanceMetrics.bedtime)}` : null,
        glanceMetrics?.wake != null ? `Wake ${S.formatMinutes(glanceMetrics.wake)}` : null,
      ].filter(Boolean)
    : [];
  const glanceSummary = !glanceKey
    ? 'Not logged yet'
    : glanceParts.length
      ? joinHtml(glanceParts, ' · ')
      : 'Partial log';
  const weekLoggedPill = html`<span class="pill week-logged${weekKeys.length && week.logged >= weekKeys.length ? ' is-complete' : ''}">${ico('edit')} ${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${weekKeys.length && week.logged >= weekKeys.length ? html` ${ico('check')}` : ''}</span>`;
  const weekSummary = html`${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${week.score != null ? html` · avg <b>${Math.round(week.score)}</b>` : ''}`;
  const hmSummary = recent14.score != null ? html`14-day avg <b>${Math.round(recent14.score)}</b>` : 'Last 12 months';
  const streaksSummary = html`Sleep goal: <b>${ctx.streaks.sleep.current}</b> ${ctx.streaks.sleep.current === 1 ? 'night' : 'nights'} · best ${ctx.streaks.sleep.best}`;
  const insightsSummary = joinHtml(
    [
      focus ? `Focus: ${focus.label}` : null,
      ins.length ? `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}` : null,
    ].filter(Boolean),
    ' · ',
  );

  setHtml(
    main,
    html`
  ${connectionBannerHtml()}
  ${heroHtml}

  ${collapsibleCard({
    id: 'sleep.dash.metrics',
    cardClass: 'kpi-group-card',
    titleHtml: html`${ico('dashboard')} Key metrics`,
    label: 'Key metrics',
    summaryHtml: metricsSummary,
    bodyHtml: html`
      <div class="grid cards4 kpi-subgrid">
        <div class="kpi-tile">
          <h4>${scoreCardTitle}</h4>
          ${ring((dayScoreVal ?? 0) / 100, { label: dayScoreVal ?? '—', sub: dayScoreVal == null ? 'not logged' : '/ 100', color: scoreColor(dayScoreVal) })}
        </div>
        <div class="kpi-tile">
          <h4>Usual sleep time</h4>
          <div class="big-number" style="color:${usualSleepStatus ? STATUS_COLOR[usualSleepStatus] : 'var(--muted)'}">${ico('bed')} ${S.formatHours(usualSleep)}</div>
          <p class="small muted">${usualSleep == null ? 'no nights tracked in the last 14 days' : `${STATUS_TEXT[usualSleepStatus]} · 14-day avg · goal ${S.formatHours(obj.sleepHours.goal)}`}</p>
        </div>
        <div class="kpi-tile">
          <h4>Sleep debt</h4>
          <div class="big-number" style="color:${debt == null ? 'var(--muted)' : debt <= -5 ? STATUS_COLOR.critical : debt < 0 ? STATUS_COLOR.warning : STATUS_COLOR.ideal}">${ico('battery')} ${debt == null ? '—' : debt < 0 ? S.formatHours(debt) : '0h'}</div>
          <p class="small muted">${debt == null ? 'no nights tracked in the last 2 weeks' : `last 14 nights · need ${obj.sleepNeed ?? 7}h/night`}</p>
        </div>
        <div class="kpi-tile">
          <h4>Usual wake-up time</h4>
          <div class="big-number" style="color:${usualWakeStatus ? STATUS_COLOR[usualWakeStatus] : 'var(--muted)'}">${ico('sunrise')} ${S.formatMinutes(usualWake)}</div>
          <p class="small muted">${usualWake == null ? 'no wake-ups tracked in the last 14 days' : `${STATUS_TEXT[usualWakeStatus]} · 14-day avg · goal ≤ ${S.formatMinutes(wakeGoal)}`}</p>
        </div>
      </div>`,
  })}

  <section class="grid cards2">
    ${collapsibleCard({
      id: 'sleep.dash.glance',
      tag: 'div',
      cardClass: 'glance-card',
      titleHtml: html`${ico('eye')} ${glanceTitle}`,
      label: glanceTitle,
      summaryHtml: glanceSummary,
      headExtraHtml: glanceHeaderLink,
      bodyHtml: glanceKey
        ? glance(glanceKey, e)
        : html`<div class="glance-empty">
            <span class="glance-empty-ico">${ico('moon')}</span>
            <p class="glance-empty-title">No sleep data logged for ${isPastDay ? (viewDate === yesterday ? 'yesterday' : shortDate(viewDate)) : 'today'} yet</p>
            <p class="muted small">${
              isPastDay
                ? html`Log that night’s sleep to see its breakdown.${ctx.lastLogged ? html` Latest logged day before this: <a href="${dashboardHash(ctx.lastLogged)}">${shortDate(ctx.lastLogged)}</a>.` : ''}`
                : 'Record last night’s bedtime and this morning’s wake-up to see today’s breakdown.'
            }</p>
            <div class="glance-empty-actions">
              <a class="btn btn-sm primary" href="#/sleep/assist${isPastDay ? `/${viewDate}` : ''}">${ico('sparkles')} Assisted fill</a>
              <a class="btn btn-sm" href="#/sleep/log/${viewDate}">${ico('plus')} Full form</a>
            </div>
          </div>`,
    })}
    ${collapsibleCard({
      id: 'sleep.dash.week',
      tag: 'div',
      cardClass: 'week-card',
      titleHtml: html`${ico('target')} ${weekCardTitle}`,
      label: weekCardTitle,
      summaryHtml: weekSummary,
      headExtraHtml: weekLoggedPill,
      bodyHtml: weeklyObjectives(week, weekKeys, e),
    })}
  </section>

  ${collapsibleCard({
    id: 'sleep.dash.heatmap',
    titleHtml: html`${ico('calendar')} ${hmTitle}`,
    label: hmTitle,
    summaryHtml: hmSummary,
    headExtraHtml: SLEEP_HEATMAP_LEGEND,
    bodyHtml: html`<div id="hm" class="scroll-x"></div>`,
  })}

  ${collapsibleCard({
    id: 'sleep.dash.streaks',
    titleHtml: html`${ico('flame')} Streaks`,
    label: 'Streaks',
    summaryHtml: streaksSummary,
    bodyHtml: streakList(ctx),
  })}

  ${collapsibleCard({
    id: 'sleep.dash.insights',
    titleHtml: html`${ico('bulb')} Insights`,
    label: 'Insights',
    summaryHtml: insightsSummary,
    bodyHtml: html`
      ${focus ? html`<div class="focus"><b>Focus of the week: ${focus.label}</b> <span class="muted">(avg ${focus.score}/100)</span><p>${focus.tip}</p></div>` : ''}
      ${ins.length ? html`<ul class="insights">${ins.map((i) => html`<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${i.text}</li>`)}</ul>` : !focus ? html`<p class="muted">Keep logging for a couple of weeks to unlock personalised insights.</p>` : ''}`,
  })}`,
  );

  wireDayPicker('dash-date-pick', dashboardHash);

  const drawHeatmap = () =>
    renderSleepHeatmap(document.getElementById('hm'), { endDate: hmEndDate, selectedKey: isPastDay ? viewDate : null });
  wireCollapsibles(main, {
    'sleep.dash.heatmap': drawHeatmap,
  });

  const quickBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('quick-stamp'));
  if (quickBtn && quickAction) {
    /**
     * Saves the stamp, re-renders the dashboard and shows the confirmation.
     * @param {import('../../../shared/assisted.js').QuickStampAction} liveAction
     * @param {Record<string, any> | null} [extra] Fields saved with it, like `{ screenInBedMin }`.
     * @param {{ delayMin?: number }} [options] `delayMin`: how long after the stamp the user expects to sleep.
     */
    const commitQuickStamp = async (liveAction, extra = null, { delayMin = 0 } = {}) => {
      const { key: targetKey, entry: updatedEntry } = A.applyQuickStamp(entries(), liveAction, extra);
      await saveEntries({ [targetKey]: updatedEntry });
      closeStampModal({ cancelled: false });
      renderDashboard();
      /** @type {import('../../core/dom.js').Markup} */
      let detailHtml = '';
      if (liveAction.mode === 'outOfBed') {
        const wakeMin = S.toMinutes(updatedEntry.wake);
        const outMin = S.toMinutes(updatedEntry.outOfBed);
        if (wakeMin != null && outMin != null) {
          const diff = outMin - wakeMin;
          if (diff === 0) detailHtml = html`${ico('clock')} Right out of bed`;
          else if (diff > 0 && diff < 360) detailHtml = html`${ico('clock')} ${diff} min after wake-up`;
        }
      } else if (liveAction.mode === 'sleep') {
        detailHtml = bedtimeConfirmDetail(delayMin, extra);
      }
      showStampConfirm({ mode: liveAction.mode, time: liveAction.time, detailHtml });
    };

    const openSleepFlow = ({ startWithDefer = false } = {}) => {
      quickBtn.disabled = true;
      const clickTime = clockTime();
      openSleepScreenModal({
        time: clickTime,
        startWithDefer,
        onComplete: async (answer) => {
          const liveAction = { ...quickAction, time: answer.time };
          await commitQuickStamp(liveAction, sleepScreenFields(answer), { delayMin: answer.delayMin });
          return true;
        },
        onCancel: () => {
          quickBtn.disabled = false;
        },
      });
    };

    let longPressTriggered = false;
    if (quickAction.mode === 'sleep') {
      const HOLD_MS = 480;
      quickBtn.style.setProperty('--hold-ms', `${HOLD_MS}ms`);
      /** @type {ReturnType<typeof setTimeout> | null} */
      let holdTimer = null;
      let startX = 0;
      let startY = 0;
      /** @type {number | null} */
      let activePointerId = null;

      const clearHold = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
        activePointerId = null;
        quickBtn.classList.remove('is-holding');
      };

      quickBtn.addEventListener('pointerdown', (ev) => {
        if (quickBtn.disabled) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        longPressTriggered = false;
        activePointerId = ev.pointerId;
        startX = ev.clientX;
        startY = ev.clientY;
        quickBtn.classList.add('is-holding');
        holdTimer = setTimeout(() => {
          clearHold();
          longPressTriggered = true;
          navigator.vibrate?.(20);
          openSleepFlow({ startWithDefer: true });
        }, HOLD_MS);
      });
      quickBtn.addEventListener('pointermove', (ev) => {
        if (activePointerId !== ev.pointerId || !holdTimer) return;
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) clearHold();
      });
      quickBtn.addEventListener('pointerup', clearHold);
      quickBtn.addEventListener('pointercancel', clearHold);
      quickBtn.addEventListener('pointerleave', clearHold);
      quickBtn.addEventListener('contextmenu', (ev) => ev.preventDefault());
    }

    quickBtn.onclick = async () => {
      if (longPressTriggered) {
        longPressTriggered = false;
        return;
      }
      if (quickAction.mode === 'sleep') {
        openSleepFlow({ startWithDefer: false });
        return;
      }
      quickBtn.disabled = true;
      const liveAction = { ...quickAction, time: clockTime() };
      try {
        await commitQuickStamp(liveAction);
      } catch (err) {
        quickBtn.disabled = false;
        toast(`Could not save: ${err.message}`, 'error');
      }
    };
  }

  const weekCard = main.querySelector('.week-card');
  if (weekCard) {
    const openMarker = (/** @type {HTMLElement} */ el) => {
      const rect = el.getBoundingClientRect();
      showTooltip(
        dayMarkerTooltip(el.dataset.day, el.dataset.metric, e, viewDate),
        rect.left + rect.width / 2,
        rect.top,
        { centered: true, flipBelowY: rect.bottom },
      );
    };
    weekCard.querySelectorAll('.bar-marker[data-day]').forEach((/** @type {HTMLElement} */ el) => {
      el.addEventListener('mouseenter', () => openMarker(el));
      el.addEventListener('focus', () => openMarker(el));
      el.addEventListener('mouseleave', hideTooltip);
      el.addEventListener('blur', hideTooltip);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        hideTooltip();
        location.hash = dashboardHash(el.dataset.day);
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          hideTooltip();
          location.hash = dashboardHash(el.dataset.day);
        }
      });
    });
  }

  if (isCardOpen('sleep.dash.heatmap')) {
    drawHeatmap();
  }
}

function streakList(ctx) {
  const st = ctx.streaks;
  const rows = [
    [ico('bed'), 'Sleep goal reached', st.sleep],
    [ico('moon'), 'In bed on time', st.bedtime],
    [ico('noScreen'), 'No screens in bed', st.noScreen],
    [ico('edit'), 'Logging', st.logging],
  ];
  const max = Math.max(7, ...rows.map((r) => r[2]?.best || 0));
  return html`<div class="streaks">${rows.map(
    ([i, l, s]) => html`<div class="streak-row"><span>${i} ${l}</span>
    <span class="streak-val">${s.current ? html`${ico('flame')} <b>${s.current}</b>` : html`<span class="muted">0</span>`} <span class="muted small">best ${s.best}</span></span>
    ${progressBar(s.current / max, s.current && s.current >= s.best ? STATUS_COLOR.ideal : 'var(--accent)')}</div>`,
  )}</div>`;
}
