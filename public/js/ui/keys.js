// @ts-check
// Global keyboard shortcuts: Escape closes the topmost overlay, Ctrl/Cmd+S saves the current form.
import { state } from '../core/state.js';
import { closeSidebar } from './sidebar.js';
import { closeStampModal, closeStampConfirm } from './stamp-modal.js';
import { closeChartModal } from './modal.js';

export function setupKeyBindings() {
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (state.sidebarOpen) {
        ev.preventDefault();
        closeSidebar();
        return;
      }
      if (state.activeStampModal) {
        ev.preventDefault();
        closeStampModal({ cancelled: true });
        return;
      }
      if (state.activeStampConfirm) {
        ev.preventDefault();
        closeStampConfirm();
        return;
      }
      if (state.expandedChart) {
        ev.preventDefault();
        closeChartModal();
        return;
      }
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && state.onSaveShortcut) {
      ev.preventDefault();
      state.onSaveShortcut();
    }
  });
}
