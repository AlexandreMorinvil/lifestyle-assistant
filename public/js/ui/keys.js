// @ts-check
// Global keyboard shortcuts: Escape closes the topmost overlay, Ctrl/Cmd+S saves the current form.
import { state } from '../core/state.js';
import { closeTopOverlay } from './overlays.js';

export function setupKeyBindings() {
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && closeTopOverlay()) {
      ev.preventDefault();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && state.onSaveShortcut) {
      ev.preventDefault();
      state.onSaveShortcut();
    }
  });
}
