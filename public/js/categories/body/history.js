// @ts-check
// Body history (#/body/history): every reading, filtered by month and tag.
import { html, main, setHtml } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { actionButtons, bindActions } from './actions.js';
import { fmtDate, fmtTime, fmtWeight, sourceLabel, tagsHtml, valueHtml } from './format.js';
import { readingDateKey, usedTags } from './model/readings.js';
import { placeholderRows } from './placeholders.js';
import { openReading } from './reading-dialogs.js';
import { bodySettings, readings } from './store.js';

const PAGE_SIZE = 20;
const PLACEHOLDER_ROWS = 6;

/** Filters and page, kept while the app is open. */
const view = { month: '', tag: '', page: 0 };

const headHtml = html`
  <div class="body-row is-head" aria-hidden="true"><span>Date</span><span>Weight</span><span>Body fat</span><span>BMI</span><span>Source</span></div>`;

export function renderHistory() {
  const settings = bodySettings();
  const all = readings();
  const tags = usedTags(all);
  if (!tags.includes(view.tag)) view.tag = '';
  const found = all.filter((r) => readingDateKey(r).startsWith(view.month) && (!view.tag || r.tags.includes(view.tag)));
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  view.page = Math.min(view.page, pages - 1);
  const start = view.page * PAGE_SIZE;
  const filtered = Boolean(view.month || view.tag);

  setHtml(
    main,
    html`
    <div class="page-head body-page-head"><h1>${ico('history')} History</h1>${actionButtons()}</div>
    <section class="card">
      <div class="body-filters">
        <strong data-testid="body-history-count">${found.length} ${found.length === 1 ? 'reading' : 'readings'}</strong>
        <input type="month" id="body-month" aria-label="Month" value="${view.month}">
        ${
          tags.length
            ? html`<select id="body-tag" aria-label="Tag"><option value="">All tags</option>${tags.map((t) => html`<option value="${t}" ${t === view.tag ? 'selected' : ''}>${t}</option>`)}</select>`
            : ''
        }
        ${filtered ? html`<button type="button" class="btn btn-sm" id="body-clear">${ico('x')} Clear filters</button>` : ''}
      </div>
      ${
        found.length
          ? html`
      <div class="body-rows">
        ${headHtml}
        ${found.slice(start, start + PAGE_SIZE).map(
          (r) => html`
        <button type="button" class="body-row" data-reading="${r.id}">
          <span>${fmtDate(r.at)} <small class="muted">${fmtTime(r.at)}</small>${tagsHtml(r)}</span>
          <strong>${fmtWeight(r.grams, settings)}</strong>
          <span>${valueHtml(r, 'bodyFat', settings)}</span>
          <span>${valueHtml(r, 'bmi', settings)}</span>
          <span class="muted">${sourceLabel(r)}</span>
        </button>`,
        )}
      </div>
      ${
        pages > 1
          ? html`
      <div class="body-pager">
        <button type="button" class="btn btn-sm" data-page="-1" ${view.page === 0 ? 'disabled' : ''}>Newer</button>
        <span class="muted small">Page ${view.page + 1} of ${pages}</span>
        <button type="button" class="btn btn-sm" data-page="1" ${view.page === pages - 1 ? 'disabled' : ''}>Older</button>
      </div>`
          : ''
      }`
          : all.length
            ? html`<p class="muted center">No readings match these filters.</p>`
            : html`
      <p class="muted">No readings yet. Step on your scale, or add one by hand.</p>
      <div class="body-rows">${headHtml}${placeholderRows(PLACEHOLDER_ROWS, 5, 'body-row')}</div>`
      }
    </section>`,
  );
  bindActions(main, renderHistory);

  const setFilter = (/** @type {Partial<typeof view>} */ patch) => {
    Object.assign(view, { page: 0 }, patch);
    renderHistory();
  };
  const month = /** @type {HTMLInputElement} */ (document.getElementById('body-month'));
  month.onchange = () => setFilter({ month: month.value });
  const tag = /** @type {HTMLSelectElement | null} */ (document.getElementById('body-tag'));
  if (tag) tag.onchange = () => setFilter({ tag: tag.value });
  document.getElementById('body-clear')?.addEventListener('click', () => setFilter({ month: '', tag: '' }));
  main.querySelectorAll('[data-page]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => setFilter({ page: view.page + Number(b.dataset.page) });
  });
  main.querySelectorAll('[data-reading]').forEach((/** @type {HTMLElement} */ b) => {
    b.onclick = () => {
      const reading = all.find((r) => r.id === b.dataset.reading);
      if (reading) openReading(reading, renderHistory);
    };
  });
}
