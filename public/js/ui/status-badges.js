// @ts-check
// Status badges shared by the settings pages and the Data page: backend sync state and Android permissions.
import * as P from '../../shared/permissions.js';
import * as AndroidPermissions from '../permissions.js';
import { store } from '../core/data.js';
import { html, setHtml } from '../core/dom.js';

export function backendStatusBadge(info = store.getStatus()) {
  if (info.status === 'synced')
    return { cls: 'rem-badge-ok', label: info.pendingCount ? `Pending (${info.pendingCount})` : 'Synced' };
  if (info.status === 'syncing') return { cls: 'rem-badge-muted', label: 'Syncing…' };
  if (info.status === 'offline')
    return { cls: 'rem-badge-warn', label: info.pendingCount ? `Offline (${info.pendingCount})` : 'Offline' };
  if (info.status === 'auth-required') return { cls: 'rem-badge-warn', label: 'Token needed' };
  if (info.status === 'unconfigured') return { cls: 'rem-badge-warn', label: 'Not connected' };
  if (info.status === 'error') return { cls: 'rem-badge-err', label: 'Sync error' };
  return { cls: 'rem-badge-muted', label: 'Ready' };
}

/** @param {import('../../shared/permissions.js').NativePermissionStatus | null} [status] */
export function androidPermissionsSummaryBadge(status = AndroidPermissions.getCachedPermissionsStatus()) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) {
    return html`<span class="rem-badge rem-badge-muted">Android app</span>`;
  }
  if (!status) {
    return html`<span class="rem-badge rem-badge-muted">Checking…</span>`;
  }
  const summary = P.summarizeAndroidPermissions(status);
  if (summary.allGranted) {
    return html`<span class="rem-badge rem-badge-ok">${summary.grantedCount}/${summary.totalCount} allowed</span>`;
  }
  return html`<span class="rem-badge rem-badge-warn">${summary.missingCount} needed</span>`;
}

export function refreshAndroidBadgeSlot(slotId) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) return;
  AndroidPermissions.getAndroidPermissionsStatus()
    .then((status) => {
      const slot = document.getElementById(slotId);
      if (slot) setHtml(slot, androidPermissionsSummaryBadge(status));
    })
    .catch(() => {});
}
