// The owner's pages: feedback sent from the game and the VOD balance numbers. Behind a
// key: only its SHA-256 is here (ADMIN_KEY_SHA256 in the environment overrides it). The
// key itself is kept outside the repo. Signing in sets a cookie for these pages only.
import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { VOD_RULES } from '../src/sim/vod';
import type { Db } from './db';
import { sharedAddresses, sharedInTournaments } from './ips';
import { FEW, STAGES, vodReport, winRate, type Row, type Tally } from './vod-report';

const KEY_HASH = process.env.ADMIN_KEY_SHA256 || 'f349b1b0077af8fb81c138b36ef6ee0ed55d21eab762635c8c57b85b131d513a';
const COOKIE = 'aoe_admin';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const sha = (s: string) => createHash('sha256').update(s).digest();
const keyOk = (key: string | undefined) => !!key && timingSafeEqual(sha(key), Buffer.from(KEY_HASH, 'hex'));

const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
  body { font: 15px/1.45 system-ui, sans-serif; margin: 20px; color: #1d1d1b; background: #fbfaf4; }
  @media (prefers-color-scheme: dark) { body { color: #eceae2; background: #1c1c1f; } td, th { border-color: #444 !important; } a { color: #9cc4ff; } }
  table { border-collapse: collapse; margin: 8px 0 24px; }
  td, th { border-bottom: 1px solid #ddd; padding: 4px 10px; text-align: left; vertical-align: top; }
  td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
  .few { opacity: .5; }
  .text { white-space: pre-wrap; max-width: 60ch; }
  nav a { margin-right: 14px; }
  button { font: inherit; }
</style>
<nav><a href="/api/admin">Feedback</a><a href="/api/admin/balance">Balance</a><a href="/api/admin/accounts">Shared addresses</a><a href="/api/admin/logout">Sign out</a></nav>
<h1>${esc(title)}</h1>${body}`;

export function adminRoutes(db: Db) {
  const app = new Hono();
  const tries = new Map<string, number[]>();
  const isAdmin = (c: Context) => keyOk(getCookie(c, COOKIE));

  app.post('/login', async (c) => {
    const ip = c.req.header('cf-connecting-ip') ?? 'local';
    const now = Date.now();
    const t = (tries.get(ip) ?? []).filter((x) => now - x < 3_600_000);
    if (t.length >= 10) return c.text('Too many tries. Wait an hour.', 429);
    t.push(now);
    tries.set(ip, t);
    const key = String((await c.req.parseBody()).key ?? '');
    if (!keyOk(key)) return c.html(page('Admin', '<p>Wrong key.</p><p><a href="/api/admin">Try again</a></p>'), 401);
    setCookie(c, COOKIE, key, { httpOnly: true, secure: c.req.url.startsWith('https:'), sameSite: 'Strict', path: '/api/admin', maxAge: 30 * 86400 });
    return c.redirect('/api/admin');
  });

  app.get('/logout', (c) => { deleteCookie(c, COOKIE, { path: '/api/admin' }); return c.redirect('/api/admin'); });

  app.use('*', async (c, next) => {
    if (isAdmin(c)) return next();
    return c.html(page('Admin', `<form method="post" action="/api/admin/login"><label>Key <input name="key" type="password" autocomplete="current-password" autofocus></label> <button>Open</button></form>`), 401);
  });

  /** Feedback, newest first. Done ones can be deleted. */
  app.get('/', (c) => {
    const rows = db.prepare(`SELECT f.id, f.kind, f.text, f.context, f.created_at, u.name FROM feedback f
      LEFT JOIN users u ON u.id = f.user_id ORDER BY f.created_at DESC LIMIT 500`).all() as
      { id: number; kind: string; text: string; context: string; created_at: number; name: string | null }[];
    const kinds = { bug: 'Bug', emote: 'Emote idea', other: 'Other' } as Record<string, string>;
    const body = rows.length ? `<table><tr><th>When</th><th>Kind</th><th>From</th><th>Text</th><th>Context</th><th></th></tr>${rows.map((r) => {
      const ctx = JSON.parse(r.context) as Record<string, unknown>;
      const where = [ctx.screen === 'vod' ? `VOD${ctx.round ? ` round ${ctx.round}` : ''}${ctx.online ? ' online' : ''}` : 'menu', ctx.phone ? 'phone' : 'desktop', `rules ${ctx.rules}`, String(ctx.release).slice(0, 12)].join(', ');
      return `<tr><td>${new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ')}</td><td>${esc(kinds[r.kind] ?? r.kind)}</td>
        <td>${r.name ? esc(r.name) : '<i>signed out</i>'}</td><td class="text">${esc(r.text)}</td><td>${esc(where)}</td>
        <td><form method="post" action="/api/admin/feedback/${r.id}/delete"><button>Delete</button></form></td></tr>`;
    }).join('')}</table>` : '<p>Nothing yet.</p>';
    return c.html(page(`Feedback (${rows.length})`, body));
  });

  app.post('/feedback/:id/delete', (c) => {
    db.prepare(`DELETE FROM feedback WHERE id = ?`).run(Number(c.req.param('id')));
    return c.redirect('/api/admin');
  });

  app.get('/balance', (c) => {
    const rules = Number(c.req.query('rules') ?? VOD_RULES) || VOD_RULES;
    const vsQ = c.req.query('vs');
    const vs = vsQ === 'player' || vsQ === 'cpu' ? vsQ : 'all';
    const r = vodReport(db, rules, vs);
    const pct = (t: Tally) => { const w = winRate(t); return w === null ? '–' : `${Math.round(w * 100)}%`; };
    const table = (title: string, rows: Row[]) => `<h2>${title}</h2>${rows.length ? `<table><tr><th>Name</th><th class="n">Battles</th><th class="n">Win rate</th>${STAGES.map((s) => `<th class="n">${s.name}</th>`).join('')}</tr>
      ${rows.map((row) => `<tr class="${row.all.battles < FEW ? 'few' : ''}"><td>${esc(row.key)}</td><td class="n">${row.all.battles}</td><td class="n">${pct(row.all)}</td>
        ${row.stages.map((t) => `<td class="n">${pct(t)} <small>(${t.battles})</small></td>`).join('')}</tr>`).join('')}</table>` : '<p>No battles yet.</p>'}`;
    const link = (label: string, q: string) => `<a href="/api/admin/balance?rules=${rules}&vs=${q}">${q === vs ? `<b>${label}</b>` : label}</a>`;
    const body = `<p>Rules ${rules}${rules !== VOD_RULES ? ` (now ${VOD_RULES})` : ''}. ${link('All battles', 'all')} · ${link('Against players', 'player')} · ${link('Against CPU lines', 'cpu')}</p>
      <p>Runs: ${r.runs.started} by ${r.runs.players} players (${r.runs.won} won, ${r.runs.lost} lost, ${r.runs.going} going). Battles: ${r.battles.battles}
      (${r.battles.vsPlayer} against players, ${r.battles.vsCpu} against CPU lines; ${r.battles.wins} won, ${r.battles.losses} lost, ${r.battles.draws} drawn).</p>
      <p>Win rate of lines with it in, over won and lost battles (draws left out); each counted once per line. Pale rows: under ${FEW} battles. Against CPU lines, everything wins more often.</p>
      ${table('Emotes', r.emotes)}${table('Items', r.items)}${table('Classes (how many in the line)', r.classes)}`;
    return c.html(page('VOD balance', body));
  });

  /** Accounts seen from the same address in the last 30 days (server/ips.ts): maybe one person, maybe a household or a school. */
  app.get('/accounts', (c) => {
    const rows = sharedAddresses(db);
    const day = (t: number) => new Date(t).toISOString().slice(0, 10);
    const body = `<p>Accounts that signed in from the same address in the last 30 days. Only a hash of the address is kept. A shared address can also be a household, a school or a phone network.</p>
      ${rows.length ? `<table><tr><th>Address</th><th class="n">Accounts</th><th>Names</th><th>Last seen</th></tr>
      ${rows.map((r) => `<tr><td><code>${esc(r.ip_hash.slice(0, 8))}</code></td><td class="n">${r.n}</td><td>${esc(r.names)}</td><td>${day(r.last_seen)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}`;
    const tours = sharedInTournaments(db);
    const inTours = `<h2>In the same tournament</h2><p>Tournaments where two or more players were seen from one address. Nobody is turned away for it; this is to look into if it becomes a problem.</p>
      ${tours.length ? `<table><tr><th>Tournament</th><th>Started</th><th>State</th><th>Address</th><th>Names</th></tr>
      ${tours.map((r) => `<tr><td><code>${esc(r.id)}</code></td><td>${day(r.created_at)}</td><td>${esc(r.state)}</td><td><code>${esc(r.ip_hash.slice(0, 8))}</code></td><td>${esc(r.names)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}`;
    return c.html(page('Shared addresses', body + inTours));
  });

  return app;
}
