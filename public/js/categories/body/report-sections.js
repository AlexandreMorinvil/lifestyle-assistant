// @ts-check
// Sections of the Body report: highlights, goals, range bars, segment maps and targets.
import { html } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { progressBar } from '../../ui/progress.js';
import { changePill, fmt, fmtDate, fmtSigned, fmtWeight, tagsHtml, valueHtml } from './format.js';
import { segmentFigure, stance } from './illustrations.js';
import { trendHref } from './measurements.js';
import { BODY_PARTS, METRICS, SECTIONS, fromGrams, metricUnit } from './model/metrics.js';
import { valueAt } from './model/readings.js';
import { bodyFatGoal, rangeBounds, weightGoal, zoneFor, zonesOf } from './model/scores.js';

/** @import { BodySettings, Reading } from './types.js' */

/**
 * @typedef {object} ReportContext
 * @property {Reading} reading
 * @property {Reading | null} compareWith
 * @property {readonly Reading[]} history The reading and every older one, newest first.
 * @property {readonly Reading[]} all Every reading, newest first.
 * @property {BodySettings} settings
 */

const SPARK_READINGS = 12;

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
  if (points.length < 2) return html`<small class="muted">First reading</small>`;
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
  const card = (/** @type {string} */ key, /** @type {string} */ icon) =>
    valueAt(reading, key, settings) === null
      ? ''
      : html`
      <a class="card body-highlight" href="${trendHref(key)}" data-tone="${key}">
        <span class="muted">${ico(icon)} ${METRICS[key].label}</span>
        <span class="body-spread"><strong>${valueHtml(reading, key, settings)}</strong>${changePill(reading, compareWith, key, settings)}</span>
        ${sparkline(history, key, settings)}
      </a>`;
  return html`
    <div class="body-highlights">
      <div class="hero hero-body body-identity">
        <div>
          ${
            valueAt(reading, 'recomp', settings) === null
              ? html`<h2>${fmtDate(reading.at)}</h2>`
              : html`<a href="${trendHref('recomp')}" data-metric="recomp">Recomp score<strong>${valueHtml(reading, 'recomp', settings)}</strong></a>`
          }
          ${reading.heightCm ? html`<span>${reading.heightCm} cm</span>` : ''}
          ${tagsHtml(reading)}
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
 * @param {number | null} options.percent
 * @param {string} options.detail
 */
const goalItem = ({ id, title, left, percent, detail }) => html`
  <div data-goal="${id}">
    <div class="body-spread"><span class="muted">${title}</span><strong>${left}</strong></div>
    ${percent === null ? '' : progressBar(percent / 100)}
    <div class="body-spread muted small"><span>${detail}</span>${percent === null ? '' : html`<span>${percent}%</span>`}</div>
  </div>`;

/** @param {ReportContext} context */
export function goalsHtml({ reading, all, settings }) {
  const weight = weightGoal(all, reading, settings);
  const fat = bodyFatGoal(all, reading, settings);
  if (!weight && !fat) {
    return html`
      <section class="card body-spread">
        <div><h3>${ico('target')} Goals</h3><p class="muted">Set a goal weight or body fat to see how much remains.</p></div>
        <a class="btn" href="#/settings/body">Set goals</a>
      </section>`;
  }
  const fatItem =
    fat &&
    goalItem({
      id: 'bodyFat',
      title: `Body fat · ${fmt(fat.goalBodyFat, 1)}%`,
      left: fat.reached ? 'Goal reached' : `${fmtWeight(fat.fatLeftGrams, settings)} of fat to lose`,
      percent: fat.percent,
      detail: fat.reached
        ? `Now ${fmt(fat.bodyFat, 1)}%`
        : `Now ${fmt(fat.bodyFat, 1)}% · about ${fmtWeight(fat.goalWeightGrams, settings, 1)} at the goal if you only lose fat`,
    });
  const weightItem =
    weight &&
    goalItem({
      id: 'weight',
      title: `Weight · ${fmtWeight(weight.goalGrams, settings)}`,
      left: weight.reached
        ? 'Goal reached'
        : `${fmtWeight(Math.abs(weight.leftGrams), settings)} to ${weight.leftGrams > 0 ? 'lose' : 'gain'}`,
      percent: weight.percent,
      detail: `Now ${fmtWeight(reading.grams, settings)}`,
    });
  return html`
    <section class="card">
      <div class="card-head"><h3>${ico('target')} Goals</h3><a href="#/settings/body">Edit goals</a></div>
      <div class="body-goals">${fatItem}${weightItem}</div>
    </section>`;
}

/**
 * @param {string} key
 * @param {ReportContext} context
 */
function rangeBar(key, { reading, compareWith, settings }) {
  const value = /** @type {number} */ (valueAt(reading, key, settings));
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
        <span style="width:${position(value).toFixed(1)}%"></span>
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
 * A card of range bars, when the reading has at least one of the measurements that make it worth showing.
 * @param {string} title
 * @param {string[]} keys
 * @param {string[]} needsOneOf
 * @param {ReportContext} context
 */
function rangesCard(title, keys, needsOneOf, context) {
  const has = (/** @type {string} */ key) => valueAt(context.reading, key, context.settings) !== null;
  if (!needsOneOf.some(has)) return '';
  return html`<section class="card"><h3>${title}</h3>${keys.filter(has).map((key) => rangeBar(key, context))}</section>`;
}

/** @param {ReportContext} context */
export function rangesHtml(context) {
  const { reading, compareWith } = context;
  const muscle = rangesCard(
    'Muscle & fat',
    ['weight', 'skeletalMass', 'fatMass', 'ffmi'],
    ['skeletalMass', 'fatMass', 'ffmi'],
    context,
  );
  const fat = rangesCard(
    'BMI & fat indices',
    ['bmi', 'bodyFat', 'fmi', 'visceral'],
    ['bodyFat', 'fmi', 'visceral'],
    context,
  );
  if (!muscle && !fat) return '';
  return html`
    <p class="muted small">Typical ranges · ● This reading${compareWith ? ' · │ Compared reading' : ''}</p>
    <div class="body-pair">${muscle}${fat}</div>
    ${compareWith ? massChanges(reading, compareWith) : ''}`;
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
 * @param {Reading} reading
 * @param {'fat' | 'muscle'} kind
 * @param {BodySettings} settings
 */
function segmentMap(reading, kind, settings) {
  const { values } = reading;
  const substituted = reading.model?.substitutions ?? [];
  const hasValue = (/** @type {number} */ i) => values[kind + i] != null || values[`${kind}Ref${i}`] != null;
  if (!BODY_PARTS.some((_, i) => hasValue(i))) return '';
  const regions = BODY_PARTS.map((part, i) => {
    if (!hasValue(i)) return '';
    const massKey = kind + i;
    const refKey = `${kind}Ref${i}`;
    const ref = values[refKey];
    const [low, high] = referenceBand(kind, i);
    const band = ref < low ? 'Below' : ref > high ? 'Above' : 'Within';
    const approximate = substituted.includes(`${kind}.all`) || substituted.includes(massKey);
    const mass =
      values[massKey] == null
        ? ''
        : html`<a href="${trendHref(massKey)}" data-metric="${massKey}">${valueHtml(reading, massKey, settings)}</a>`;
    const ratio =
      ref == null
        ? ''
        : html`<a href="${trendHref(refKey)}" data-metric="${refKey}" class="body-ratio" aria-label="${part} ${kind}: ${fmt(ref, 1)}% of typical, ${band.toLowerCase()} the reference band">${fmt(ref, 1)}% <small class="is-${band.toLowerCase()}">${band}</small></a>`;
    return html`
      <div class="body-region is-part${i}">
        <span class="muted small">${part}</span>${mass}${ratio}
        ${approximate ? html`<small class="muted">Approximate</small>` : ''}
      </div>`;
  });
  const hasRatios = BODY_PARTS.some((_, i) => values[`${kind}Ref${i}`] != null);
  return html`
    <section class="card" data-map="${kind}" data-tone="${kind === 'fat' ? 'bodyFat' : 'skeletalMass'}">
      <h3>${kind === 'fat' ? 'Segmental fat' : 'Muscle balance'}</h3>
      <div class="body-map">${segmentFigure(`body-half-${kind}`, hasValue)}${regions}</div>
      ${hasRatios ? html`<p class="muted small center">Reference bands · ${kind === 'fat' ? 'all regions 80–160%' : 'arms 80–120%, legs and trunk 90–110%'}</p>` : ''}
    </section>`;
}

/** @param {ReportContext} context */
export function segmentMapsHtml({ reading, settings }) {
  const maps = [segmentMap(reading, 'muscle', settings), segmentMap(reading, 'fat', settings)].filter(Boolean);
  return maps.length ? html`<div class="body-pair">${maps}</div>` : '';
}

/** @param {ReportContext} context */
export function targetsHtml({ reading, settings }) {
  const keys = Object.keys(SECTIONS['Reported targets']).filter((key) => reading.values[key] != null);
  if (!keys.length) return '';
  const tiles = keys.map((key) => {
    const amount = fromGrams(reading.values[key] * 1000, settings.weightUnit);
    const shown = key === 'suggested' ? fmt(amount) : fmtSigned(amount, 2);
    return html`<a href="${trendHref(key)}" data-metric="${key}"><span>${METRICS[key].label}</span><strong>${shown} <small>${settings.weightUnit}</small></strong></a>`;
  });
  return html`
    <section class="card">
      <h3>Reported targets</h3>
      <p class="muted small">Estimated from this reading. Your own goals stay separate.</p>
      <div class="body-tiles">${tiles}</div>
    </section>`;
}
