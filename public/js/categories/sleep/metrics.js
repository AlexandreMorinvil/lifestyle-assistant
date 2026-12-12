// @ts-check
// Sleep metric definitions, status labels and colours, and score helpers shared by the Sleep pages.
import * as Act from '../../../shared/activity.js';
import * as S from '../../../shared/stats.js';
import { shortDate } from '../../core/dates.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';

export const METRICS = {
  sleepHours: { label: 'Sleep', icon: ico('bed'), fmt: S.formatHours, hint: 'last night' },
  bedtime: { label: 'Bedtime', icon: ico('moon'), fmt: S.formatBedtime },
  wake: { label: 'Wake-up', icon: ico('sunrise'), fmt: S.formatMinutes },
  outOfBed: { label: 'Out of bed', icon: ico('clock'), fmt: (v) => `${Math.round(v)} min` },
  screenInBed: { label: 'Screen in bed', icon: ico('noScreen'), fmt: (v) => `${Math.round(v)} min` },
  steps: { label: 'Steps', icon: ico('footprints'), fmt: Act.formatSteps },
};

export const CHIP_ORDER = ['sleepHours', 'wake', 'outOfBed', 'bedtime', 'screenInBed'];

export const GLANCE_ORDER = ['bedtime', 'screenInBed', 'sleepHours', 'wake', 'outOfBed'];

export const STATUS_TEXT = { ideal: 'Ideal', goal: 'On goal', warning: 'Below goal', critical: 'Critical' };

export const STATUS_COLOR = {
  perfect: 'var(--perfect)',
  ideal: 'var(--ideal)',
  goal: 'var(--goal)',
  warning: 'var(--warning)',
  critical: 'var(--critical)',
  severe: 'var(--severe)',
};

export function objectiveText(metric) {
  const t = S.tiers(state.settings.objectives, metric);
  if (!t) return '';
  const f = METRICS[metric]?.fmt || String;
  const op = t.lowerIsBetter ? '≤' : '≥';
  return `Ideal ${op} ${f(t.ideal)} · Goal ${op} ${f(t.goal)} · Critical ${f(t.critical)}`;
}

export function scoreStatus(s) {
  if (s == null) return null;
  if (s >= 100) return 'perfect';
  if (s >= 85) return 'ideal';
  if (s >= 70) return 'goal';
  if (s >= 50) return 'warning';
  if (s >= 25) return 'critical';
  return 'severe';
}

export function scoreColor(s) {
  const st = scoreStatus(s);
  return st ? STATUS_COLOR[st] : 'var(--muted)';
}

export function scoreTrendTitle(trend, today) {
  if (!trend?.direction) return '';
  const dayLabel =
    trend.lastKey === today ? 'today' : trend.lastKey === S.addDays(today, -1) ? 'yesterday' : shortDate(trend.lastKey);
  const delta = trend.delta ?? 0;
  const roundedDelta = Math.abs(delta) < 0.05 ? '0.0' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`;
  if (trend.direction === 'up') return `Improved due to ${dayLabel} (${roundedDelta} pts)`;
  if (trend.direction === 'down') return `Decreased due to ${dayLabel} (${roundedDelta} pts)`;
  return `Stable despite ${dayLabel} (${roundedDelta} pts)`;
}
