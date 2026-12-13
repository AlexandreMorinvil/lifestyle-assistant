// @ts-check
// Android permission rows and their actions, shared by the permissions page and Sleep reminders.
import * as AndroidPermissions from '../permissions.js';
import { html } from '../core/dom.js';

export function renderAndroidPermissionRowsHtml(evaluatedGroup, { interactive = true } = {}) {
  const permBadge = (item) => {
    if (item.granted) return html`<span class="rem-badge rem-badge-ok">Allowed</span>`;
    if (!item.required) return html`<span class="rem-badge rem-badge-muted">Optional</span>`;
    return html`<span class="rem-badge rem-badge-warn">Needs permission</span>`;
  };

  const rows = evaluatedGroup.items.map((item) => {
    const badgeHtml = interactive ? permBadge(item) : html`<span class="rem-badge rem-badge-muted">Android app</span>`;
    const actionLabel = interactive ? (item.granted ? item.actionLabelWhenGranted : item.actionLabelWhenDenied) : null;
    const btnCls = item.granted || !item.required ? 'btn small' : 'btn small primary';
    const actionHtml = actionLabel
      ? html`<button type="button" class="${btnCls}" data-perm-action="${item.action}">${actionLabel}</button>`
      : '';

    return html`
      <div class="rem-perm-row">
        <div>
          <strong>${item.label}</strong> ${badgeHtml}
          <div class="small muted">${item.description}</div>
        </div>
        ${actionHtml}
      </div>`;
  });
  return html`${rows}`;
}

export function bindAndroidPermissionActions(container, onAfterAction) {
  if (!container) return;
  container.querySelectorAll('[data-perm-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.permAction;
      if (!action) return;
      await AndroidPermissions.triggerAndroidPermissionAction(action);
      if (onAfterAction) await onAfterAction();
    });
  });
}
