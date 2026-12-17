// Light or dark paper. The device's setting decides unless the player picked one;
// the pick is kept in this browser (aoe.theme). index.html runs the same check
// before the page paints, so it never flashes the wrong colours.
export type ThemePick = 'auto' | 'light' | 'dark';
const KEY = 'aoe.theme';
const dark = window.matchMedia('(prefers-color-scheme: dark)');

export function themePick(): ThemePick {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; }
}

/** Sets data-theme on <html> and the browser's bar colour, and tells the canvas to repaint. */
export function applyTheme() {
  const pick = themePick();
  const theme = pick === 'auto' ? (dark.matches ? 'dark' : 'light') : pick;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1b1c21' : '#fbfaf4');
  document.querySelectorAll<HTMLButtonElement>('.theme-btn').forEach(label);
  window.dispatchEvent(new Event('aoe-theme'));
}

function label(b: HTMLButtonElement) {
  const pick = themePick();
  b.textContent = pick === 'dark' ? '\u263E' : pick === 'light' ? '\u2600' : '\u25D0';
  b.title = `${LABEL[pick]} (click to change)`;
  b.setAttribute('aria-label', LABEL[pick]);
}

export function setThemePick(pick: ThemePick) {
  try { if (pick === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pick); } catch { /* private mode */ }
  applyTheme();
}

dark.addEventListener('change', () => { if (themePick() === 'auto') applyTheme(); });

const LABEL: Record<ThemePick, string> = { auto: 'Theme: device', light: 'Theme: light', dark: 'Theme: dark' };
const NEXT: Record<ThemePick, ThemePick> = { auto: 'light', light: 'dark', dark: 'auto' };

/** A button that steps through device, light and dark. */
export function themeButton(className = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `theme-btn ${className}`.trim();
  b.onclick = () => setThemePick(NEXT[themePick()]);
  label(b);
  return b;
}
