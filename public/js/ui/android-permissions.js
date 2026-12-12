// @ts-check
// Android permission rows and their actions, shared by the permissions page and Sleep reminders.
import * as AndroidPermissions from '../permissions.js';
import { esc } from '../core/dom.js';

export function renderAndroidPermissionRowsHtml(evaluatedGroup, { interactive = true } = {}) {
  const permBadge = (ok) =>
    ok
      ? '<span class="rem-badge rem-badge-ok">Allowed</span>'
      : '<span class="rem-badge rem-badge-warn">Needs permission</span>';

  return evaluatedGroup.items
    .map((item) => {
      const badgeHtml = interactive
        ? permBadge(item.granted)
        : '<span class="rem-badge rem-badge-muted">Android app</span>';
      const actionLabel = interactive
        ? item.granted
          ? item.actionLabelWhenGranted
          : item.actionLabelWhenDenied
        : null;
      const btnCls = item.granted ? 'btn small' : 'btn small primary';
      const actionHtml = actionLabel
        ? `<button type="button" class="${btnCls}" data-perm-action="${esc(item.action)}">${esc(actionLabel)}</button>`
        : '';

      return `
      <div class="rem-perm-row">
        <div>
          <strong>${esc(item.label)}</strong> ${badgeHtml}
          <div class="small muted">${esc(item.description)}</div>
        </div>
        ${actionHtml}
      </div>`;
    })
    .join('');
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
