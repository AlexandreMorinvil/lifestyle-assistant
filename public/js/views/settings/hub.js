// @ts-check
// The settings hub (#/settings): one card per registered category with settings, plus Android and backend cards.
import { store } from '../../core/data.js';
import { html, main, setHtml } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { androidPermissionsSummaryBadge, backendStatusBadge, refreshAndroidBadgeSlot } from '../../ui/status-badges.js';
import { categories } from '../../categories/registry.js';

export function renderSettingsHub() {
  const androidBadge = androidPermissionsSummaryBadge();
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const bBadge = backendStatusBadge(syncInfo);
  let serverLabel = cfg.isNative ? 'No server configured' : 'Same-origin server';
  if (cfg.serverUrl) {
    try {
      serverLabel = new URL(cfg.serverUrl).host || cfg.serverUrl;
    } catch {
      serverLabel = cfg.serverUrl;
    }
  }

  const categoryCards = categories
    .filter((cat) => Boolean(cat.settings))
    .map((cat) => {
      const settings = /** @type {NonNullable<typeof cat.settings>} */ (cat.settings);
      const bg = cat.theme.cardBg;
      return html`
      <a href="#/settings/${cat.id}" class="settings-card">
        <span class="settings-card-ico${bg ? ' cat-themed' : ''}" style="${bg ? `--cat-bg: ${bg}` : ''}">${ico(cat.icon)}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>${settings.hubTitle}</h3>
            ${settings.hubBadge ? settings.hubBadge() : ''}
          </div>
          <p class="muted small">${settings.hubDescription}</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>`;
    });

  setHtml(
    main,
    html`
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('settings')} Settings</h1></div>
    <p class="muted">Choose a settings category to configure this device.</p>

    <div class="settings-list">
      ${categoryCards}

      <a href="#/settings/android" class="settings-card">
        <span class="settings-card-ico is-android">${ico('smartphone')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Android settings</h3>
            <span id="settings-android-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Device-specific Android settings and centralized app permissions.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/backend" class="settings-card">
        <span class="settings-card-ico is-backend">${ico('server')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Backend connection</h3>
            <span class="rem-badge ${bBadge.cls}">${bBadge.label}</span>
          </div>
          <p class="muted small">Server URL, API Bearer token, and multi-device synchronization · <span>${serverLabel}</span></p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`,
  );

  refreshAndroidBadgeSlot('settings-android-badge');
}
