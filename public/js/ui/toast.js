// @ts-check
// Short notifications shown in the #toasts corner for a few seconds.

/**
 * @param {string} msg Plain text.
 * @param {'ok' | 'warn' | 'error'} [kind]
 */
export function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  t.textContent = msg;
  /** @type {HTMLElement} */ (document.getElementById('toasts')).appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 3500);
}
