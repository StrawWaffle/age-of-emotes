/**
 * Keeping an open page up to date. The page itself always loads fresh (public/sw.js), but
 * a tab or an installed app left open keeps running the build it started with. So the page
 * looks at version.json (written by the build) when it comes back to the screen, when you
 * go back to the menu and every 10 minutes, and when a newer build is out:
 * - back on screen while on the menu, it reloads straight away;
 * - otherwise the menu says so, with an Update button. A run is never interrupted.
 * The game server also turns away turns from a page on older rules (server/vod.ts), and
 * then the page reloads itself; the turn's moves are kept and come back after it.
 */
export const VERSION = __VERSION__;
export const COMMIT = __COMMIT__;

const CHECK_MS = 10 * 60_000;
let newer: string | null = null;
let onNewer: ((version: string) => void) | null = null;
let inMenu: () => boolean = () => false;

async function check(): Promise<boolean> {
  if (VERSION === 'dev' || newer) return !!newer;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return false;
    const v = (await r.json()) as { version?: string };
    if (v.version && v.version !== VERSION) {
      newer = v.version;
      onNewer?.(newer);
    }
  } catch { /* offline: try again later */ }
  return !!newer;
}

export function update() {
  location.reload();
}

/** Starts checking. `menu` says whether the menu is what's on screen (a safe moment to reload). */
export function watchForUpdates(opts: { inMenu: () => boolean; onNewer: (version: string) => void }) {
  inMenu = opts.inMenu;
  onNewer = opts.onNewer;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    if ((await check()) && inMenu() && !document.querySelector('dialog[open]')) update();
  });
  setInterval(() => { if (!document.hidden) void check(); }, CHECK_MS);
  setTimeout(() => void check(), 5000);
}

/** Going back to the menu: look again. */
export function checkForUpdate() {
  void check();
}
