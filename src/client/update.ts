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

/**
 * The game server turned a request away for being on other rules. If a newer page is out,
 * that's it: reload. If not, the server was updated first and the page is a few minutes
 * behind (the two deploy separately): reloading would only get the same page, so say so.
 */
export async function updateForServer(say: (text: string) => void) {
  if (VERSION !== 'dev') {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
      const v = r.ok ? ((await r.json()) as { version?: string }) : null;
      if (!v?.version || v.version === VERSION) { say('The game is being updated. Try again in a minute.'); return; }
    } catch {
      say('The game is being updated. Try again in a minute.');
      return;
    }
  }
  say('The game has been updated. Reloading\u2026');
  window.setTimeout(update, 1500);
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
