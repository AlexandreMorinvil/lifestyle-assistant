// @ts-check
// The profile page (#/profile): the name used in greetings, synced across devices.
import { saveSettings } from '../core/data.js';
import { html, main, setHtml } from '../core/dom.js';
import { state } from '../core/state.js';
import { ico } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

export function renderProfile() {
  const { profile } = state.settings;
  setHtml(
    main,
    html`
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('user')} Profile</h1></div>
    <p class="muted">Personal information used across Lifestyle Assistant.</p>

    <form id="profile-form" class="card" autocomplete="off">
      <h3>Personal info</h3>
      <label>Your name
        <input name="name" value="${profile.name}" placeholder="e.g. Alex" autocomplete="name">
      </label>
      <p class="muted small">Used in greetings on your home screen and category dashboards, and synced across your devices.</p>
      <div class="row" style="margin-top:14px">
        <button type="submit" class="btn primary">${ico('save')} Save profile</button>
      </div>
    </form>
  </div>`,
  );

  const form = /** @type {HTMLFormElement} */ (document.getElementById('profile-form'));
  const doSave = async () => {
    const f = new FormData(form);
    try {
      await saveSettings({ profile: { name: String(f.get('name') || '').trim() } });
      toast('Profile saved');
    } catch (err) {
      toast(`Could not save: ${err.message}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}
