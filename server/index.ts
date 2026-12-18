import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { SESSION_COOKIE, SESSION_TTL_MS, createSession, endSession, finishLogin, readCookie, startLogin, userForSession } from './auth';
import { openDb } from './db';
import { loadEnv } from './env';
import { Lobby } from './rooms';
import { refreshTeam, warTally } from './team';
import { vodRoutes } from './vod';
import { feedbackRoutes } from './feedback';
import { adminRoutes } from './admin';
import { ipLog } from './ips';
import { tournaments } from './tournament';

const env = loadEnv();
const db = openDb(env.DATA_DIR);
const lobby = new Lobby(db);
const app = new Hono();
const secure = env.NODE_ENV === 'production';

app.use('/api/*', cors({ origin: new URL(env.SITE_ORIGIN).origin, credentials: true }));
// Which accounts play from the same address (server/ips.ts), noted for signed-in requests.
const ips = ipLog(db, env.DATA_DIR);
app.use('/api/*', async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const user = userForSession(db, token);
    if (user) ips.seen(user.id, c.req.header('cf-connecting-ip'));
  }
  return next();
});

function setSession(c: Parameters<typeof setCookie>[0], token: string) {
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_MS / 1000 });
}

app.get('/api/health', (c) => c.json({ ok: true, ...lobby.stats }));

app.get('/api/me', (c) => c.json({ user: userForSession(db, getCookie(c, SESSION_COOKIE)) }));

app.route('/api/vod', vodRoutes(db));
// Tournaments (server/tournament.ts): pages ask every few seconds, and this clock plays a
// round whose time is up when nobody is asking.
// Locally (dev sign-in only) AOE_TOURNAMENT_SIZE makes a smaller lobby to try it with.
const devSize = env.DEV_LOGIN === '1' && process.env.AOE_TOURNAMENT_SIZE ? Number(process.env.AOE_TOURNAMENT_SIZE) : undefined;
const tourney = tournaments(db, { size: devSize, addressOf: (c) => { const ip = c.req.header('cf-connecting-ip'); return ip ? ips.hash(ip) : null; } });
app.route('/api/vod/tournament', tourney.app);
setInterval(() => void tourney.tick().catch((e: unknown) => console.error('tournament tick', e)), 3000).unref();
app.route('/api/feedback', feedbackRoutes(db));
app.route('/api/admin', adminRoutes(db));

/** The YEE vs PEPE war: online wins by team. */
app.get('/api/war', (c) => c.json(warTally(db)));

app.get('/api/auth/login', (c) => {
  const ret = c.req.query('return');
  if (!env.oauth) return c.redirect(`/api/auth/dev?return=${encodeURIComponent(ret ?? env.SITE_ORIGIN)}`);
  return c.redirect(startLogin(db, env, ret));
});

const CallbackQuery = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(200) });
app.get('/api/auth/callback', async (c) => {
  const q = CallbackQuery.safeParse(c.req.query());
  if (!q.success) return c.text('Sign-in failed: missing code.', 400);
  try {
    const { session, returnTo } = await finishLogin(db, env, q.data.code, q.data.state);
    setSession(c, session);
    return c.redirect(returnTo);
  } catch (e) {
    return c.text(`Sign-in failed: ${(e as Error).message}`, 400);
  }
});

app.post('/api/auth/logout', (c) => {
  endSession(db, getCookie(c, SESSION_COOKIE));
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

// Local testing without destiny.gg: pick any name. loadEnv refuses this in production.
if (env.DEV_LOGIN === '1') {
  const DevName = z.string().regex(/^[A-Za-z0-9_]{3,20}$/);
  app.get('/api/auth/dev', async (c) => {
    const ret = c.req.query('return') ?? env.SITE_ORIGIN;
    const name = DevName.safeParse(c.req.query('name'));
    if (!name.success) {
      return c.html(`<!doctype html><meta name="viewport" content="width=device-width"><title>Dev sign-in</title>
        <form style="font-family:monospace;padding:24px">Dev sign-in name (3–20 letters/digits):
        <input name="name" autofocus> <input type="hidden" name="return" value="${ret.replace(/"/g, '&quot;')}"><button>Sign in</button></form>`);
    }
    const id = `dev:${name.data.toLowerCase()}`;
    setSession(c, createSession(db, id, name.data));
    await refreshTeam(db, env.CHAT_ARCHIVE_URL, { id, name: name.data });
    return c.redirect(ret.startsWith(env.SITE_ORIGIN) ? ret : env.SITE_ORIGIN);
  });
}

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`age-of-emotes server on :${info.port} (${env.oauth ? 'destiny.gg sign-in' : 'dev sign-in'})`);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const user = userForSession(db, readCookie(req.headers.cookie, SESSION_COOKIE));
  const origin = req.headers.origin;
  const allowed = !origin || origin === new URL(env.SITE_ORIGIN).origin || env.NODE_ENV !== 'production';
  if (url.pathname !== '/ws' || !user || !allowed) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => lobby.connect(ws, user));
});
