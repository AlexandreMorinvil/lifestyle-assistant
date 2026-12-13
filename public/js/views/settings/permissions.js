// @ts-check
// Android permissions (#/settings/android/permissions): every permission the app asks for, by feature.
import * as P from '../../../shared/permissions.js';
import * as AndroidPermissions from '../../permissions.js';
import { html, main, setHtml } from '../../core/dom.js';
import { bindAndroidPermissionActions, renderAndroidPermissionRowsHtml } from '../../ui/android-permissions.js';
import { ico } from '../../ui/icons.js';
import { androidPermissionsSummaryBadge } from '../../ui/status-badges.js';

function androidPermissionGroupBadge(evaluatedGroup, interactive) {
  if (!interactive) {
    const label = evaluatedGroup.totalCount === 1 ? '1 permission' : `${evaluatedGroup.totalCount} permissions`;
    return html`<span class="rem-badge rem-badge-muted">${label}</span>`;
  }
  if (!evaluatedGroup.active) {
    return html`<span class="rem-badge rem-badge-muted">Off</span>`;
  }
  if (evaluatedGroup.allGranted) {
    return html`<span class="rem-badge rem-badge-ok">${evaluatedGroup.grantedCount}/${evaluatedGroup.totalCount} allowed</span>`;
  }
  return html`<span class="rem-badge rem-badge-warn">${evaluatedGroup.missingCount} needed</span>`;
}

export function renderAndroidPermissions() {
  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const initialBadge = isAndroid
    ? androidPermissionsSummaryBadge()
    : html`<span class="rem-badge rem-badge-muted">Android app only</span>`;

  setHtml(
    main,
    html`
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/android">${ico('arrowLeft')} Android settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('shieldCheck')} Permissions</h1>
    <span id="android-perms-page-badge">${initialBadge}</span>
  </div>
  <p class="muted">${
    isAndroid
      ? 'Manage all Android permissions requested by Lifestyle Assistant in one place. Status stays synchronized with each feature’s settings.'
      : 'Android permissions are managed directly inside the Lifestyle Assistant Android app on your phone or tablet. Below are all permissions requested across the app.'
  }</p>
  <div id="android-perms-content"></div>`,
  );

  renderAndroidPermissionsContent();
}

export async function renderAndroidPermissionsContent() {
  const host = document.getElementById('android-perms-content');
  if (!host) return;

  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const status = isAndroid ? (await AndroidPermissions.getAndroidPermissionsStatus()) || {} : {};

  // Guard against route change while awaiting native status
  const currentHost = document.getElementById('android-perms-content');
  if (!currentHost || currentHost !== host) return;

  const summary = P.summarizeAndroidPermissions(status);
  const pageBadge = document.getElementById('android-perms-page-badge');
  if (pageBadge) {
    setHtml(
      pageBadge,
      isAndroid
        ? androidPermissionsSummaryBadge(status)
        : html`<span class="rem-badge rem-badge-muted">Android app only</span>`,
    );
  }

  setHtml(
    currentHost,
    html`
    ${summary.groups.map(
      (group) => html`
      <section class="card perm-group-card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${ico(group.icon)} ${group.title}</h3>
            ${androidPermissionGroupBadge(group, isAndroid)}
          </div>
          ${
            group.settingsHref
              ? html`<a class="btn btn-sm" href="${group.settingsHref}">${group.settingsLabel || 'Open settings'} ${ico('chevronRight')}</a>`
              : ''
          }
        </div>
        <p class="muted small">${group.description}</p>
        <div class="rem-perms perm-group-list">
          ${renderAndroidPermissionRowsHtml(group, { interactive: isAndroid })}
        </div>
      </section>`,
    )}
    <p class="muted small perm-footnote">Permissions required by future app features will also appear here automatically.</p>`,
  );

  if (isAndroid) {
    bindAndroidPermissionActions(currentHost, () => renderAndroidPermissionsContent());
  }
}
