// @ts-check
// The Body dialog: one form in the app's shared modal panel, so Escape, Back and page changes close it as usual.
import { html, setHtml } from '../../core/dom.js';
import { state } from '../../core/state.js';
import { ico } from '../../ui/icons.js';
import { syncModalScrollLock } from '../../ui/modal.js';
import { closeStampModal } from '../../ui/stamp-modal.js';

/** @import { Markup } from '../../core/dom.js' */

export const closeDialog = () => closeStampModal({ cancelled: false });

/**
 * Opens a dialog, replacing any open one. `onSubmit` closes it or opens the next one; when it throws, the message is
 * shown in the dialog and nothing typed is lost.
 * @param {object} options
 * @param {string} options.title
 * @param {Markup} options.body
 * @param {Markup} [options.submitLabel] No submit button without it.
 * @param {(form: HTMLFormElement) => unknown} [options.onSubmit]
 * @param {Markup} [options.foot] Other buttons, shown under the submit button.
 * @param {boolean} [options.danger] The submit button deletes something.
 * @param {() => void} [options.onClose] Called once when the dialog closes, however that happens.
 * @returns {HTMLFormElement}
 */
export function openDialog({ title, body, submitLabel, onSubmit, foot = '', danger = false, onClose }) {
  closeDialog();
  const opener = /** @type {HTMLElement | null} */ (document.activeElement);
  const el = document.createElement('div');
  el.id = 'body-dialog';
  el.className = 'stamp-modal body-dialog';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'body-dialog-title');
  setHtml(
    el,
    html`
    <form class="stamp-modal-panel" autocomplete="off">
      <div class="body-dialog-head">
        <h2 id="body-dialog-title" tabindex="-1">${title}</h2>
        <button type="button" class="stamp-modal-close" data-close aria-label="Close">${ico('x')}</button>
      </div>
      ${body}
      <p class="body-error" role="alert" hidden></p>
      ${submitLabel ? html`<button type="submit" class="btn big ${danger ? 'danger' : 'primary'}">${submitLabel}</button>` : ''}
      ${foot}
    </form>`,
  );
  document.body.appendChild(el);
  state.activeStampModal = {
    el,
    onCancel: null,
    onCleanup: () => {
      onClose?.();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    },
  };
  syncModalScrollLock();

  const form = /** @type {HTMLFormElement} */ (el.querySelector('form'));
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeDialog));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = /** @type {HTMLButtonElement | null} */ (form.querySelector('button[type=submit]'));
    if (!onSubmit || !button || button.disabled) return;
    button.disabled = true;
    try {
      await onSubmit(form);
    } catch (err) {
      showDialogError(form, err);
    } finally {
      button.disabled = false;
    }
  };
  /** @type {HTMLElement} */ (el.querySelector('#body-dialog-title')).focus({ preventScroll: true });
  return form;
}

/**
 * @param {HTMLElement} form
 * @param {any} err
 */
export function showDialogError(form, err) {
  const error = /** @type {HTMLElement} */ (form.querySelector('.body-error'));
  error.textContent = err.message;
  error.hidden = false;
  error.scrollIntoView({ block: 'nearest' });
}
