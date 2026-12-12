// @ts-check
// The Sleep dashboard (#/dashboard and #/dashboard/<date>): today's or a past day's score, metrics and streaks.
import * as A from '../../../shared/assisted.js';
import * as I from '../../../shared/insights.js';
import * as S from '../../../shared/stats.js';
import { hideTooltip, ring, showTooltip } from '../../charts.js';
import { dashboardHash, entries, isLogged, saveEntries } from '../../core/data.js';
import { isValidDateKey, longDate, shortDate, todayKey } from '../../core/dates.js';
import { esc, main } from '../../core/dom.js';
import { isCardOpen } from '../../core/prefs.js';
import { state } from '../../core/state.js';
import { collapsibleCard, wireCollapsibles } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { progressBar } from '../../ui/progress.js';
import { closeStampModal, openSleepScreenModal, showStampConfirm } from '../../ui/stamp-modal.js';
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
  );
  const trackedNights = recentDebt.filter((d) => d.hours != null).length;
  const debt = trackedNights ? /** @type {{ debt: number }} */ (recentDebt.at(-1)).debt : null;
  const weekStartKey = S.weekStart(viewDate);
  const weekKeys = S.dateRange(weekStartKey, viewDate);
  const week = S.periodSummary(e, weekKeys, state.settings);
  const name = state.settings.profile.name;
  const now = new Date();
  const hour = now.getHours();
  const nowHHMM = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const quickAction = isPastDay ? null : A.quickStampAction(e, { today, hour, time: nowHHMM });
  const quickIcon = quickAction?.mode === 'wake' ? 'sun' : quickAction?.mode === 'outOfBed' ? 'outOfBed' : 'moonStars';

  const yesterday = S.addDays(today, -1);
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  const pastHeading =
    viewDate === yesterday
      ? 'Yesterday'
      : viewDate === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(viewDate);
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
  const glanceHeaderLink = `<a href="#/log/${viewDate}" class="small glance-link">${hasGlanceData ? 'Edit log →' : isPastDay ? 'Log day →' : 'Log today →'}</a>`;
  const weekCardTitle = isPastDay ? `Week of ${shortDate(weekStartKey)}` : 'This week';
  const hmEndDate = viewDate >= S.addDays(today, -364) ? today : viewDate;
  const hmTitle =
    hmEndDate === today ? 'Sleep score – last 12 months' : `Sleep score – 12 months to ${shortDate(hmEndDate)}`;

  const heroHtml = isPastDay
    ? `<section class="hero hero-past">
      <div class="hero-main">
        <div class="hero-past-bar">
          <span class="hero-past-badge">${ico('history')} ${hasDayData ? 'Previously logged day' : 'Past day'}</span>
          <div class="hero-day-nav">
            <a class="btn hero-ghost btn-sm" href="${dashboardHash(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
            <input type="date" id="dash-date-pick" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="Choose dashboard date">
            <a class="btn hero-ghost btn-sm" href="${dashboardHash(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
          </div>
        </div>
        <h1>${esc(pastHeading)}</h1>
        <p class="muted">${longDate(viewDate)}</p>
        <p class="motivation">${pastMessage}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/assist/${viewDate}">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/log/${viewDate}">${hasDayData ? `${ico('edit')} Edit this day` : `${ico('plus')} Full form`}</a>
          <a class="btn hero-ghost big" href="#/dashboard">${ico('arrowLeft')} Back to today</a>
        </div>
      </div>
    </section>`
    : `<section class="hero hero-sleep${quickAction ? ' hero-split' : ''}">
      <div class="hero-main">
        <h1>${greet}${name ? `, ${esc(name)}` : ''}</h1>
        <p class="muted">${longDate(today)}</p>
        <p class="motivation">${I.motivationMessage(ctx)}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/assist">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/log/${today}">${isLogged(today) ? `${ico('edit')} Edit today` : `${ico('plus')} Full form`}</a>
        </div>
      </div>
      ${
        quickAction
          ? `
      <div class="hero-quick">
        <button type="button" id="quick-stamp" class="quick-stamp quick-stamp-${quickAction.mode}">
          <span class="quick-stamp-ico">${ico(quickIcon)}</span>
          <span class="quick-stamp-text">
            <strong>${esc(quickAction.label)}</strong>
            <small>${esc(quickAction.sub)}</small>
          </span>
        </button>
      </div>`
          : ''
      }
    </section>`;

  const metricsSummary =
    [
      dayScoreVal != null ? `Score <b>${dayScoreVal}</b>` : null,
      usualSleep != null ? `Sleep <b>${S.formatHours(usualSleep)}</b>` : null,
      debt != null ? `Debt <b>${debt < 0 ? S.formatHours(debt) : '0h'}</b>` : null,
      usualWake != null ? `Wake <b>${S.formatMinutes(usualWake)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'No recent data';
  const glanceMetrics = glanceKey ? S.dayMetrics(e, glanceKey) : null;
  const glanceSummary = glanceKey
    ? [
        glanceMetrics?.sleepHours != null ? `<b>${S.formatHours(glanceMetrics.sleepHours)}</b>` : null,
        glanceMetrics?.bedtime != null ? `Bed ${S.formatBedtime(glanceMetrics.bedtime)}` : null,
        glanceMetrics?.wake != null ? `Wake ${S.formatMinutes(glanceMetrics.wake)}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Partial log'
    : 'Not logged yet';
  const weekLoggedPill = `<span class="pill week-logged${weekKeys.length && week.logged >= weekKeys.length ? ' is-complete' : ''}">${ico('edit')} ${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${weekKeys.length && week.logged >= weekKeys.length ? ` ${ico('check')}` : ''}</span>`;
  const weekSummary = `${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${week.score != null ? ` · avg <b>${Math.round(week.score)}</b>` : ''}`;
  const hmSummary = recent14.score != null ? `14-day avg <b>${Math.round(recent14.score)}</b>` : 'Last 12 months';
  const streaksSummary = `Sleep goal: <b>${ctx.streaks.sleep.current}</b> ${ctx.streaks.sleep.current === 1 ? 'night' : 'nights'} · best ${ctx.streaks.sleep.best}`;
  const insightsSummary = [
    focus ? `Focus: ${esc(focus.label)}` : null,
    ins.length ? `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  main.innerHTML = `
  ${connectionBannerHtml()}
  ${heroHtml}

  ${collapsibleCard({
    id: 'sleep.dash.metrics',
    cardClass: 'kpi-group-card',
    titleHtml: `${ico('dashboard')} Key metrics`,
    label: 'Key metrics',
    summaryHtml: metricsSummary,
    bodyHtml: `
      <div class="grid cards4 kpi-subgrid">
        <div class="kpi-tile">
          <h4>${esc(scoreCardTitle)}</h4>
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
      titleHtml: `${ico('eye')} ${esc(glanceTitle)}`,
      label: glanceTitle,
      summaryHtml: glanceSummary,
      headExtraHtml: glanceHeaderLink,
      bodyHtml: glanceKey
        ? glance(glanceKey, e)
        : `<div class="glance-empty">
            <span class="glance-empty-ico">${ico('moon')}</span>
            <p class="glance-empty-title">No sleep data logged for ${isPastDay ? (viewDate === yesterday ? 'yesterday' : shortDate(viewDate)) : 'today'} yet</p>
            <p class="muted small">${
              isPastDay
                ? `Log that night’s sleep to see its breakdown.${ctx.lastLogged ? ` Latest logged day before this: <a href="${dashboardHash(ctx.lastLogged)}">${shortDate(ctx.lastLogged)}</a>.` : ''}`
                : 'Record last night’s bedtime and this morning’s wake-up to see today’s breakdown.'
            }</p>
            <div class="glance-empty-actions">
              <a class="btn btn-sm primary" href="#/assist${isPastDay ? `/${viewDate}` : ''}">${ico('sparkles')} Assisted fill</a>
              <a class="btn btn-sm" href="#/log/${viewDate}">${ico('plus')} Full form</a>
            </div>
          </div>`,
    })}
    ${collapsibleCard({
      id: 'sleep.dash.week',
      tag: 'div',
      cardClass: 'week-card',
      titleHtml: `${ico('target')} ${esc(weekCardTitle)}`,
      label: weekCardTitle,
      summaryHtml: weekSummary,
      headExtraHtml: weekLoggedPill,
      bodyHtml: weeklyObjectives(week, weekKeys, e),
    })}
  </section>

  ${collapsibleCard({
    id: 'sleep.dash.heatmap',
    titleHtml: `${ico('calendar')} ${esc(hmTitle)}`,
    label: hmTitle,
    summaryHtml: hmSummary,
    headExtraHtml: SLEEP_HEATMAP_LEGEND,
    bodyHtml: '<div id="hm" class="scroll-x"></div>',
  })}

  ${collapsibleCard({
    id: 'sleep.dash.streaks',
    titleHtml: `${ico('flame')} Streaks`,
    label: 'Streaks',
    summaryHtml: streaksSummary,
    bodyHtml: streakList(ctx),
  })}

  ${collapsibleCard({
    id: 'sleep.dash.insights',
    titleHtml: `${ico('bulb')} Insights`,
    label: 'Insights',
    summaryHtml: insightsSummary,
    bodyHtml: `
      ${focus ? `<div class="focus"><b>Focus of the week: ${esc(focus.label)}</b> <span class="muted">(avg ${focus.score}/100)</span><p>${esc(focus.tip)}</p></div>` : ''}
      ${ins.length ? `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>` : !focus ? '<p class="muted">Keep logging for a couple of weeks to unlock personalised insights.</p>' : ''}`,
  })}`;

  const dashDatePick = document.getElementById('dash-date-pick');
  if (dashDatePick) {
    dashDatePick.onchange = (/** @type {Event & { target: HTMLInputElement }} */ ev) => {
      if (ev.target.value) location.hash = dashboardHash(ev.target.value);
    };
  }

  const drawHeatmap = () =>
    renderSleepHeatmap(document.getElementById('hm'), { endDate: hmEndDate, selectedKey: isPastDay ? viewDate : null });
  wireCollapsibles(main, {
    'sleep.dash.heatmap': drawHeatmap,
  });

  const quickBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('quick-stamp'));
  if (quickBtn && quickAction) {
    const getLiveTime = () => {
      const clickNow = new Date();
      return `${String(clickNow.getHours()).padStart(2, '0')}:${String(clickNow.getMinutes()).padStart(2, '0')}`;
    };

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
      let detailHtml = '';
      if (liveAction.mode === 'outOfBed') {
        const wakeMin = S.toMinutes(updatedEntry.wake);
        const outMin = S.toMinutes(updatedEntry.outOfBed);
        if (wakeMin != null && outMin != null) {
          const diff = outMin - wakeMin;
          if (diff === 0) detailHtml = `${ico('clock')} Right out of bed`;
          else if (diff > 0 && diff < 360) detailHtml = `${ico('clock')} ${diff} min after wake-up`;
        }
      } else if (liveAction.mode === 'sleep') {
        const parts = [];
        if (delayMin > 0) parts.push(`${ico('clock')} In ${delayMin} min`);
        if (extra?.screenInBedMin === 0) parts.push(`${ico('noScreen')} No screen in bed`);
        else if (extra?.screenInBedMin > 0)
          parts.push(`${ico('screen')} Screen: ${/** @type {Record<string, any>} */ (extra).screenInBedMin} min`);
        else if (extra?.screenInBedPending) parts.push(`${ico('screen')} Screen time: ask tomorrow`);
        detailHtml = parts.join(' · ');
      }
      showStampConfirm({ mode: liveAction.mode, time: liveAction.time, detailHtml });
    };

    const openSleepFlow = ({ startWithDefer = false } = {}) => {
      quickBtn.disabled = true;
      const clickTime = getLiveTime();
      openSleepScreenModal({
        time: clickTime,
        startWithDefer,
        onComplete: async ({ time: chosenTime, delayMin, screenInBedMin, screenInBedPending }) => {
          const liveAction = { ...quickAction, time: chosenTime };
          const extra =
            screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
          await commitQuickStamp(liveAction, extra, { delayMin });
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
      const liveAction = { ...quickAction, time: getLiveTime() };
      try {
        await commitQuickStamp(liveAction);
      } catch (err) {
        quickBtn.disabled = false;
        toast(`Could not save: ${esc(err.message)}`, 'error');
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
  return `<div class="streaks">${rows
    .map(
      ([i, l, s]) => `<div class="streak-row"><span>${i} ${esc(l)}</span>
    <span class="streak-val">${s.current ? `${ico('flame')} <b>${s.current}</b>` : '<span class="muted">0</span>'} <span class="muted small">best ${s.best}</span></span>
    ${progressBar(s.current / max, s.current && s.current >= s.best ? STATUS_COLOR.ideal : 'var(--accent)')}</div>`,
    )
    .join('')}</div>`;
}
