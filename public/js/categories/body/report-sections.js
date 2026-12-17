// @ts-check
// Sections of the Body report: highlights, goals, range bars, segment maps and targets. Each one is always drawn: what
// the reading lacks, or everything when there is no reading yet, shows as dashes, empty bars and a grey figure.
import { html } from '../../core/dom.js';
import { collapsibleCard } from '../../ui/cards.js';
import { ico } from '../../ui/icons.js';
import { progressBar } from '../../ui/progress.js';
import { changePill, fmt, fmtDate, fmtSigned, fmtWeight, numberHtml, tagsHtml, valueHtml } from './format.js';
import { segmentFigure, stance } from './illustrations.js';
import { trendHref } from './measurements.js';
import { BODY_PARTS, METRICS, SECTIONS, fromGrams, metricUnit } from './model/metrics.js';
import { valueAt } from './model/readings.js';
import { bodyFatGoal, rangeBounds, weightGoal, zoneFor, zonesOf } from './model/scores.js';

/** @import { BodySettings, Reading } from './types.js' */

/**
 * @typedef {object} ReportContext
 * @property {Reading | null} reading Null while there are no readings.
 * @property {Reading | null} compareWith
 * @property {readonly Reading[]} history The reading and every older one, newest first.
 * @property {readonly Reading[]} all Every reading, newest first.
 * @property {BodySettings} settings
 */

const SPARK_READINGS = 12;

/** Why a section is empty. @param {Reading | null} reading */
const missingText = (reading) => (reading ? 'Not in this reading' : 'No readings yet');

/** Takes the place of a small line. @param {string} text */
const sparkPlaceholder = (text) => html`
  <svg class="body-spark is-placeholder" viewBox="0 0 220 56" preserveAspectRatio="none" aria-hidden="true">
    <path d="M5,40 H215" class="is-line"/>
  </svg>
  <small class="muted">${text}</small>`;

/**
 * A small line of the latest values, up to the report's reading.
 * @param {readonly Reading[]} history
 * @param {string} key
 * @param {BodySettings} settings
 */
function sparkline(history, key, settings) {
  const points = history
    .flatMap((r) => {
      const value = valueAt(r, key, settings);
      return value === null ? [] : [{ at: r.at, value }];
    })
    .slice(0, SPARK_READINGS)
    .reverse();
  if (points.length < 2) return sparkPlaceholder('First reading');
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const start = points[0].at;
  const end = points[points.length - 1].at;
  const coords = points.map(({ at, value }, i) => [
    5 + 210 * (end > start ? (at - start) / (end - start) : i / (points.length - 1)),
    high === low ? 26 : 44 - (36 * (value - low)) / (high - low),
  ]);
  const line = `M${coords.map((c) => c.map((n) => n.toFixed(1)).join(',')).join(' L')}`;
  return html`
    <svg class="body-spark" viewBox="0 0 220 56" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line} V56 H5 Z" class="is-area"/><path d="${line}" class="is-line"/>
    </svg>
    <small class="muted">${fmtDate(start)} – ${fmtDate(end)} · ${points.length} readings</small>`;
}

/** @param {ReportContext} context */
export function highlightsHtml({ reading, compareWith, history, settings }) {
  const card = (/** @type {string} */ key, /** @type {string} */ icon) => html`
      <a class="card body-highlight" href="${trendHref(key)}" data-tone="${key}">
        <span class="muted">${ico(icon)} ${METRICS[key].label}</span>
        <span class="body-spread"><strong>${valueHtml(reading, key, settings)}</strong>${changePill(reading, compareWith, key, settings)}</span>
        ${valueAt(reading, key, settings) === null ? sparkPlaceholder(missingText(reading)) : sparkline(history, key, settings)}
      </a>`;
  return html`
    <div class="body-highlights">
      <div class="hero hero-body body-identity">
        <div>
          <a href="${trendHref('recomp')}" data-metric="recomp">Recomp score<strong>${valueHtml(reading, 'recomp', settings)}</strong></a>
          ${reading?.heightCm ? html`<span>${reading.heightCm} cm</span>` : ''}
          ${reading ? tagsHtml(reading) : ''}
        </div>
        ${stance('body-report')}
      </div>
      ${card('weight', 'scale')}${card('bodyFat', 'droplet')}
    </div>`;
}

/**
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.title
 * @param {string} options.left
 * @param {number | null} options.percent Null when it is not known.
 * @param {string} options.detail
 */
const goalItem = ({ id, title, left, percent, detail }) => html`
  <div data-goal="${id}">
    <div class="body-spread"><span class="muted">${title}</span><strong>${left}</strong></div>
    ${progressBar((percent ?? 0) / 100)}
    <div class="body-spread muted small"><span>${detail}</span>${percent === null ? '' : html`<span>${percent}%</span>`}</div>
  </div>`;

/** @param {ReportContext} context */
export function goalsHtml({ reading, all, settings }) {
  const { goalGrams, goalBodyFat } = settings;
  const goals = { id: 'body.report.goals', label: 'Goals', titleHtml: html`${ico('target')} Goals` };
  if (goalGrams == null && goalBodyFat == null) {
    return collapsibleCard({
      ...goals,
      headExtraHtml: html`<a href="#/settings/body">Set goals</a>`,
      bodyHtml: html`<p class="muted">Set a goal weight or body fat to see how much remains.</p>`,
    });
  }
  const weight = reading && weightGoal(all, reading, settings);
  const fat = reading && bodyFatGoal(all, reading, settings);
  const unknown = { left: '—', percent: null, detail: missingText(reading) };
  const fatProgress = fat
    ? {
        left: fat.reached ? 'Goal reached' : `${fmtWeight(fat.fatLeftGrams, settings)} of fat to lose`,
        percent: fat.percent,
        detail: fat.reached
          ? `Now ${fmt(fat.bodyFat, 1)}%`
          : `Now ${fmt(fat.bodyFat, 1)}% · about ${fmtWeight(fat.goalWeightGrams, settings, 1)} at the goal if you only lose fat`,
      }
    : unknown;
  const weightProgress = weight
    ? {
        left: weight.reached
          ? 'Goal reached'
          : `${fmtWeight(Math.abs(weight.leftGrams), settings)} to ${weight.leftGrams > 0 ? 'lose' : 'gain'}`,
        percent: weight.percent,
        detail: `Now ${fmtWeight(reading.grams, settings)}`,
      }
    : unknown;
  const fatItem =
    goalBodyFat == null ? '' : goalItem({ id: 'bodyFat', title: `Body fat · ${fmt(goalBodyFat, 1)}%`, ...fatProgress });
  const weightItem =
    goalGrams == null
      ? ''
      : goalItem({ id: 'weight', title: `Weight · ${fmtWeight(goalGrams, settings)}`, ...weightProgress });
  return collapsibleCard({
    ...goals,
    headExtraHtml: html`<a href="#/settings/body">Edit goals</a>`,
    bodyHtml: html`<div class="body-goals">${fatItem}${weightItem}</div>`,
  });
}

/**
 * @param {string} key
 * @param {ReportContext} context
 */
function rangeBar(key, { reading, compareWith, settings }) {
  const value = valueAt(reading, key, settings);
  const before = compareWith ? valueAt(compareWith, key, settings) : null;
  const [low, high] = rangeBounds(key, [value, before], settings);
  const position = (/** @type {number} */ v) => Math.min(100, Math.max(0, (100 * (v - low)) / (high - low)));
  const unit = metricUnit(key, settings);
  const end = (/** @type {number} */ v) => `${v}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
  const zone = zoneFor(key, value, settings.sex);
  const zones = zonesOf(key, settings.sex) ?? [];
  const segments = zones.map(({ label, max }, i) => {
    const from = position(i ? zones[i - 1].max : low);
    return { label, from, width: position(max) - from };
  });
  return html`
    <a class="body-range" href="${trendHref(key)}" data-tone="${key}" data-metric="${key}">
      <span class="body-spread">
        <span>${METRICS[key].label}${zone ? html` <em class="body-zone is-${zone.tone}">${zone.label}</em>` : ''}</span>
        <strong>${valueHtml(reading, key, settings)}</strong>
      </span>
      <span class="body-rail" aria-hidden="true">
        ${value === null ? '' : html`<span style="width:${position(value).toFixed(1)}%"></span>`}
        ${segments.slice(1).map(({ from }) => (from > 0 && from < 100 ? html`<i style="left:${from.toFixed(1)}%"></i>` : ''))}
        ${before === null ? '' : html`<b style="left:${position(before).toFixed(1)}%"></b>`}
      </span>
      ${
        segments.length
          ? html`<span class="body-zones" aria-hidden="true">${segments.map(({ label, width }) =>
              width > 0
                ? html`<span style="width:${width.toFixed(1)}%" class="${label === zone?.label ? 'is-current' : ''}">${label}</span>`
                : '',
            )}</span>`
          : ''
      }
      <span class="body-spread muted small"><span>${end(low)}</span>${changePill(reading, compareWith, key, settings)}<span>${end(high)}</span></span>
    </a>`;
}

/**
 * A card of range bars.
 * @param {string} id
 * @param {string} title
 * @param {string[]} keys
 * @param {ReportContext} context
 */
const rangesCard = (id, title, keys, context) =>
  collapsibleCard({
    id,
    titleHtml: title,
    label: title,
    bodyHtml: html`${keys.map((key) => rangeBar(key, context))}`,
  });

/** @param {ReportContext} context */
export function rangesHtml(context) {
  const { reading, compareWith } = context;
  return html`
    <p class="muted small">Typical ranges · ● This reading${compareWith ? ' · │ Compared reading' : ''}</p>
    <div class="grid body-pair">
      ${rangesCard('body.report.composition', 'Muscle & fat', ['weight', 'skeletalMass', 'fatMass', 'ffmi'], context)}
      ${rangesCard('body.report.indices', 'BMI & fat indices', ['bmi', 'bodyFat', 'fmi', 'visceral'], context)}
    </div>
    ${reading && compareWith ? massChanges(reading, compareWith) : ''}`;
}

/**
 * @param {Reading} reading
 * @param {Reading} before
 */
function massChanges(reading, before) {
  const changes = ['skeletalMass', 'fatMass'].flatMap((key) => {
    const now = reading.values[key];
    const then = before.values[key];
    return now == null || then == null ? [] : [`${METRICS[key].label} ${fmtSigned(now - then, 1)} kg`];
  });
  return changes.length
    ? html`<p class="muted small" data-testid="body-mass-changes">Since ${fmtDate(before.at)}: ${changes.join(', ')}.</p>`
    : '';
}

/**
 * Reference band of a region, in percent of the typical value.
 * @param {'fat' | 'muscle'} kind
 * @param {number} i Index in `BODY_PARTS`.
 */
const referenceBand = (kind, i) => (kind === 'fat' ? [80, 160] : i < 2 ? [80, 120] : [90, 110]);

/**
 * @param {Reading | null} reading
 * @param {'fat' | 'muscle'} kind
 * @param {BodySettings} settings
 */
function segmentMap(reading, kind, settings) {
  const values = reading?.values ?? {};
  const substituted = reading?.model?.substitutions ?? [];
  const hasValue = (/** @type {number} */ i) => values[kind + i] != null || values[`${kind}Ref${i}`] != null;
  const empty = !BODY_PARTS.some((_, i) => hasValue(i));
  const regions = BODY_PARTS.map((part, i) => {
    const massKey = kind + i;
    const refKey = `${kind}Ref${i}`;
    const ref = values[refKey];
    const [low, high] = referenceBand(kind, i);
    const band = ref < low ? 'Below' : ref > high ? 'Above' : 'Within';
    const approximate = substituted.includes(`${kind}.all`) || substituted.includes(massKey);
    const mass =
      values[massKey] == null && hasValue(i)
        ? ''
        : html`<a href="${trendHref(massKey)}" data-metric="${massKey}">${valueHtml(reading, massKey, settings)}</a>`;
    const ratio =
      ref == null
        ? hasValue(i)
          ? ''
          : html`<span class="body-ratio">${numberHtml(null)}%</span>`
        : html`<a href="${trendHref(refKey)}" data-metric="${refKey}" class="body-ratio" aria-label="${part} ${kind}: ${fmt(ref, 1)}% of typical, ${band.toLowerCase()} the reference band">${fmt(ref, 1)}% <small class="is-${band.toLowerCase()}">${band}</small></a>`;
    return html`
      <div class="body-region is-part${i}">
        <span class="muted small">${part}</span>${mass}${ratio}
        ${approximate ? html`<small class="muted">Approximate</small>` : ''}
      </div>`;
  });
  const hasRatios = BODY_PARTS.some((_, i) => values[`${kind}Ref${i}`] != null);
  const title = kind === 'fat' ? 'Segmental fat' : 'Muscle balance';
  return collapsibleCard({
    id: `body.report.map.${kind}`,
    label: title,
    titleHtml: title,
    bodyHtml: html`
      <div class="body-map ${empty ? 'is-empty' : ''}" data-map="${kind}" data-tone="${kind === 'fat' ? 'bodyFat' : 'skeletalMass'}">${segmentFigure(`body-half-${kind}`)}${regions}</div>
      ${empty ? html`<p class="muted small center">${missingText(reading)}</p>` : ''}
      ${hasRatios ? html`<p class="muted small center">Reference bands · ${kind === 'fat' ? 'all regions 80–160%' : 'arms 80–120%, legs and trunk 90–110%'}</p>` : ''}
    `,
  });
}

/** @param {ReportContext} context */
export function segmentMapsHtml({ reading, settings }) {
  return html`<div class="grid body-pair">${segmentMap(reading, 'muscle', settings)}${segmentMap(reading, 'fat', settings)}</div>`;
}

/** @param {ReportContext} context */
export function targetsHtml({ reading, settings }) {
  const all = Object.keys(SECTIONS['Reported targets']);
  const known = all.filter((key) => reading?.values[key] != null);
  const tiles = (known.length ? known : all).map((key) => {
    const kg = reading?.values[key];
    const amount = kg == null ? null : fromGrams(kg * 1000, settings.weightUnit);
    const shown = amount === null || key === 'suggested' ? numberHtml(amount) : fmtSigned(amount, 2);
    return html`<a href="${trendHref(key)}" data-metric="${key}"><span>${METRICS[key].label}</span><strong>${shown} <small>${settings.weightUnit}</small></strong></a>`;
  });
  return collapsibleCard({
    id: 'body.report.targets',
    label: 'Reported targets',
    titleHtml: 'Reported targets',
    bodyHtml: html`
      <p class="muted small">${known.length ? 'Estimated from this reading' : missingText(reading)}. Your own goals stay separate.</p>
      <div class="body-tiles">${tiles}</div>
    `,
  });
}
