// @ts-check
// Closing the topmost overlay (sidebar, dialog, confirmation, expanded chart), for Escape and the Android back button.
import { state } from '../core/state.js';
import { closeSidebar } from './sidebar.js';
import { closeStampModal, closeStampConfirm } from './stamp-modal.js';
import { closeChartModal } from './modal.js';

/**
 * Closes the topmost open overlay. An open dialog counts as cancelled.
 * @returns {boolean} Whether an overlay was open.
 */
export function closeTopOverlay() {
  if (state.sidebarOpen) {
    closeSidebar();
    return true;
  }
  if (state.activeStampModal) {
    closeStampModal({ cancelled: true });
    return true;
  }
  if (state.activeStampConfirm) {
    closeStampConfirm();
    return true;
  }
  if (state.expandedChart) {
    closeChartModal();
    return true;
  }
  return false;
}
