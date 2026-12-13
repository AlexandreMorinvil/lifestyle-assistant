// @ts-check
// The #/settings/<section>/<page> routes: picks the settings page, including the Sleep and Move ones.
import { renderActivityGoals } from '../../categories/move/goals.js';
import { renderGoals } from '../../categories/sleep/objectives.js';
import { renderSleepReminders } from '../../categories/sleep/reminders-settings.js';
import { renderSleepSettingsHub } from '../../categories/sleep/settings.js';
import { renderAndroidSettingsHub } from './android.js';
import { renderBackendSettings } from './backend.js';
import { renderSettingsHub } from './hub.js';
import { renderAndroidPermissions } from './permissions.js';

export function renderSettings(section, sub) {
  if (section === 'sleep') {
    if (sub === 'objectives') {
      renderGoals();
      return;
    }
    if (sub === 'reminders') {
      renderSleepReminders();
      return;
    }
    renderSleepSettingsHub();
    return;
  }
  if (section === 'move' || section === 'activity') {
    renderActivityGoals();
    return;
  }
  if (section === 'android') {
    if (sub === 'permissions') {
      renderAndroidPermissions();
      return;
    }
    renderAndroidSettingsHub();
    return;
  }
  if (section === 'backend') {
    renderBackendSettings();
    return;
  }
  renderSettingsHub();
}
