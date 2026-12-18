// The owner's pages: feedback sent from the game and the VOD balance numbers. Behind a
// key: only its SHA-256 is here (ADMIN_KEY_SHA256 in the environment overrides it). The
// key itself is kept outside the repo (32 random characters, so the hash can't be guessed back).
// Signing in sets a cookie for these pages only, holding a random session token, not the key.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { VOD_RULES } from '../src/sim/vod';
import { boardsChanged } from './boards';
import type { Db } from './db';
import { sharedAddresses, sharedInTournaments } from './ips';
import { FOREVER, suspensionOf } from './suspend';
import { removeEntry } from './tournament';
import { FEW, STAGES, vodReport, winRate, type Row, type Tally } from './vod-report';

const KEY_HASH = process.env.ADMIN_KEY_SHA256 || 'f349b1b0077af8fb81c138b36ef6ee0ed55d21eab762635c8c57b85b131d513a';
const COOKIE = 'aoe_admin';

const day = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : '');
const minute = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') : '');
/** A link to a player's admin page. */
const who = (id: string, name: string) => `<a href="/api/admin/players/${encodeURIComponent(id)}">${esc(name)}</a>`;
/** "id\tname" lines from GROUP_CONCAT, as links. */
const people = (s: string) => s.split('\n').map((l) => { const [id, ...n] = l.split('\t'); return who(id!, n.join('\t')); }).join(', ');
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
  button, input, select { font: inherit; }
  form.inline { display: inline; }
  .small { font-size: 13px; opacity: .8; max-width: 70ch; }
  .warn { color: #b3261e; }
  @media (prefers-color-scheme: dark) { .warn { color: #ff8a80; } }
</style>
<nav><a href="/api/admin">Feedback</a><a href="/api/admin/players">Players</a><a href="/api/admin/tournaments">Tournaments</a><a href="/api/admin/balance">Balance</a><a href="/api/admin/accounts">Shared addresses</a><a href="/api/admin/logout">Sign out</a></nav>
<h1>${esc(title)}</h1>${body}`;

const SESSION_MS = 30 * 86400_000;

/** Whether a POST comes from these pages themselves (not a form or script on another page). */
function sameOrigin(c: Context) {
  const site = c.req.header('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = c.req.header('origin');
  try { return !!origin && new URL(origin).host === c.req.header('host'); } catch { return false; }
}

export function adminRoutes(db: Db) {
  const app = new Hono();
  const tries = new Map<string, number[]>();
  db.exec(`CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`);
  const isAdmin = (c: Context) => {
    const t = getCookie(c, COOKIE);
    return !!t && !!db.prepare('SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?').get(sha(t).toString('hex'), Date.now());
  };

  // Never in a frame, no scripts, forms only to here; and every POST from these pages only.
  app.use('*', async (c, next) => {
    if (c.req.method === 'POST' && !sameOrigin(c)) return c.text('Forbidden.', 403);
    await next();
    c.header('X-Frame-Options', 'DENY');
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Cache-Control', 'no-store');
  });

  app.post('/login', async (c) => {
    const ip = c.req.header('cf-connecting-ip') ?? 'local';
    const now = Date.now();
    const t = (tries.get(ip) ?? []).filter((x) => now - x < 3_600_000);
    if (t.length >= 10) return c.text('Too many tries. Wait an hour.', 429);
    t.push(now);
    tries.set(ip, t);
    const key = String((await c.req.parseBody()).key ?? '');
    if (!keyOk(key)) return c.html(page('Admin', '<p>Wrong key.</p><p><a href="/api/admin">Try again</a></p>'), 401);
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(now);
    db.prepare('INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)').run(sha(token).toString('hex'), now + SESSION_MS);
    // Behind the tunnel the request looks like http; the API is only served over https.
    const secure = process.env.NODE_ENV === 'production' || c.req.url.startsWith('https:');
    setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: 'Strict', path: '/api/admin', maxAge: SESSION_MS / 1000 });
    return c.redirect('/api/admin');
  });

  app.get('/logout', (c) => {
    const t = getCookie(c, COOKIE);
    if (t) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha(t).toString('hex'));
    deleteCookie(c, COOKIE, { path: '/api/admin' });
    return c.redirect('/api/admin');
  });

  app.use('*', async (c, next) => {
    if (isAdmin(c)) return next();
    return c.html(page('Admin', `<form method="post" action="/api/admin/login"><label>Key <input name="key" type="password" autocomplete="current-password" autofocus></label> <button>Open</button></form>`), 401);
  });

  /** Feedback, newest first. Done ones can be deleted. */
  app.get('/', (c) => {
    const rows = db.prepare(`SELECT f.id, f.kind, f.text, f.context, f.created_at, f.user_id, u.name FROM feedback f
      LEFT JOIN users u ON u.id = f.user_id ORDER BY f.created_at DESC LIMIT 500`).all() as
      { id: number; kind: string; text: string; context: string; created_at: number; user_id: string | null; name: string | null }[];
    const kinds = { bug: 'Bug', emote: 'Emote idea', other: 'Other' } as Record<string, string>;
    const body = rows.length ? `<table><tr><th>When</th><th>Kind</th><th>From</th><th>Text</th><th>Context</th><th></th></tr>${rows.map((r) => {
      const ctx = JSON.parse(r.context) as Record<string, unknown>;
      const where = [ctx.screen === 'vod' ? `VOD${ctx.round ? ` round ${ctx.round}` : ''}${ctx.online ? ' online' : ''}` : 'menu', ctx.phone ? 'phone' : 'desktop', `rules ${ctx.rules}`, String(ctx.release).slice(0, 12)].join(', ');
      return `<tr><td>${new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ')}</td><td>${esc(kinds[r.kind] ?? r.kind)}</td>
        <td>${r.name && r.user_id ? who(r.user_id, r.name) : '<i>signed out</i>'}</td><td class="text">${esc(r.text)}</td><td>${esc(where)}</td>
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
    const body = `<p>Accounts that signed in from the same address in the last 30 days. Only a hash of the address is kept. A shared address can also be a household, a school or a phone network.</p>
      ${rows.length ? `<table><tr><th>Address</th><th class="n">Accounts</th><th>Names</th><th>Last seen</th></tr>
      ${rows.map((r) => `<tr><td><code>${esc(r.ip_hash.slice(0, 8))}</code></td><td class="n">${r.n}</td><td>${people(r.people)}</td><td>${day(r.last_seen)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}`;
    const tours = sharedInTournaments(db);
    const inTours = `<h2>In the same tournament</h2><p>Tournaments where two or more players were seen from one address. Nobody is turned away for it; this is to look into if it becomes a problem.</p>
      ${tours.length ? `<table><tr><th>Tournament</th><th>Started</th><th>State</th><th>Address</th><th>Names</th></tr>
      ${tours.map((r) => `<tr><td><a href="/api/admin/tournaments/${esc(r.id)}"><code>${esc(r.id)}</code></a></td><td>${day(r.created_at)}</td><td>${esc(r.state)}</td><td><code>${esc(r.ip_hash.slice(0, 8))}</code></td><td>${people(r.people)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}`;
    return c.html(page('Shared addresses', body + inTours));
  });

  /* ------------------------------------------------------------ players */

  type UserRow = { id: string; name: string; team: string | null; created_at: number; last_seen_at: number; hide_from_boards: number; suspended_until: number | null; suspended_reason: string | null };
  const status = (u: UserRow) => {
    const s = suspensionOf(db, u.id);
    return s ? `<span class="warn">${s.until >= FOREVER ? 'Banned' : `Suspended until ${day(s.until)}`}</span>` : '';
  };

  /** Players by name, or the ones seen last. */
  app.get('/players', (c) => {
    const q = (c.req.query('q') ?? '').trim();
    const rows = (q
      ? db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM vod_runs r WHERE r.user_id = u.id) AS runs FROM users u WHERE u.name LIKE ? ESCAPE '\\' ORDER BY u.last_seen_at DESC LIMIT 100`).all(`%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`)
      : db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM vod_runs r WHERE r.user_id = u.id) AS runs FROM users u ORDER BY u.last_seen_at DESC LIMIT 100`).all()) as (UserRow & { runs: number })[];
    const suspended = db.prepare(`SELECT * FROM users WHERE suspended_until > ? ORDER BY suspended_until`).all(Date.now()) as UserRow[];
    const body = `<form><input name="q" value="${esc(q)}" placeholder="Name" autofocus> <button>Find</button></form>
      <p>${q ? `Names with “${esc(q)}”` : 'Seen last'}:</p>
      ${rows.length ? `<table><tr><th>Name</th><th>Team</th><th>Joined</th><th>Last seen</th><th class="n">Runs</th><th></th></tr>
      ${rows.map((u) => `<tr><td>${who(u.id, u.name)}</td><td>${esc(u.team ?? '')}</td><td>${day(u.created_at)}</td><td>${minute(u.last_seen_at)}</td><td class="n">${u.runs}</td><td>${status(u)}</td></tr>`).join('')}</table>` : '<p>Nobody.</p>'}
      <h2>Suspended now</h2>
      ${suspended.length ? `<table><tr><th>Name</th><th>Until</th><th>Reason</th></tr>
      ${suspended.map((u) => `<tr><td>${who(u.id, u.name)}</td><td>${u.suspended_until! >= FOREVER ? 'No end' : day(u.suspended_until)}</td><td>${esc(u.suspended_reason ?? '')}</td></tr>`).join('')}</table>` : '<p>Nobody.</p>'}`;
    return c.html(page('Players', body));
  });

  /** One player: suspend or lift, their runs, tournaments, unlocks, addresses and feedback. */
  app.get('/players/:id', (c) => {
    const id = c.req.param('id');
    const u = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as UserRow | undefined;
    if (!u) return c.html(page('Players', '<p>No such player.</p>'), 404);
    const s = suspensionOf(db, id);
    const said = c.req.query('done');
    const runs = db.prepare(`SELECT id, rules, daily, tournament, wins, lives, rounds, created_at, finished_at FROM vod_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`).all(id) as
      { id: string; rules: number; daily: string | null; tournament: string | null; wins: number | null; lives: number | null; rounds: number | null; created_at: number; finished_at: number | null }[];
    const counts = db.prepare(`SELECT COUNT(*) AS runs, COALESCE(SUM(wins >= 10), 0) AS won FROM vod_runs WHERE user_id = ?`).get(id) as { runs: number; won: number };
    const tours = db.prepare(`SELECT t.id, t.state, t.created_at, t.round, e.place, e.out_round FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.user_id = ? ORDER BY t.created_at DESC LIMIT 20`).all(id) as
      { id: string; state: string; created_at: number; round: number; place: number | null; out_round: number | null }[];
    const unlocks = db.prepare(`SELECT item, reason, created_at FROM user_unlocks WHERE user_id = ? ORDER BY created_at DESC`).all(id) as { item: string; reason: string; created_at: number }[];
    const ips = db.prepare(`SELECT i.ip_hash, i.first_seen, i.last_seen,
        (SELECT GROUP_CONCAT(o.user_id || char(9) || ou.name, char(10)) FROM user_ips o JOIN users ou ON ou.id = o.user_id WHERE o.ip_hash = i.ip_hash AND o.user_id != i.user_id) AS others
      FROM user_ips i WHERE i.user_id = ? ORDER BY i.last_seen DESC`).all(id) as { ip_hash: string; first_seen: number; last_seen: number; others: string | null }[];
    const notes = db.prepare(`SELECT kind, text, created_at FROM feedback WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`).all(id) as { kind: string; text: string; created_at: number }[];
    const base = `/api/admin/players/${encodeURIComponent(id)}`;
    const kind = (r: (typeof runs)[number]) => r.tournament ? `<a href="/api/admin/tournaments/${esc(r.tournament)}">tournament</a>` : r.daily ? `daily ${esc(r.daily)}` : 'online';
    const body = `${said ? `<p><b>${esc(said)}</b></p>` : ''}
      <p>${esc(u.id)} · team ${esc(u.team ?? 'none')} · joined ${day(u.created_at)} · last seen ${minute(u.last_seen_at)}${u.hide_from_boards ? ' · hidden from the boards' : ''}</p>
      <h2>Suspension</h2>
      ${s ? `<p class="warn">${s.until >= FOREVER ? 'Banned' : `Suspended until ${minute(s.until)} UTC`}${s.reason ? `: ${esc(s.reason)}` : ''}</p>
        <form method="post" action="${base}/lift"><button>Lift it</button></form>` : '<p>Not suspended.</p>'}
      <form method="post" action="${base}/suspend">
        <select name="days"><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option><option value="0">No end (ban)</option></select>
        <input name="reason" placeholder="Reason (the player sees it)" size="40" maxlength="200">
        <button>${s ? 'Change' : 'Suspend'}</button>
      </form>
      <p class="small">Suspended, the account can't start runs, play the daily or a tournament (it's taken out of any it's in), and its lines and records stay away from other players. It can still sign in, see its card and history, and send feedback.</p>
      <h2>Runs (${counts.runs}, ${counts.won} won)</h2>
      ${runs.length ? `<table><tr><th>Started</th><th>Kind</th><th class="n">Rules</th><th class="n">Wins</th><th class="n">Lives</th><th class="n">Battles</th><th>Finished</th></tr>
      ${runs.map((r) => `<tr><td>${minute(r.created_at)}</td><td>${kind(r)}</td><td class="n">${r.rules}</td><td class="n">${r.wins ?? ''}</td><td class="n">${r.lives ?? ''}</td><td class="n">${r.rounds ?? ''}</td><td>${minute(r.finished_at)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}
      <h2>Tournaments</h2>
      ${tours.length ? `<table><tr><th>Tournament</th><th>Started</th><th>State</th><th class="n">Place</th><th class="n">Out in round</th></tr>
      ${tours.map((t) => `<tr><td><a href="/api/admin/tournaments/${esc(t.id)}"><code>${esc(t.id)}</code></a></td><td>${minute(t.created_at)}</td><td>${esc(t.state)}</td><td class="n">${t.place ?? ''}</td><td class="n">${t.out_round ?? ''}</td></tr>`).join('')}</table>` : '<p>None.</p>'}
      <h2>Unlocks given (drops, dailies, tournaments)</h2>
      ${unlocks.length ? `<table><tr><th>Piece</th><th>Why</th><th>When</th></tr>${unlocks.map((x) => `<tr><td>${esc(x.item)}</td><td>${esc(x.reason)}</td><td>${minute(x.created_at)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}
      <h2>Addresses (last 30 days)</h2>
      ${ips.length ? `<table><tr><th>Address</th><th>First seen</th><th>Last seen</th><th>Other accounts on it</th></tr>
      ${ips.map((i) => `<tr><td><code>${esc(i.ip_hash.slice(0, 8))}</code></td><td>${day(i.first_seen)}</td><td>${day(i.last_seen)}</td><td>${i.others ? people(i.others) : ''}</td></tr>`).join('')}</table>` : '<p>None kept.</p>'}
      <h2>Feedback</h2>
      ${notes.length ? `<table>${notes.map((n) => `<tr><td>${minute(n.created_at)}</td><td>${esc(n.kind)}</td><td class="text">${esc(n.text)}</td></tr>`).join('')}</table>` : '<p>None.</p>'}`;
    return c.html(page(u.name, body));
  });

  const SuspendForm = z.object({ days: z.coerce.number().int().min(0).max(3650), reason: z.string().max(200).default('') });
  app.post('/players/:id/suspend', async (c) => {
    const id = c.req.param('id');
    const f = SuspendForm.safeParse(await c.req.parseBody());
    if (!f.success || !db.prepare(`SELECT 1 FROM users WHERE id = ?`).get(id)) return c.text('No.', 400);
    const now = Date.now();
    const until = f.data.days === 0 ? FOREVER : now + f.data.days * 86_400_000;
    db.prepare(`UPDATE users SET suspended_until = ?, suspended_reason = ? WHERE id = ?`).run(until, f.data.reason.trim() || null, id);
    boardsChanged(db);
    // Out of any lobby or tournament they're in.
    const ins = db.prepare(`SELECT e.tournament_id FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.user_id = ? AND t.state != 'done'`).all(id) as { tournament_id: string }[];
    const did = ins.map((e) => removeEntry(db, e.tournament_id, id, now));
    return c.redirect(`/api/admin/players/${encodeURIComponent(id)}?done=${encodeURIComponent(['Suspended.', ...did].join(' '))}`);
  });

  app.post('/players/:id/lift', (c) => {
    const id = c.req.param('id');
    db.prepare(`UPDATE users SET suspended_until = NULL, suspended_reason = NULL WHERE id = ?`).run(id);
    boardsChanged(db);
    return c.redirect(`/api/admin/players/${encodeURIComponent(id)}?done=Lifted.`);
  });

  /* ------------------------------------------------------------ tournaments */

  app.get('/tournaments', (c) => {
    const rows = db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM tournament_entries e WHERE e.tournament_id = t.id) AS n,
        (SELECT u.id || char(9) || u.name FROM tournament_entries e JOIN users u ON u.id = e.user_id WHERE e.tournament_id = t.id AND e.place = 1) AS winner
      FROM tournaments t ORDER BY t.created_at DESC LIMIT 50`).all() as
      { id: string; state: string; size: number; created_at: number; started_at: number | null; finished_at: number | null; round: number; n: number; winner: string | null }[];
    const body = rows.length ? `<table><tr><th>Tournament</th><th>State</th><th class="n">Players</th><th>Opened</th><th>Started</th><th>Finished</th><th class="n">Round</th><th>Winner</th></tr>
      ${rows.map((t) => `<tr><td><a href="/api/admin/tournaments/${esc(t.id)}"><code>${esc(t.id)}</code></a></td><td>${esc(t.state)}</td><td class="n">${t.n} of ${t.size}</td>
        <td>${minute(t.created_at)}</td><td>${minute(t.started_at)}</td><td>${minute(t.finished_at)}</td><td class="n">${t.round || ''}</td><td>${t.winner ? people(t.winner) : ''}</td></tr>`).join('')}</table>` : '<p>None yet.</p>';
    return c.html(page('Tournaments', body));
  });

  app.get('/tournaments/:id', (c) => {
    const id = c.req.param('id');
    const t = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(id) as { id: string; state: string; size: number; round: number; created_at: number; started_at: number | null; finished_at: number | null; deadline: number | null } | undefined;
    if (!t) return c.html(page('Tournaments', '<p>No such tournament.</p>'), 404);
    const rows = db.prepare(`SELECT e.user_id, u.name, e.joined_at, e.seen_at, e.place, e.out_round, e.turn_round, r.wins, r.lives
      FROM tournament_entries e JOIN users u ON u.id = e.user_id LEFT JOIN vod_runs r ON r.id = e.run_id
      WHERE e.tournament_id = ? ORDER BY e.place IS NULL DESC, r.lives DESC, e.place, e.joined_at`).all(id) as
      { user_id: string; name: string; joined_at: number; seen_at: number; place: number | null; out_round: number | null; turn_round: number | null; wins: number | null; lives: number | null }[];
    const said = c.req.query('done');
    const shared = sharedInTournaments(db).filter((s) => s.id === id);
    const canRemove = (r: (typeof rows)[number]) => t.state === 'open' || (t.state === 'running' && r.out_round === null && r.place === null);
    const body = `${said ? `<p><b>${esc(said)}</b></p>` : ''}
      <p>${esc(t.state)} · ${rows.length} of ${t.size} · opened ${minute(t.created_at)}${t.started_at ? ` · started ${minute(t.started_at)}` : ''}${t.state === 'running' ? ` · round ${t.round}` : ''}${t.finished_at ? ` · finished ${minute(t.finished_at)}` : ''}</p>
      ${shared.length ? `<p class="warn">Seen from one address: ${shared.map((s) => people(s.people)).join('; ')}</p>` : ''}
      <table><tr><th class="n">Place</th><th>Player</th><th class="n">Lives</th><th class="n">Wins</th><th class="n">Out in round</th><th>${t.state === 'open' ? 'Page last asked' : 'Sent this round'}</th><th></th></tr>
      ${rows.map((r) => `<tr><td class="n">${r.place ?? ''}</td><td>${who(r.user_id, r.name)}</td><td class="n">${r.lives ?? ''}</td><td class="n">${r.wins ?? ''}</td><td class="n">${r.out_round ?? ''}</td>
        <td>${t.state === 'open' ? minute(r.seen_at) : t.state === 'running' && r.out_round === null ? (r.turn_round === t.round ? 'yes' : '') : ''}</td>
        <td>${canRemove(r) ? `<form class="inline" method="post" action="/api/admin/tournaments/${esc(id)}/remove/${encodeURIComponent(r.user_id)}"><button>Take out</button></form>` : ''}</td></tr>`).join('')}</table>
      <p class="small">Taking a player out of a running tournament places them below everyone still in, with no reward. It doesn't suspend them.</p>`;
    return c.html(page(`Tournament ${t.id}`, body));
  });

  app.post('/tournaments/:id/remove/:user', (c) => {
    const id = c.req.param('id');
    const did = removeEntry(db, id, c.req.param('user'));
    return c.redirect(`/api/admin/tournaments/${encodeURIComponent(id)}?done=${encodeURIComponent(did)}`);
  });

  return app;
}
