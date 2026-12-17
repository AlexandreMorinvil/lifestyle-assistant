// @ts-check
// Screens and wording of a measurement. Large text, because the person reads it while standing on the scale.
import { html, setHtml } from '../../core/dom.js';
import { fmtWeight } from './format.js';
import { platform, stance } from './illustrations.js';

/** @import { BodySettings, LiveWeight, ScaleDriver } from './types.js' */
/** @import { MeasureStep } from './scales/measure.js' */

/** @type {{ label: string, steps: MeasureStep[] }[]} */
const PROGRESS = [
  { label: 'Connect', steps: ['permission', 'choosing', 'searching', 'connecting'] },
  { label: 'Weight', steps: ['weight'] },
  { label: 'Body composition', steps: ['composition'] },
];

/**
 * @param {MeasureStep} step
 * @param {ScaleDriver} scale
 * @param {boolean} composition
 * @returns {[title: string, text: string]}
 */
function stepText(step, { instructions }, composition) {
  switch (step) {
    case 'permission':
      return ['Getting ready', 'Allow Bluetooth access if asked.'];
    case 'choosing':
      return ['Step on the scale', 'When it wakes up, choose it in the browser window.'];
    case 'searching':
      return ['Step on the scale', composition ? instructions.stance : instructions.weightOnlyStance];
    case 'connecting':
      return ['Connecting to your scale', 'Stay on the scale.'];
    case 'weight':
      return ['Stand still', 'Measuring your weight.'];
    default:
      return [instructions.compositionTitle, instructions.compositionText];
  }
}

/** @type {[string, string]} */
const UNSETTLED = ['Your weight didn’t settle', 'Stay on the scale and stand still until your weight appears here.'];

/** What to tell the person for each end code. @type {Record<string, [title: string, text: string]>} */
const PROBLEMS = {
  permission: [
    'Bluetooth access is off',
    'Allow Lifestyle Assistant to use nearby devices in your Android settings, then try again.',
  ],
  off: ['Bluetooth is off', 'Turn on Bluetooth, then try again.'],
  scan: [
    'Couldn’t search for your scale',
    'Wait a few seconds, then try again. If this keeps happening, turn Bluetooth off and on.',
  ],
  multiple: ['More than one scale found', 'Make sure only your scale is awake, then try again.'],
  unsupported: [
    'This browser can’t connect to your scale',
    'Use the Lifestyle Assistant Android app, or a browser that supports Web Bluetooth over HTTPS, such as Chrome.',
  ],
  blocked: ['Bluetooth access is blocked', 'Allow Bluetooth for this site in your browser settings, then try again.'],
  cancelled: ['No scale chosen', 'Step on the scale to wake it up, then choose it from the list.'],
  notfound: [
    'Couldn’t find your scale',
    'Step on it to wake it up and keep this device nearby. Close any other app that uses the scale.',
  ],
  connect: [
    'Couldn’t connect to your scale',
    'Close any other app that uses the scale. Step off, wait for it to switch off, then try again.',
  ],
  background: ['Measurement interrupted', 'Keep Lifestyle Assistant open while you’re on the scale.'],
  timeout: UNSETTLED,
  disconnected: UNSETTLED,
};

/**
 * Why a result only has a weight.
 * @param {'details' | 'unsupported' | 'contact' | 'failed'} reason
 * @param {ScaleDriver} scale
 */
export function missingNote(reason, scale) {
  if (reason === 'details') return 'Add your date of birth, sex and height in Body settings to get body composition.';
  if (reason === 'unsupported') return scale.composition?.requirement ?? 'This scale only measures weight.';
  if (reason === 'contact') return scale.instructions.noContact;
  return 'Body composition couldn’t be calculated from this measurement. Measure again to get it.';
}

/** @param {string} technical */
export const technicalDetails = (technical) =>
  html`<details class="body-technical"><summary>Technical details</summary><p>${technical}</p></details>`;

/** The measuring panel. `showStep()` fills it in. @param {boolean} composition */
export const measuringPanel = (composition) => html`
  <div class="body-measure ${composition ? 'with-handle' : ''}">
    <div class="body-stage">${platform()}${stance('body-guide')}</div>
    <div class="body-live"></div>
    <div role="status"><h3></h3><p></p></div>
    <ol class="body-steps">${PROGRESS.slice(0, composition ? 3 : 2).map(({ label }) => html`<li>${label}</li>`)}</ol>
  </div>`;

/**
 * @param {HTMLElement} root
 * @param {{ step: MeasureStep, reading: LiveWeight | null }} update
 * @param {{ settings: BodySettings, scale: ScaleDriver, composition: boolean }} context
 */
export function showStep(root, { step, reading }, { settings, scale, composition }) {
  const panel = /** @type {HTMLElement} */ (root.querySelector('.body-measure'));
  const title = /** @type {HTMLElement} */ (panel.querySelector('h3'));
  const text = /** @type {HTMLElement} */ (panel.querySelector('[role=status] p'));
  const live = /** @type {HTMLElement} */ (panel.querySelector('.body-live'));
  const [nextTitle, nextText] = stepText(step, scale, composition);
  panel.dataset.step = step;
  // Only touch the live region when it changes, so it is announced once.
  if (title.textContent !== nextTitle) {
    title.textContent = nextTitle;
    text.textContent = nextText;
  }
  setHtml(live, reading ? html`${fmtWeight(reading.grams, settings)}` : html``);
  const current = PROGRESS.findIndex(({ steps }) => steps.includes(step));
  panel.querySelectorAll('.body-steps li').forEach((li, i) => {
    li.className = i < current ? 'is-done' : i === current ? 'is-now' : '';
    if (i === current) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

/**
 * @param {string} code End code, with an optional cause after a slash.
 * @param {string} technical
 */
export function problemPanel(code, technical) {
  const [title, text] = PROBLEMS[code.split('/')[0]] ?? PROBLEMS.connect;
  return html`
    <div class="body-measure" data-step="failed">
      <div class="body-stage">${platform()}</div>
      <div role="alert"><h3>${title}</h3><p>${text}</p></div>
    </div>
    ${technicalDetails(technical)}`;
}
