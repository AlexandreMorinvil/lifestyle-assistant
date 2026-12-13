// @ts-check
// Sync status in the top bar (the pill) and the banner shown when the server is not set up.
import { store, refreshStateFromStore } from '../core/data.js';
import { toast } from './toast.js';
import { html } from '../core/dom.js';

export function updateSyncPill(info = store.getStatus()) {
  const pill = document.getElementById('sync-pill');
  if (!pill) return;
  const labelEl = pill.querySelector('.sync-label');
  let cls = 'sync-idle';
  let text = 'Synced';
  let title = 'Synced with server — click to sync now';

  if (info.status === 'syncing') {
    cls = 'sync-syncing';
    text = 'Syncing…';
    title = 'Synchronizing with server…';
  } else if (info.status === 'synced') {
    cls = info.waitingForServerUpdate ? 'sync-warn' : 'sync-ok';
    text = info.waitingForServerUpdate
      ? 'Server update'
      : info.pendingCount
        ? `Pending (${info.pendingCount})`
        : 'Synced';
    title = info.waitingForServerUpdate
      ? `Waiting for server update — ${info.deferredMoveCount} automatic Move update(s) are kept safely on this device`
      : info.lastSyncedAt
        ? `Synced at ${new Date(info.lastSyncedAt).toLocaleTimeString()} (rev ${info.lastSyncedRev}) — click to sync`
        : 'Synced — click to sync now';
  } else if (info.status === 'offline') {
    cls = 'sync-offline';
    text = info.pendingCount ? `Offline (${info.pendingCount})` : 'Offline';
    title = info.pendingCount
      ? `Offline — ${info.pendingCount} change(s) queued locally and will sync automatically`
      : 'Offline — changes are saved locally and sync automatically when reconnected';
  } else if (info.status === 'auth-required') {
    cls = 'sync-warn';
    text = 'Token needed';
    title = 'Server requires an API token — click to configure in Settings';
  } else if (info.status === 'unconfigured') {
    cls = 'sync-warn';
    text = 'Connect server';
    title = 'Set your server URL in Settings → Backend connection';
  } else if (info.status === 'error') {
    cls = 'sync-err';
    text = info.pendingCount ? `Retry (${info.pendingCount})` : 'Sync error';
    title = info.lastError || 'Sync failed — click to retry';
  }

  pill.className = `sync-pill ${cls}`;
  pill.title = title;
  if (labelEl) labelEl.textContent = text;
}

export function connectionBannerHtml() {
  const info = store.getStatus();
  if (info.status === 'unconfigured') {
    return html`<div class="card sync-banner"><div><strong>Connect your Lifestyle Assistant server</strong><p class="muted small">You can log offline right now. Add your Tailscale server URL in <b>Settings → Backend connection</b> to sync with your other devices.</p></div><a class="btn primary" href="#/settings/backend">Configure server</a></div>`;
  }
  if (info.status === 'auth-required') {
    return html`<div class="card sync-banner sync-banner-warn"><div><strong>API token required</strong><p class="muted small">Your server requires a Bearer token to sync. Enter your token in <b>Settings → Backend connection</b>.</p></div><a class="btn primary" href="#/settings/backend">Enter token</a></div>`;
  }
  if (info.waitingForServerUpdate) {
    return html`<div class="card sync-banner sync-banner-warn" data-testid="waiting-server-update-banner"><div><strong>Waiting for server update</strong><p class="muted small">Your automatic Move step updates are saved safely on this device and will upload once your server is updated. Sleep sync continues normally.</p></div></div>`;
  }
  return '';
}

/**
 * The "Sync now" buttons of the Data and backend pages: syncs, then reports the result in a toast.
 * @returns {Promise<boolean>} Whether the sync succeeded. The caller re-renders its page either way.
 */
export async function syncNowWithToast() {
  const ok = await store.syncNow();
  refreshStateFromStore();
  toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
  return ok;
}

/** Wires the sync pill: sync now, or open the backend settings when the server is not set up. */
export function setupSyncPill() {
  document.getElementById('sync-pill')?.addEventListener('click', async () => {
    const info = store.getStatus();
    if (info.status === 'unconfigured' || info.status === 'auth-required') {
      location.hash = '#/settings/backend';
      return;
    }
    const ok = await store.syncNow();
    refreshStateFromStore();
    if (ok) toast('Synced!');
    else if (store.getStatus().status === 'offline') toast('Offline — changes stay queued locally', 'warn');
  });
}
