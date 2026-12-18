// @ts-check
// The Data page (#/data): JSON backup and CSV export (columns from the category registry), JSON import, and sync status.
import { entries, refreshStateFromStore, store } from '../core/data.js';
import { shortDate, todayKey } from '../core/dates.js';
import { html, main, setHtml } from '../core/dom.js';
import { state } from '../core/state.js';
import { ico } from '../ui/icons.js';
import { backendStatusBadge } from '../ui/status-badges.js';
import { syncNowWithToast } from '../ui/sync-status.js';
import { toast } from '../ui/toast.js';
import { categories } from '../categories/registry.js';

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function renderData() {
  const allEntries = entries();
  const keys = Object.keys(allEntries)
    .filter((k) => categories.some((c) => c.hasData(allEntries[k])))
    .sort();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);
  setHtml(
    main,
    html`
  <div class="page-head"><h1>${ico('database')} Your data</h1></div>

  <section class="grid cards2">
    <div class="card">
      <h3>Export</h3>
      <p class="muted">${keys.length} days logged${keys.length ? ` (${shortDate(keys[0])} → ${shortDate(/** @type {string} */ (keys.at(-1)))})` : ''}. Downloads daily entries and settings (JSON/CSV). Server data is stored in SQLite (<code>data/lifestyle.db</code>) with daily JSON and full SQLite snapshot backups in <code>data/backups/</code>.</p>
      <div class="row"><button class="btn primary" id="exp-json">${ico('download')} Download JSON backup</button><button class="btn" id="exp-csv">${ico('download')} Export CSV (Excel)</button></div>
    </div>
    <div class="card">
      <h3>Import</h3>
      <p class="muted">Restore a JSON backup exported from this app. Matching dates are merged cleanly and synced across all devices.</p>
      <input type="file" id="imp" accept=".json,application/json">
      <p class="muted small">To import an Excel workbook in the original template format, run:<br><code>python tools/import_excel.py "path\\to\\Habits Template.xlsx"</code></p>
    </div>
  </section>

  <section class="card">
    <h3>Training data</h3>
    <p class="muted">Training has its own backup file. Restore Sports Tracker history here or export workouts and sets as CSV.</p>
    <a class="btn" href="#/training/data">${ico('dumbbell')} Training export &amp; import</a>
  </section>

  <section class="card data-sync-strip">
    <div>
      <div class="data-sync-title">
        <strong>${ico('server')} Backend connection</strong>
        <span class="rem-badge ${badge.cls}">${badge.label}</span>
      </div>
      <p class="muted small">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${lastSyncLabel}</p>
    </div>
    <div class="row">
      <button type="button" class="btn" id="data-sync-now">Sync now</button>
      <a class="btn primary" href="#/settings/backend">${ico('settings')} Backend settings</a>
    </div>
  </section>`,
  );

  /** @type {HTMLElement} */ (document.getElementById('data-sync-now')).onclick = async () => {
    await syncNowWithToast();
    renderData();
  };

  /** @type {HTMLElement} */ (document.getElementById('exp-json')).onclick = () =>
    download(
      `lifestyle-backup-${todayKey()}.json`,
      JSON.stringify(
        {
          version: state.doc.version ?? 1,
          rev: state.doc.rev ?? 0,
          updatedAt: state.doc.updatedAt ?? new Date().toISOString(),
          settings: state.doc.settings || {},
          entries: state.doc.entries || {},
        },
        null,
        2,
      ),
      'application/json',
    );
  /** @type {HTMLElement} */ (document.getElementById('exp-csv')).onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = [
      'date',
      ...categories.flatMap((c) => [...(c.csv?.extraColumns ?? []).map((col) => col.header), ...c.fields]),
    ];
    const lines = keys.map((k) => {
      const x = allEntries[k] || {};
      const row = [
        k,
        ...categories.flatMap((c) => [
          ...(c.csv?.extraColumns ?? []).map((col) => col.value(allEntries, k, state.settings)),
          ...c.fields.map((f) => (c.csv?.formatField ? c.csv.formatField(f, x) : x[f])),
        ]),
      ];
      return row.map(q).join(',');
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
      toast(res.backup ? `${msg}. Previous data saved as ${res.backup}` : msg);
      renderData();
    } catch (err) {
      toast(`Import failed: ${err.message}`, 'error');
    }
  };
}
