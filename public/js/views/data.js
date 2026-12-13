// @ts-check
// The Data page (#/data): JSON backup and CSV export, JSON import, and the sync status.
import * as Act from '../../shared/activity.js';
import * as S from '../../shared/stats.js';
import { activityLoggedKeys, entries, loggedKeys, refreshStateFromStore, store } from '../core/data.js';
import { shortDate, todayKey } from '../core/dates.js';
import { esc, main } from '../core/dom.js';
import { state } from '../core/state.js';
import { ico } from '../ui/icons.js';
import { backendStatusBadge } from '../ui/status-badges.js';
import { toast } from '../ui/toast.js';

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function renderData() {
  const keys = [...new Set([...loggedKeys(), ...activityLoggedKeys()])].sort();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);
  main.innerHTML = `
  <div class="page-head"><h1>${ico('database')} Your data</h1></div>

  <section class="grid cards2">
    <div class="card">
      <h3>Export</h3>
      <p class="muted">${keys.length} days logged${keys.length ? ` (${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))})` : ''}. Server data is stored in SQLite (<code>data/lifestyle.db</code>) with daily JSON backups in <code>data/backups/</code>, and cached locally on this device for offline use.</p>
      <div class="row"><button class="btn primary" id="exp-json">${ico('download')} Download JSON backup</button><button class="btn" id="exp-csv">${ico('download')} Export CSV (Excel)</button></div>
    </div>
    <div class="card">
      <h3>Import</h3>
      <p class="muted">Restore a JSON backup exported from this app. Matching dates are merged cleanly and synced across all devices.</p>
      <input type="file" id="imp" accept=".json,application/json">
      <p class="muted small">To import an Excel workbook in the original template format, run:<br><code>python tools/import_excel.py "path\\to\\Habits Template.xlsx"</code></p>
    </div>
  </section>

  <section class="card data-sync-strip">
    <div>
      <div class="data-sync-title">
        <strong>${ico('server')} Backend connection</strong>
        <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
      </div>
      <p class="muted small">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</p>
    </div>
    <div class="row">
      <button type="button" class="btn" id="data-sync-now">Sync now</button>
      <a class="btn primary" href="#/settings/backend">${ico('settings')} Backend settings</a>
    </div>
  </section>`;

  /** @type {HTMLElement} */ (document.getElementById('data-sync-now')).onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderData();
  };

  /** @type {HTMLElement} */ (document.getElementById('exp-json')).onclick = () =>
    download(`lifestyle-backup-${todayKey()}.json`, JSON.stringify(state.doc, null, 2), 'application/json');
  /** @type {HTMLElement} */ (document.getElementById('exp-csv')).onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = ['date', 'score', 'sleepHours', ...S.SLEEP_FIELDS, ...Act.ACTIVITY_FIELDS];
    const lines = keys.map((k) => {
      const x = entries()[k] || {};
      const sl = S.nightSleepHours(entries(), k);
      return [
        k,
        S.dayScore(entries(), k, state.settings)?.score,
        sl == null ? null : sl.toFixed(2),
        ...S.SLEEP_FIELDS.map((f) => (f === 'napMin' ? S.napMinutes(x) : x[f])),
        ...Act.ACTIVITY_FIELDS.map((f) => x[f]),
      ]
        .map(q)
        .join(',');
    });
    download(`lifestyle-${todayKey()}.csv`, `\ufeff${[header.map(q).join(','), ...lines].join('\n')}`, 'text/csv');
  };
  /** @type {HTMLElement} */ (document.getElementById('imp')).onchange = async (ev) => {
    const file = /** @type {FileList} */ (/** @type {HTMLInputElement} */ (ev.target).files)[0];
    if (!file) return;
    try {
      const doc = JSON.parse(await file.text());
      if (!doc.entries || typeof doc.entries !== 'object') throw new Error('No "entries" found in file');
      const n = Object.keys(doc.entries).length;
      if (!confirm(`Import ${n} days from ${file.name}? Matching dates will be updated.`)) return;
      const importSettings = Boolean(doc.settings && confirm('Also import objectives and profile from this file?'));
      const res = await store.importBackup(doc, { importSettings });
      refreshStateFromStore();
      const msg = res.mode === 'offline-queued' ? `Imported ${n} days offline (queued to sync)` : `Imported ${n} days`;
      toast(res.backup ? `${msg}. Previous data saved as ${esc(res.backup)}` : msg);
      renderData();
    } catch (err) {
      toast(`Import failed: ${esc(err.message)}`, 'error');
    }
  };
}
