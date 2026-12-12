// @ts-check
// Shared modal behaviour: the page scroll lock while an overlay is open, and closing the expanded chart dialog.
import { hideTooltip } from '../charts.js';
import { state } from '../core/state.js';

export function syncModalScrollLock() {
  document.body.classList.toggle(
    'modal-open',
    Boolean(state.expandedChart || state.activeStampModal || state.sidebarOpen),
  );
}

export function closeChartModal() {
  hideTooltip();
  state.expandedChart = null;
  document.getElementById('chart-modal')?.remove();
  syncModalScrollLock();
}
