// VOD online. A signed-in player's run lives on the server: each End turn sends the
// shop actions of that turn, the server replays them with the shared rules
// (src/sim/vod.ts), so a line can't be made up, then picks an opponent: a saved line
// from another player in the same round, rules version and a similar record, or a CPU
// line when there's none. The battle is fought here and counted here; the browser
// replays the same battle from the same data to show it.
import { randomBytes, randomInt } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  cpuTeam, finishRound, newRun, opponentSeed, vodApply, TeamSchema, VodActionSchema, VodRunSchema, VOD_RULES,
  type Team, type VodProfile, type VodRun,
} from '../src/sim/vod';
import { SESSION_COOKIE, userForSession } from './auth';
import type { Db } from './db';
import { cachedDggProfile, DGG_NAME, profileUrl } from './dgg-profile';

const TurnSchema = z.object({ round: z.number().int().min(1).max(200), actions: z.array(VodActionSchema).max(300) });

type RunRow = { id: string; user_id: string; rules: number; run: string; faced: string; last_turn: string | null };

export function vodRoutes(db: Db) {
  const app = new Hono();

  const me = (c: Context) => userForSession(db, getCookie(c, SESSION_COOKIE));

  // A page left open from before a balance patch would play by the old rules: tell it to
  // update (it sends its rules number; pages from before that header are let through).
  app.use('*', async (c, next) => {
    const theirs = c.req.header('x-aoe-rules');
    if (theirs && Number(theirs) !== VOD_RULES) return c.json({ error: 'The game has been updated. Reload to keep playing.', update: true }, 426);
    return next();
  });

  /** The signed-in player's latest unfinished run on the current rules, or the one a patch ended. */
  app.get('/current', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const row = db.prepare(`SELECT id, rules, run FROM vod_runs WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1`)
      .get(user.id) as { id: string; rules: number; run: string } | undefined;
    const run = row ? (JSON.parse(row.run) as VodRun) : null;
    if (!row || !run || run.over) return c.json(null);
    // A balance patch ends runs on older rules: say how far it got, so the menu can tell.
    if (row.rules !== VOD_RULES) return c.json({ retired: { rules: row.rules, round: run.round, wins: run.wins, lives: run.lives } });
    return c.json({ id: row.id, run });
  });

  /** A new run. The server picks the seed, so shops can't be rerolled by starting over with a chosen one. */
  app.post('/runs', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    // Starting over and over would fill the table; a day's play is far below this.
    const recent = db.prepare(`SELECT COUNT(*) AS n FROM vod_runs WHERE user_id = ? AND created_at > ?`).get(user.id, Date.now() - 86_400_000) as { n: number };
    if (recent.n >= 60) return c.json({ error: 'That is a lot of runs today. Try again tomorrow.' }, 429);
    const id = randomBytes(12).toString('base64url');
    const run = newRun(randomInt(0, 2 ** 31));
    const now = Date.now();
    db.prepare(`INSERT INTO vod_runs (id, user_id, rules, run, faced, created_at, updated_at) VALUES (?, ?, ?, ?, '[]', ?, ?)`)
      .run(id, user.id, VOD_RULES, JSON.stringify(run), now, now);
    return c.json({ id, run });
  });

  /** One shop turn and its battle. */
  app.post('/runs/:id/turn', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const row = db.prepare(`SELECT id, user_id, rules, run, faced, last_turn FROM vod_runs WHERE id = ?`).get(c.req.param('id')) as RunRow | undefined;
    if (!row || row.user_id !== user.id) return c.json({ error: 'No such run.' }, 404);
    const body = TurnSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That turn makes no sense.' }, 400);
    const run = VodRunSchema.parse(JSON.parse(row.run));
    // The same turn sent again (its reply was lost on the way, or End turn was pressed
    // twice): the battle was already fought, so it gets the same reply.
    const last = row.last_turn ? (JSON.parse(row.last_turn) as { round: number; actions: string; reply: unknown }) : null;
    if (last && last.round === body.data.round && last.actions === JSON.stringify(body.data.actions)) return c.json(last.reply);
    const stale = (error: string) => c.json({ error, run }, 409);
    if (run.over) return stale('This run is over.');
    if (body.data.round !== run.round) return stale('That turn was already played.');
    for (const a of body.data.actions) {
      const refused = vodApply(run, a);
      if (refused) return stale(`The server refused a move: ${refused}`);
    }
    if (run.team.every((u) => !u)) return stale('Put at least one emote in your line first.');

    const record = { wins: run.wins, lives: run.lives, round: run.round };
    const faced = JSON.parse(row.faced) as string[];
    const foe = pickLine(db, user.id, record, faced);
    let them: Team;
    let profile: VodProfile;
    if (foe) {
      them = TeamSchema.parse(JSON.parse(foe.team));
      profile = await profileFor(foe.user_id, foe.name, foe.team_name);
      faced.push(foe.user_id);
    } else {
      const cpu = cpuTeam(opponentSeed(run), run.round);
      them = cpu.team;
      profile = cpu.profile;
    }
    const { result, battle } = finishRound(run, them, profile.name);
    // finishRound ran the end of the shop turn first: run.team is the line as it fought.
    const now = Date.now();
    const line = db.prepare(`INSERT INTO vod_lines (run_id, user_id, rules, round, wins, lives, team, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(row.id, user.id, row.rules, record.round, record.wins, record.lives, JSON.stringify(run.team), now);
    db.prepare(`INSERT INTO vod_battles (run_id, line_id, against_line, outcome, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(row.id, Number(line.lastInsertRowid), foe?.id ?? null, result.outcome, now);
    const reply = { run, them, profile, result, winner: battle.winner };
    const lastTurn = JSON.stringify({ round: body.data.round, actions: JSON.stringify(body.data.actions), reply });
    db.prepare(`UPDATE vod_runs SET run = ?, faced = ?, last_turn = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(run), JSON.stringify(faced), lastTurn, now, row.id);
    return c.json(reply);
  });

  return app;
}

type LineRow = { id: number; user_id: string; team: string; name: string; team_name: string | null };

/**
 * Someone else's line from the same round and rules, closest in record (wins count
 * double), newest first among equals, never a player already met this run. One of the
 * ten closest at random, so the same few lines don't meet everyone.
 */
function pickLine(db: Db, userId: string, rec: { wins: number; lives: number; round: number }, faced: string[]): LineRow | null {
  const rows = db.prepare(`
    SELECT l.id, l.user_id, l.team, u.name, u.team AS team_name FROM vod_lines l JOIN users u ON u.id = l.user_id
    WHERE l.rules = ? AND l.round = ? AND l.user_id != ?
    ORDER BY ABS(l.wins - ?) * 2 + ABS(l.lives - ?), l.created_at DESC
    LIMIT 40`).all(VOD_RULES, rec.round, userId, rec.wins, rec.lives) as LineRow[];
  const seen = new Set<string>();
  const fresh = rows.filter((r) => !faced.includes(r.user_id) && !seen.has(r.user_id) && seen.add(r.user_id));
  const pool = fresh.slice(0, 10);
  return pool.length ? pool[randomInt(0, pool.length)]! : null;
}

/** A player's card: their public destiny.gg profile when it can be read, else just the name. */
async function profileFor(userId: string, name: string, team: string | null): Promise<VodProfile> {
  const real = !userId.startsWith('dev:') && DGG_NAME.test(name);
  const fallback: VodProfile = {
    name, url: real ? profileUrl(name) : null, photo: team === 'yee' ? 'YEE' : team === 'pepe' ? 'PEPE' : 'Chatting',
    tier: null, team: team ? `Team ${team.toUpperCase()}` : null, since: null, bio: null, signature: null, cpu: false,
  };
  if (!real) return fallback;
  try {
    const p = await Promise.race([cachedDggProfile(name), new Promise<null>((r) => setTimeout(() => r(null), 2500))]);
    return p ?? fallback;
  } catch {
    return fallback;
  }
}
