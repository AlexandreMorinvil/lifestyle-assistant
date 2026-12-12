// @ts-check
// Collapsible cards: their HTML, and wiring the head click that opens and closes them (state kept in prefs).
import { hideTooltip } from '../charts.js';
import { esc, main } from '../core/dom.js';
import { isCardOpen, setCardOpen } from '../core/prefs.js';
import { ico } from './icons.js';

/**
 * @typedef {object} CollapsibleCardParts
 * @property {string} id Key the open/closed state is saved under, such as `sleep.dash.streaks`.
 * @property {string} titleHtml Trusted HTML for the heading.
 * @property {string} label Plain-text name used in the "Collapse …" / "Expand …" button label.
 * @property {string} [summaryHtml] Shown in the head while the card is collapsed.
 * @property {string} [headExtraHtml] Shown in the head while the card is open.
 * @property {string} [headClass]
 * @property {string} [bodyHtml]
 * @property {string} [bodyClass]
 */

/**
 * @typedef {CollapsibleCardParts & { tag?: string, cardClass?: string, cardId?: string }} CollapsibleCardOptions
 */

/** @param {CollapsibleCardParts} parts */
export function collapsibleCardInnerHtml({
  id,
  titleHtml,
  label,
  summaryHtml = '',
  headExtraHtml = '',
  headClass = '',
  bodyHtml = '',
  bodyClass = '',
}) {
  const open = isCardOpen(id);
  const bodyId = `cbody-${id.replace(/[^a-z0-9_-]/gi, '-')}`;
  const actionLabel = `${open ? 'Collapse' : 'Expand'} ${label}`;
  return `
    <div class="card-head collapsible-head${headClass ? ` ${headClass}` : ''}">
      <div class="collapsible-head-main">
        <div class="collapsible-title">
          <h3>${titleHtml}</h3>
          ${summaryHtml ? `<span class="collapsible-summary"${open ? ' hidden' : ''}>${summaryHtml}</span>` : ''}
        </div>
        ${headExtraHtml ? `<div class="collapsible-head-extra"${open ? '' : ' hidden'}>${headExtraHtml}</div>` : ''}
      </div>
      <button type="button" class="collapse-chevron-btn" aria-expanded="${open}" aria-controls="${bodyId}" aria-label="${esc(actionLabel)}" title="${esc(actionLabel)}">${ico('chevronDown')}</button>
    </div>
    <div id="${bodyId}" class="collapsible-body${bodyClass ? ` ${bodyClass}` : ''}"${open ? '' : ' hidden'}>
      ${bodyHtml}
    </div>`;
}

/** @param {CollapsibleCardOptions} options */
export function collapsibleCard({ id, tag = 'section', cardClass = '', cardId = '', ...rest }) {
  const open = isCardOpen(id);
  const cls = ['card', 'collapsible-card', cardClass, open ? '' : 'is-collapsed'].filter(Boolean).join(' ');
  return `<${tag}${cardId ? ` id="${esc(cardId)}"` : ''} class="${cls}" data-collapsible="${esc(id)}" data-collapsible-label="${esc(rest.label)}">${collapsibleCardInnerHtml({ id, ...rest })}</${tag}>`;
}

/**
 * Makes the collapsible cards in `root` (or `root` itself) open and close when their head is clicked.
 * @param {HTMLElement} [root]
 * @param {Record<string, (body: HTMLElement, card: HTMLElement) => void>} [onExpandMap] Called when a card opens.
 */
export function wireCollapsibles(root = main, onExpandMap = {}) {
  const cards = root.matches?.('[data-collapsible]')
    ? [root]
    : [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-collapsible]'))];

  for (const card of cards) {
    const id = /** @type {string} */ (card.dataset.collapsible);
    const label = card.dataset.collapsibleLabel || 'section';
    const head = /** @type {HTMLElement | null} */ (card.querySelector(':scope > .collapsible-head'));
    const body = /** @type {HTMLElement | null} */ (card.querySelector(':scope > .collapsible-body'));
    const btn = head?.querySelector('.collapse-chevron-btn');
    const summary = /** @type {HTMLElement | null | undefined} */ (head?.querySelector('.collapsible-summary'));
    const extra = /** @type {HTMLElement | null | undefined} */ (head?.querySelector('.collapsible-head-extra'));
    if (!head || !body || !btn) continue;

    const toggle = () => {
      const next = !isCardOpen(id);
      setCardOpen(id, next);
      hideTooltip();
      card.classList.toggle('is-collapsed', !next);
      body.hidden = !next;
      if (summary) summary.hidden = next;
      if (extra) extra.hidden = !next;
      btn.setAttribute('aria-expanded', String(next));
      const actionLabel = `${next ? 'Collapse' : 'Expand'} ${label}`;
      btn.setAttribute('aria-label', actionLabel);
      btn.setAttribute('title', actionLabel);
      if (next && typeof onExpandMap[id] === 'function') {
        onExpandMap[id](body, card);
      }
    };

    head.onclick = (ev) => {
      if (
        /** @type {Element} */ (ev.target).closest(
          'a, button:not(.collapse-chevron-btn), input, select, textarea, label, [role="tab"]',
        )
      ) {
        return;
      }
      toggle();
    };
  }
}
