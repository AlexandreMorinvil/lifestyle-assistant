// @ts-check
// Android settings (#/settings/android): links to the Android pages, such as permissions.
import * as P from '../../../shared/permissions.js';
import { html, main, setHtml } from '../../core/dom.js';
import { ico } from '../../ui/icons.js';
import { androidPermissionsSummaryBadge, refreshAndroidBadgeSlot } from '../../ui/status-badges.js';

export function renderAndroidSettingsHub() {
  const androidBadge = androidPermissionsSummaryBadge();
  const groupTitles = P.listPermissionGroups().map((g) => g.title);
  const groupSummary = groupTitles.length ? `Currently used by: ${groupTitles.join(', ')}.` : '';

  setHtml(
    main,
    html`
  <div class="settings-hub">
    <div class="settings-nav-top">
      <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
    </div>
    <div class="page-head">
      <h1>${ico('smartphone')} Android settings</h1>
    </div>
    <p class="muted">Settings specific to the Lifestyle Assistant Android app on this device.</p>

    <div class="settings-list">
      <a href="#/settings/android/permissions" class="settings-card">
        <span class="settings-card-ico is-permissions">${ico('shieldCheck')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Permissions</h3>
            <span id="android-perms-hub-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Centralized Android permissions requested across all features of the app. ${groupSummary}</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`,
  );

  refreshAndroidBadgeSlot('android-perms-hub-badge');
}
