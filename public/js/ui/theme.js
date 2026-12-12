// @ts-check
// Light/dark theme toggle and the per-category browser theme colour.

const CATEGORY_THEME_COLORS = {
  light: { default: '#6d4c91', sleep: '#27569b', move: '#bf1f2f' },
  dark: { default: '#322146', sleep: '#13284a', move: '#63131b' },
};

export function syncThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const cat = document.documentElement.dataset.category || 'default';
  meta.setAttribute('content', CATEGORY_THEME_COLORS[mode][cat] || CATEGORY_THEME_COLORS[mode].default);
}

export function applyCategoryTheme(category) {
  if (category) {
    document.documentElement.dataset.category = category;
  } else {
    delete document.documentElement.dataset.category;
  }
  syncThemeColorMeta();
}

/** Wires the light/dark button in the top bar. */
export function setupThemeToggle() {
  /** @type {HTMLElement} */ (document.getElementById('theme')).onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    syncThemeColorMeta();
  };
}
