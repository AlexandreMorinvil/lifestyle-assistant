// @ts-check
// Light/dark theme toggle and the per-category accent and browser theme colour.

const DEFAULT_THEME_COLORS = {
  light: '#6d4c91',
  dark: '#322146',
};

/** @type {import('../../shared/types.js').CategoryTheme | null} */
let activeCategoryTheme = null;

export function syncThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  meta.setAttribute('content', activeCategoryTheme?.themeColor?.[mode] || DEFAULT_THEME_COLORS[mode]);
}

/**
 * Applies a category's theme (accent, `data-category` attribute and browser theme-color), or restores the default
 * app theme when `category` is null.
 * @param {{ id: string, theme?: import('../../shared/types.js').CategoryTheme } | null} category
 */
export function applyCategoryTheme(category) {
  if (category) {
    document.documentElement.dataset.category = category.id;
    if (category.theme?.accent) {
      document.documentElement.style.setProperty('--accent', category.theme.accent);
    } else {
      document.documentElement.style.removeProperty('--accent');
    }
    activeCategoryTheme = category.theme ?? null;
  } else {
    delete document.documentElement.dataset.category;
    document.documentElement.style.removeProperty('--accent');
    activeCategoryTheme = null;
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
