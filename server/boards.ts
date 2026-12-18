// The boards: today's daily challenge and this season's online runs, with names shown
// unless a player has asked to be left off (users.hide_from_boards). A hidden player is
// left out for everyone else; they still see their own place, counted as if they were on it.
// What's published is on strawwaffle.dev/privacy/.
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { DAY_RE, dailyDay } from '../src/sim/daily';
import { VOD_RULES, VOD_WINS } from '../src/sim/vod';
import { SESSION_COOKIE, userForSession } from './auth';
import { NOT_SUSPENDED } from './suspend';
import type { Db } from './db';

/** How many places a board shows; your own is added below when it's lower. */
export const BOARD_TOP = 50;

type Entry = { user_id: string; name: string; team: string | null; hidden: number; wins: number; lives: number; rounds: number; t: number };

export type BoardRow = {
  rank: number; name: string; team: 'yee' | 'pepe' | null; wins: number; lives: number; rounds: number; you?: true;
};
export type Board = { total: number; top: BoardRow[]; mine: BoardRow | null };

/**
 * The boards' entries, kept for a short while: every board view (signed out too) would
 * otherwise rank all of a season's runs again. Dropped when a daily finishes or someone
 * hides, so those show at once; the season board's runs in progress may lag by CACHE_MS.
 */
const CACHE_MS = 20_000;
const caches = new WeakMap<Db, Map<string, { at: number; value: unknown }>>();
function cached<T>(db: Db, key: string, make: () => T): T {
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
  const value = make();
  cache.set(key, { at: Date.now(), value });
  return value;
}
/** Something the boards show changed now (a daily finished, someone hid). */
export function boardsChanged(db: Db) {
  caches.get(db)?.clear();
}

/** Entries in board order -> the places the viewer sees. */
function place(entries: Entry[], viewer: string | null): Board {
  const shown = entries.filter((e) => !e.hidden || e.user_id === viewer);
  const rows = shown.map((e, i): BoardRow => ({
    rank: i + 1, name: e.name, team: e.team === 'yee' || e.team === 'pepe' ? e.team : null,
    wins: e.wins, lives: e.lives, rounds: e.rounds, ...(e.user_id === viewer ? { you: true as const } : {}),
  }));
  const mine = rows.find((r) => r.you) ?? null;
  return { total: rows.length, top: rows.slice(0, BOARD_TOP), mine };
}

/**
 * A day's daily board: finished runs only, by wins, then lives left, then fewer rounds
 * played, then who finished first.
 */
export function dailyBoard(db: Db, day: string, viewer: string | null): Board & { day: string } {
  const entries = cached(db, `daily:${day}`, () => db.prepare(`
    SELECT r.user_id, u.name, u.team, u.hide_from_boards AS hidden, r.wins, r.lives, r.rounds, r.finished_at AS t
    FROM vod_runs r JOIN users u ON u.id = r.user_id
    WHERE r.daily = ? AND r.finished_at IS NOT NULL AND ${NOT_SUSPENDED}
    ORDER BY r.wins DESC, r.lives DESC, r.rounds ASC, r.finished_at ASC`).all(day, Date.now()) as Entry[]);
  return { day, ...place(entries, viewer) };
}

/**
 * The season (one rules version) board: each player's best online run, daily runs not
 * counted. Runs with 10 wins first, fewest losses then earliest; then everyone else's best
 * record, most wins then fewest losses then earliest. An unfinished run counts with its
 * record so far.
 */
export function seasonBoard(db: Db, rules: number, viewer: string | null): Board & { rules: number; war: { yee: number; pepe: number } } {
  const entries = cached(db, `season:${rules}`, () => db.prepare(`
    SELECT b.user_id, u.name, u.team, u.hide_from_boards AS hidden, b.wins, b.lives, b.rounds, b.t FROM (
      SELECT user_id, wins, lives, rounds, updated_at AS t,
        ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY wins DESC, lives DESC, updated_at ASC) AS k
      FROM vod_runs WHERE rules = ? AND daily IS NULL AND tournament IS NULL AND rounds > 0
    ) b JOIN users u ON u.id = b.user_id
    WHERE b.k = 1 AND ${NOT_SUSPENDED}
    ORDER BY b.wins DESC, b.lives DESC, b.t ASC`).all(rules, Date.now()) as Entry[]);
  return { rules, ...place(entries, viewer), war: cached(db, `war:${rules}`, () => seasonWar(db, rules)) };
}

/** Rounds won this season by each team's players, online and daily runs (no names: hidden players count too). */
export function seasonWar(db: Db, rules: number) {
  const rows = db.prepare(`
    SELECT u.team AS team, COUNT(*) AS n FROM vod_battles b
    JOIN vod_runs r ON r.id = b.run_id JOIN users u ON u.id = r.user_id
    WHERE r.rules = ? AND b.outcome = 'win' AND u.team IN ('yee', 'pepe')
    GROUP BY u.team`).all(rules) as { team: string; n: number }[];
  const n = (t: string) => rows.find((r) => r.team === t)?.n ?? 0;
  return { yee: n('yee'), pepe: n('pepe') };
}

/** Where a finished daily run stands on its day's board, for the result screen. */
export function dailyPlace(db: Db, day: string, userId: string) {
  const b = dailyBoard(db, day, userId);
  return b.mine ? { day, rank: b.mine.rank, of: b.total } : null;
}

const HideSchema = z.object({ hide: z.boolean() });

export function boardRoutes(db: Db) {
  const app = new Hono();
  const me = (c: Context) => userForSession(db, getCookie(c, SESSION_COOKIE));
  const hiddenFor = (id: string) => (db.prepare('SELECT hide_from_boards AS h FROM users WHERE id = ?').get(id) as { h: number } | undefined)?.h === 1;

  /** Today's daily board (or a given day's), readable signed out. */
  app.get('/daily', (c) => {
    const day = c.req.query('day') ?? dailyDay();
    if (!DAY_RE.test(day)) return c.json({ error: 'No such day.' }, 400);
    const user = me(c);
    return c.json({ ...dailyBoard(db, day, user?.id ?? null), hidden: user ? hiddenFor(user.id) : null });
  });

  /** This season's board and the YEE vs PEPE tally. */
  app.get('/season', (c) => {
    const user = me(c);
    return c.json({ ...seasonBoard(db, VOD_RULES, user?.id ?? null), wins: VOD_WINS, hidden: user ? hiddenFor(user.id) : null });
  });

  /** Hide me from the boards, or show me again. */
  app.post('/hide', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const body = HideSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Say hide: true or false.' }, 400);
    db.prepare('UPDATE users SET hide_from_boards = ? WHERE id = ?').run(body.data.hide ? 1 : 0, user.id);
    boardsChanged(db);
    return c.json({ hidden: body.data.hide });
  });

  return app;
}
