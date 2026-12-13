// @ts-check
// The #/settings/<section>/<page> routes: dispatches registered category settings and app-level settings pages.
import { getCategory } from '../../categories/registry.js';
import { renderAndroidSettingsHub } from './android.js';
import { renderBackendSettings } from './backend.js';
import { renderSettingsHub } from './hub.js';
import { renderAndroidPermissions } from './permissions.js';

export function renderSettings(section, sub) {
  const cat = getCategory(section);
  if (cat?.settings) {
    const subPage = sub ? cat.settings.subPages?.[sub] : undefined;
    if (subPage) subPage.render();
    else cat.settings.render();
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
