// @ts-check
// Backend connection (#/settings/backend): server URL, API token, connection test and manual sync.
import { normalizeServerUrl } from '../../config.js';
import { refreshStateFromStore, store } from '../../core/data.js';
import { esc, main } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { backendStatusBadge } from '../../ui/status-badges.js';
import { toast } from '../../ui/toast.js';

export function renderBackendSettings() {
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);

  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('server')} Backend connection</h1>
    <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
  </div>
  <section class="card">
    <div class="card-head">
      <h3>Server connection &amp; multi-device sync</h3>
      <span class="small muted">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</span>
    </div>
    <p class="muted small">${
      cfg.isNative
        ? 'Enter your private Tailscale server URL (e.g. <code>https://lifestyle-assistant.&lt;tailnet&gt;.ts.net</code>) to synchronize this tablet with your server.'
        : 'Leave Server URL blank when opening this app directly from your server. On a tablet app, enter your Tailscale HTTPS URL.'
    }</p>
    <form id="conn-form" class="conn-form">
      <div class="grid cards2">
        <label>Server URL
          <input type="url" name="serverUrl" value="${esc(cfg.serverUrl)}" placeholder="${cfg.isNative ? 'https://lifestyle-assistant.tailnet.ts.net' : 'Same origin (blank)'}">
        </label>
        <label>API Bearer Token <span class="muted small">(optional)</span>
          <input type="password" name="apiToken" value="${esc(cfg.apiToken)}" placeholder="Leave blank if API_TOKEN is not set" autocomplete="off">
        </label>
      </div>
      <div class="row">
        <button type="submit" class="btn primary">${ico('save')} Save &amp; sync</button>
        <button type="button" class="btn" id="conn-test">Test connection</button>
        <button type="button" class="btn" id="conn-sync">Sync now</button>
      </div>
      <p class="muted small" id="conn-msg">Device ID: <code>${esc(cfg.clientId)}</code>${syncInfo.lastError ? ` · Last issue: ${esc(syncInfo.lastError)}` : ''}</p>
    </form>
  </section>`;

  const connForm = /** @type {HTMLFormElement} */ (document.getElementById('conn-form'));
  const connMsg = /** @type {HTMLElement} */ (document.getElementById('conn-msg'));
  connForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    const res = await store.updateConnection({ serverUrl, apiToken });
    refreshStateFromStore();
    if (res.ok) {
      toast('Connected & synced!');
      renderBackendSettings();
    } else {
      const msg = res.status?.lastError || 'Could not sync with server';
      toast(esc(msg), 'warn');
      renderBackendSettings();
    }
  };
  /** @type {HTMLElement} */ (document.getElementById('conn-test')).onclick = async () => {
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    connMsg.textContent = 'Testing connection…';
    try {
      const h = await store.testConnection({ serverUrl, apiToken });
      if (h.authRequired && !h.authenticated) {
        connMsg.textContent = `Server v${h.version} reachable, but a valid API Bearer token is required.`;
        toast('Server reachable — valid API token required', 'warn');
      } else {
        connMsg.textContent = `Connected to server v${h.version} (rev ${h.serverRev ?? 0}${h.authRequired ? ', token verified' : ''}).`;
        toast('Connection successful!');
      }
    } catch (err) {
      connMsg.textContent = `Connection failed: ${err.message}`;
      toast(`Connection failed: ${esc(err.message)}`, 'error');
    }
  };
  /** @type {HTMLElement} */ (document.getElementById('conn-sync')).onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderBackendSettings();
  };
}
