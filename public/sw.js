// Age of Emotes service worker: makes the page installable and lets VOD mode (which
// needs no server) start without a connection. The page itself is network first, so an
// update shows on the next load; hashed build files and emote pictures never change
// under the same name, so those come from the cache once fetched. Music is left to the
// browser's own cache (about 1 MB a track). Nothing about the player is stored here.
// Bump when a picture changes under the same name (5b8e197 re-cut emotes): old caches are dropped.
const CACHE = 'aoe-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (url.pathname.includes('/audio/')) return;
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // Checked with the server every time (not the browser's 10-minute copy), so an
        // update reload (src/client/update.ts) gets the new build.
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req)) || (await caches.match(self.registration.scope)) || Response.error();
      }
    })());
    return;
  }
  if (/\/(assets|emotes|icons)\//.test(url.pathname) || url.pathname.endsWith('.webmanifest') || url.pathname.endsWith('favicon.png')) {
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })());
  }
});
