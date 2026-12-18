// VOD online. A signed-in player's run lives on the server: each End turn sends the
// shop actions of that turn, the server replays them with the shared rules
// (src/sim/vod.ts), so a line can't be made up, then picks an opponent: a saved line
// from another player in the same round, rules version and a similar record, or a CPU
// line when there's none. The battle is fought here and counted here; the browser
// replays the same battle from the same data to show it.
//
// The daily challenge is a run of the same kind with the day's seed: one per player and day
// (from midnight US Eastern), always against the day's CPU line for that round, so everyone
// meets the same opponents. The ranked daily's seeds are secret (server/secret.ts), and each
// round's next shop, CPU line and battle seed are only dealt as the round is fought, so a
// day's shops and opponents can't be worked out and rehearsed beforehand. The signed-out
// daily in the browser plays from the public seed (src/sim/daily.ts): practice, not the same run. Its lines stay out of the pool other players meet:
// they all grow from one shared shop, so the pool would fill with near copies of one line.
import { randomBytes, randomInt } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  battleSeed, cpuProfile, cpuTeam, finishRound, newRun, opponentSeed, vodApply, TeamSchema, VodActionSchema, VodRunSchema, VOD_RULES,
  type Team, type VodProfile, type VodRun,
} from '../src/sim/vod';
import { dayBefore, dailyDay, nextDailyAt } from '../src/sim/daily';
import { secretInt } from './secret';
import { CardSchema, DEFAULT_CARD, looksOf, type Card } from '../src/sim/card';
import { nameText, seedName } from '../src/sim/run-names';
import { SESSION_COOKIE, userForSession } from './auth';
import { boardRoutes, boardsChanged, dailyPlace } from './boards';
import { NOT_SUSPENDED, suspendedText, suspensionOf } from './suspend';
import type { Db } from './db';
import { dropFor, progressFor } from './unlocks';
import { cardOwned, newlyOwned } from '../src/sim/cosmetics';
import { cachedDggProfile, DGG_NAME, profileUrl } from './dgg-profile';

const TurnSchema = z.object({ round: z.number().int().min(1).max(200), actions: z.array(VodActionSchema).max(300) });

type RunRow = { id: string; user_id: string; rules: number; run: string; faced: string; last_turn: string | null; daily: string | null; tournament: string | null };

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

  // A suspended account (server/suspend.ts) can look but not play: no new runs, turns,
  // daily or tournament seats (the tournament routes sit under this app's path). Its card,
  // replays and boards settings still work.
  const PLAYING = /\/(runs|runs\/[^/]+\/turn|daily|tournament\/join|tournament\/ready|tournament\/turn)$/;
  app.use('*', async (c, next) => {
    if (c.req.method !== 'POST' || !PLAYING.test(c.req.path)) return next();
    const user = me(c);
    const s = user && suspensionOf(db, user.id);
    if (s) return c.json({ error: suspendedText(s), suspended: true }, 403);
    return next();
  });

  /** The signed-in player's latest unfinished run on the current rules, or the one a patch ended. */
  app.get('/current', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const row = db.prepare(`SELECT id, rules, run FROM vod_runs WHERE user_id = ? AND daily IS NULL AND tournament IS NULL ORDER BY updated_at DESC LIMIT 1`)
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
    if (recent.n >= 60) return c.json({ error: 'That\u2019s a lot of runs for one day. Try again tomorrow.' }, 429);
    const id = randomBytes(12).toString('base64url');
    const run = newRun(randomInt(0, 2 ** 31));
    const now = Date.now();
    db.prepare(`INSERT INTO vod_runs (id, user_id, rules, run, faced, created_at, updated_at, wins, lives, rounds) VALUES (?, ?, ?, ?, '[]', ?, ?, 0, ?, 0)`)
      .run(id, user.id, VOD_RULES, JSON.stringify(run), now, now, run.lives);
    return c.json({ id, run });
  });

  type DailyRow = { id: string; rules: number; run: string; daily: string; finished_at: number | null };
  const dailyRow = (userId: string, day: string) => db.prepare(`SELECT id, rules, run, daily, finished_at FROM vod_runs WHERE user_id = ? AND daily = ?`)
    .get(userId, day) as DailyRow | undefined;
  const dailyView = (userId: string, r: DailyRow) => ({
    id: r.id, day: r.daily, run: JSON.parse(r.run) as VodRun, finished: r.finished_at !== null,
    place: r.finished_at !== null ? dailyPlace(db, r.daily, userId) : null,
  });

  /**
   * Today's daily for the menu: the day, and the player's attempt if they have one. An
   * attempt from yesterday that isn't finished can still be finished (`carry`): the day
   * turns over at midnight US Eastern, and nobody should lose a run they were playing then.
   * With the server's clock and when the next one opens, so the countdown doesn't trust the
   * browser's clock.
   */
  app.get('/daily', (c) => {
    const now = Date.now();
    const day = dailyDay(now);
    const clock = { now, next: nextDailyAt(now) };
    const user = me(c);
    if (!user) return c.json({ day, mine: null, carry: null, ...clock });
    const mine = dailyRow(user.id, day);
    const y = dailyRow(user.id, dayBefore(day));
    const carry = y && y.finished_at === null && y.rules === VOD_RULES ? dailyView(user.id, y) : null;
    // An attempt a balance patch interrupted is played again from the start (see POST).
    const live = mine && (mine.finished_at !== null || mine.rules === VOD_RULES) ? dailyView(user.id, mine) : null;
    return c.json({ day, mine: live, carry, ...clock });
  });

  /** Starts today's daily: one attempt a day. */
  app.post('/daily', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const day = dailyDay();
    const had = dailyRow(user.id, day);
    const run = newRun(secretInt(db, 'daily', day));
    const now = Date.now();
    if (had && (had.finished_at !== null || had.rules === VOD_RULES)) {
      // Already started: carry on with it. Finished: that was today's go.
      if (had.finished_at !== null) return c.json({ error: 'You\u2019ve played today\u2019s daily. A new one opens at midnight US Eastern time.', played: true }, 409);
      return c.json(dailyView(user.id, had));
    }
    if (had) {
      // A balance patch came out mid-attempt: the old rules' run can't go on, so it starts over on the new ones.
      db.prepare(`UPDATE vod_runs SET rules = ?, run = ?, faced = '[]', last_turn = NULL, wins = 0, lives = ?, rounds = 0, updated_at = ? WHERE id = ?`)
        .run(VOD_RULES, JSON.stringify(run), run.lives, now, had.id);
      return c.json(dailyView(user.id, dailyRow(user.id, day)!));
    }
    const id = randomBytes(12).toString('base64url');
    db.prepare(`INSERT INTO vod_runs (id, user_id, rules, run, faced, created_at, updated_at, daily, wins, lives, rounds) VALUES (?, ?, ?, ?, '[]', ?, ?, ?, 0, ?, 0)`)
      .run(id, user.id, VOD_RULES, JSON.stringify(run), now, now, day, run.lives);
    return c.json(dailyView(user.id, dailyRow(user.id, day)!));
  });

  app.route('/boards', boardRoutes(db));

  /** The signed-in player's card: their destiny.gg profile with what they picked on top. */
  app.get('/card', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const card = readCard(db, user.id);
    // The profile without the picks, so the editor can show the team emote again when the
    // picture is cleared; and what they've earned, for the collection.
    return c.json({ card, profile: await profileFor(user.id, user.name, user.team), progress: progressFor(db, user.id) });
  });

  app.put('/card', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const body = CardSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That card makes no sense.' }, 400);
    if (!cardOwned(body.data, progressFor(db, user.id))) return c.json({ error: 'You haven\u2019t earned that one yet.' }, 403);
    db.prepare('UPDATE users SET card = ? WHERE id = ?').run(JSON.stringify(body.data), user.id);
    return c.json({ card: body.data });
  });

  /**
   * A link to watch one of your battles: a token made the first time it's asked for.
   * Anyone with the link sees both lines and both cards (see /replays/:token).
   */
  app.post('/battles/:id/share', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const b = db.prepare(`SELECT b.id, b.share, r.user_id FROM vod_battles b JOIN vod_runs r ON r.id = b.run_id WHERE b.id = ?`)
      .get(Number(c.req.param('id'))) as { id: number; share: string | null; user_id: string } | undefined;
    if (!b || b.user_id !== user.id) return c.json({ error: 'No such battle.' }, 404);
    let token = b.share;
    if (!token) {
      token = randomBytes(9).toString('base64url');
      db.prepare('UPDATE vod_battles SET share = ? WHERE id = ?').run(token, b.id);
    }
    return c.json({ token });
  });

  /** A shared battle: both lines as they fought, the battle's seed and both cards. */
  /** The replay of a battle: both lines, the seed and both cards, as its player saw it. */
  const replayFrom = async (where: string, arg: string | number) => {
    const r = db.prepare(`
      SELECT b.id, b.outcome, b.seed, b.mirror, b.cpu, l.team AS a, l.round, l.rules, ru.run, ru.user_id, u.name, u.team AS user_team, u.card, u.hide_from_boards AS hidden,
        al.team AS b, al.user_id AS foe_id, fu.name AS foe_name, fu.team AS foe_team, fu.card AS foe_card, fu.hide_from_boards AS foe_hidden, fr.run AS foe_run
      FROM vod_battles b JOIN vod_lines l ON l.id = b.line_id JOIN vod_runs ru ON ru.id = b.run_id JOIN users u ON u.id = ru.user_id
      LEFT JOIN vod_lines al ON al.id = b.against_line LEFT JOIN users fu ON fu.id = al.user_id LEFT JOIN vod_runs fr ON fr.id = al.run_id
      WHERE ${where}`).get(arg) as ReplayRow | undefined;
    if (!r) return null;
    const run = JSON.parse(r.run) as VodRun;
    const seed = r.seed ?? battleSeed(run.seed, r.round);
    const left = await playerCard(r.user_id, r.name, r.user_team, r.card, r.hidden, run);
    let right: VodProfile;
    let b: Team;
    if (r.b && r.foe_id) {
      b = JSON.parse(r.b) as Team;
      right = await playerCard(r.foe_id, r.foe_name ?? '', r.foe_team, r.foe_card, r.foe_hidden ?? 0, r.foe_run ? (JSON.parse(r.foe_run) as VodRun) : null);
    } else {
      const cpu = cpuTeam(r.cpu ?? opponentSeed({ ...run, round: r.round }), r.round);
      b = cpu.team;
      right = cpu.profile;
    }
    return { reply: { rules: r.rules, round: r.round, seed, mirror: !!r.mirror, a: JSON.parse(r.a) as Team, b, left, right, outcome: r.outcome }, player: r.user_id, foe: r.foe_id };
  };

  app.get('/replays/:token', async (c) => {
    const got = await replayFrom('b.share = ?', c.req.param('token'));
    if (!got) return c.json({ error: 'There\u2019s no battle at this link.' }, 404);
    return c.json(got.reply);
  });

  /** A battle from your history: one you fought, or one fought against your line. */
  app.get('/battles/:id', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const got = await replayFrom('b.id = ?', Number(c.req.param('id')));
    if (!got || (got.player !== user.id && got.foe !== user.id)) return c.json({ error: 'No such battle.' }, 404);
    return c.json(got.reply);
  });

  /**
   * Who you've played: the battles you fought (players and CPUs), and the battles other
   * players fought against your lines while you were away. Newest first, 50 of each.
   * Players hidden from the boards are "A player" here too.
   */
  app.get('/history', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    type Row = { id: number; cpu: number | null; outcome: string; at: number; round: number; rules: number; daily: string | null; tournament: string | null; run: string; foe_id: string | null; foe_name: string | null; foe_hidden: number | null; foe_card: string | null; foe_run_name: string | null; foe_seed: number | null };
    const who = (id: string, name: string | null, hidden: number | null, card: string | null, runName: string | null, seed: number | null) => ({
      name: hidden ? 'A player' : name ?? '', url: hidden || !name || id.startsWith('dev:') || !DGG_NAME.test(name) ? null : profileUrl(name), cpu: false,
      photo: parseCard(card).photo ?? 'Chatting', runName: runName ? nameText(JSON.parse(runName) as [number, number]) : nameText(seedName(seed ?? 0)),
    });
    const mine = (db.prepare(`
      SELECT b.id, b.cpu, b.outcome, b.created_at AS at, l.round, l.rules, r.daily, r.tournament, r.run,
        al.user_id AS foe_id, fu.name AS foe_name, fu.hide_from_boards AS foe_hidden, fu.card AS foe_card,
        json_extract(fr.run, '$.name') AS foe_run_name, json_extract(fr.run, '$.seed') AS foe_seed
      FROM vod_battles b JOIN vod_lines l ON l.id = b.line_id JOIN vod_runs r ON r.id = b.run_id
      LEFT JOIN vod_lines al ON al.id = b.against_line LEFT JOIN users fu ON fu.id = al.user_id LEFT JOIN vod_runs fr ON fr.id = al.run_id
      WHERE r.user_id = ? ORDER BY b.id DESC LIMIT 50`).all(user.id) as Row[]).map((x) => {
      let vs;
      if (x.foe_id) vs = who(x.foe_id, x.foe_name, x.foe_hidden, x.foe_card, x.foe_run_name, x.foe_seed);
      else {
        const run = JSON.parse(x.run) as VodRun;
        const p = cpuProfile(x.cpu ?? opponentSeed({ ...run, round: x.round }));
        vs = { name: p.name, url: null, cpu: true, photo: p.photo, runName: p.runName };
      }
      return { battle: x.id, outcome: x.outcome, at: x.at, round: x.round, rules: x.rules, daily: !!x.daily, tournament: !!x.tournament, vs };
    });
    // Battles against your lines: the other player's outcome turned round to your line's.
    const flip: Record<string, string> = { win: 'loss', loss: 'win', draw: 'draw' };
    const theirs = (db.prepare(`
      SELECT b.id, b.cpu, b.outcome, b.created_at AS at, l.round, l.rules, NULL AS daily, r.tournament, r.run,
        r.user_id AS foe_id, u.name AS foe_name, u.hide_from_boards AS foe_hidden, u.card AS foe_card,
        json_extract(r.run, '$.name') AS foe_run_name, json_extract(r.run, '$.seed') AS foe_seed
      FROM vod_battles b JOIN vod_lines al ON al.id = b.against_line JOIN vod_lines l ON l.id = b.line_id
      JOIN vod_runs r ON r.id = b.run_id JOIN users u ON u.id = r.user_id
      WHERE al.user_id = ? AND r.user_id != ? ORDER BY b.id DESC LIMIT 50`).all(user.id, user.id) as Row[]).map((x) => ({
      battle: x.id, outcome: flip[x.outcome] ?? x.outcome, at: x.at, round: x.round, rules: x.rules, daily: false, tournament: !!x.tournament,
      vs: who(x.foe_id!, x.foe_name, x.foe_hidden, x.foe_card, x.foe_run_name, x.foe_seed),
    }));
    return c.json({ rules: VOD_RULES, mine, theirs });
  });

  /**
   * One shop turn and its battle. Nothing is awaited between reading the run and writing it
   * back: the request body is read first and the opponent's card fetched before the run is read
   * again, and the write only lands if the run is still on the round it was read at. So a turn
   * can't be fought twice, or a lost round replayed by a request held open.
   */
  app.post('/runs/:id/turn', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const body = TurnSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That turn makes no sense.' }, 400);
    const id = c.req.param('id');

    /** The run as stored, checked and with the moves applied, or the answer to give instead. */
    const load = () => {
      const row = db.prepare(`SELECT id, user_id, rules, run, faced, last_turn, daily, tournament FROM vod_runs WHERE id = ?`).get(id) as RunRow | undefined;
      if (!row || row.user_id !== user.id) return { res: c.json({ error: 'No such run.' }, 404) };
      if (row.tournament) return { res: c.json({ error: 'This run is in a tournament. Play its turns from the tournament.' }, 409) };
      const run = VodRunSchema.parse(JSON.parse(row.run));
      // The same turn sent again (its reply was lost on the way, or End turn was pressed
      // twice): the battle was already fought, so it gets the same reply.
      const last = row.last_turn ? (JSON.parse(row.last_turn) as { round: number; actions: string; reply: unknown }) : null;
      if (last && last.round === body.data.round && last.actions === JSON.stringify(body.data.actions)) return { res: c.json(last.reply) };
      const stale = (error: string) => ({ res: c.json({ error, run }, 409) });
      if (run.over) return stale('This run is over.');
      if (row.rules !== VOD_RULES) return stale(row.daily ? 'A balance patch came out during this daily. Start it again from the menu.' : 'A balance patch came out during this run. Start a new one from the menu.');
      // A daily can be finished the day after (GET /daily carries it over), not later.
      if (row.daily && row.daily < dayBefore(dailyDay())) return stale('That daily is over.');
      if (body.data.round !== run.round) return stale('That turn was already played.');
      for (const a of body.data.actions) {
        const refused = vodApply(run, a);
        if (refused) return stale(`The server refused a move. ${refused}`);
      }
      if (run.team.every((u) => !u)) return stale('Put at least one emote in your squad first.');
      return { row, run };
    };

    const first = load();
    if (first.res) return first.res;
    // A daily run always meets the day's CPU line for the round. A player's card may take a
    // moment to fetch, so it's fetched now, before the run is read for good.
    const record = { wins: first.run.wins, lives: first.run.lives, round: first.run.round };
    const foe = first.row.daily ? null : pickLine(db, user.id, record, JSON.parse(first.row.faced) as string[]);
    let foeProfile: VodProfile | null = null;
    if (foe) {
      foeProfile = await playerCard(foe.user_id, foe.name, foe.team_name, foe.card, foe.hidden, null);
      foeProfile.runName = foe.run_name ? nameText(JSON.parse(foe.run_name) as [number, number]) : nameText(seedName(foe.run_seed ?? 0));
    }

    // From here on, no awaits.
    const now_ = load();
    if (now_.res) return now_.res;
    const { row, run } = now_;
    const before = progressFor(db, user.id);
    const faced = JSON.parse(row.faced) as string[];
    // This round's secret numbers: a daily's are the day's, the same for every player.
    const deal = (what: string, round: number) => row.daily ? secretInt(db, `daily-${what}`, row.daily, round) : secretInt(db, what, row.id, round);
    let them: Team;
    let profile: VodProfile;
    let cpuSeed: number | null = null;
    if (foe && foeProfile) {
      them = TeamSchema.parse(JSON.parse(foe.team));
      profile = foeProfile;
      faced.push(foe.user_id);
    } else {
      cpuSeed = deal('cpu', run.round);
      const cpu = cpuTeam(cpuSeed, run.round);
      them = cpu.team;
      profile = cpu.profile;
    }
    const seed = deal('battle', run.round);
    const reseed = deal('shop', run.round + 1);
    const { result, battle } = finishRound(run, them, profile.name, false, { seed, reseed });
    // finishRound ran the end of the shop turn first: run.team is the line as it fought.
    const now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    let fought: number;
    try {
      const moved = db.prepare(`UPDATE vod_runs SET run = ?, faced = ?, updated_at = ?, wins = ?, lives = ?, rounds = ?, finished_at = ? WHERE id = ? AND rounds = ?`)
        .run(JSON.stringify(run), JSON.stringify(faced), now, run.wins, run.lives, run.history.length, run.over ? now : null, row.id, run.history.length - 1);
      if (Number(moved.changes) !== 1) { db.exec('ROLLBACK'); return c.json({ error: 'That turn was already played.' }, 409); }
      const line = db.prepare(`INSERT INTO vod_lines (run_id, user_id, rules, round, wins, lives, team, created_at, daily) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, user.id, row.rules, record.round, record.wins, record.lives, JSON.stringify(run.team), now, row.daily);
      fought = Number(db.prepare(`INSERT INTO vod_battles (run_id, line_id, against_line, outcome, created_at, seed, mirror, cpu) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`)
        .run(row.id, Number(line.lastInsertRowid), foe?.id ?? null, result.outcome, now, seed, cpuSeed).lastInsertRowid);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    // A finished daily says where it placed on the day's board (shown there at once).
    if (row.daily && run.over) boardsChanged(db);
    const daily = row.daily && run.over ? dailyPlace(db, row.daily, user.id) : null;
    // A finished run of 3+ wins may drop a piece for the card; then whatever this battle earned.
    if (run.over) dropFor(db, user.id, progressFor(db, user.id), run.wins);
    const unlocked = newlyOwned(before, progressFor(db, user.id));
    const reply = { run, them, profile, result, winner: battle.winner, battle: fought, unlocked, seed, reseed, ...(row.daily ? { daily } : {}) };
    const lastTurn = JSON.stringify({ round: body.data.round, actions: JSON.stringify(body.data.actions), reply });
    db.prepare(`UPDATE vod_runs SET last_turn = ? WHERE id = ?`).run(lastTurn, row.id);
    return c.json(reply);
  });

  return app;
}

type ReplayRow = {
  outcome: string; seed: number | null; mirror: number | null; cpu: number | null; a: string; round: number; rules: number; run: string; user_id: string; name: string; user_team: string | null; card: string | null; hidden: number;
  b: string | null; foe_id: string | null; foe_name: string | null; foe_team: string | null; foe_card: string | null; foe_hidden: number | null; foe_run: string | null;
};

/**
 * A player's card on a shared battle: their profile, card picks and team name. Someone
 * who hides from the boards is "A player" there too, with only their picks showing.
 */
export async function playerCard(id: string, name: string, team: string | null, card: string | null, hidden: number, run: VodRun | null): Promise<VodProfile> {
  const picks = parseCard(card);
  const runName = run ? nameText(run.name ?? seedName(run.seed)) : undefined;
  if (hidden) {
    return { name: 'A player', url: null, photo: picks.photo ?? 'Chatting', tier: null, since: null, bio: null, team: null, signature: null, cpu: false, bg: picks.bg, looks: looksOf(picks), runName };
  }
  return { ...withCard(await profileFor(id, name, team), picks), runName };
}

type LineRow = { id: number; user_id: string; team: string; name: string; team_name: string | null; card: string | null; hidden: number; run_name: string | null; run_seed: number | null };

/** A stored card, or the plain one when there's none (or it no longer parses). */
export function parseCard(json: string | null): Card {
  const p = json ? CardSchema.safeParse(JSON.parse(json)) : null;
  return p?.success ? p.data : DEFAULT_CARD;
}
const readCard = (db: Db, userId: string) => parseCard((db.prepare('SELECT card FROM users WHERE id = ?').get(userId) as { card: string | null } | undefined)?.card ?? null);

/** The profile with the player's picks: their picture emote and background. */
function withCard(p: VodProfile, card: Card): VodProfile {
  return { ...p, photo: card.photo ?? p.photo, bg: card.bg, looks: looksOf(card) };
}

/**
 * Someone else's line from the same round and rules: each player's closest line in record
 * (wins count double) among the newest 500, so one player with many runs counts once. Then the
 * ten closest players, newest first among equals, never one already met this run, one at random,
 * so the same few lines don't meet everyone.
 */
function pickLine(db: Db, userId: string, rec: { wins: number; lives: number; round: number }, faced: string[]): LineRow | null {
  const rows = db.prepare(`
    WITH recent AS (
      SELECT id, user_id, team, run_id, created_at, ABS(wins - ?) * 2 + ABS(lives - ?) AS dist FROM vod_lines
      WHERE rules = ? AND round = ? AND user_id != ? AND daily IS NULL AND tournament IS NULL
      ORDER BY created_at DESC LIMIT 500),
    best AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY dist, created_at DESC) AS k FROM recent)
    SELECT l.id, l.user_id, l.team, u.name, u.team AS team_name, u.card, u.hide_from_boards AS hidden,
      json_extract(r.run, '$.name') AS run_name, json_extract(r.run, '$.seed') AS run_seed
    FROM best l JOIN users u ON u.id = l.user_id LEFT JOIN vod_runs r ON r.id = l.run_id
    WHERE l.k = 1 AND ${NOT_SUSPENDED}
    ORDER BY l.dist, l.created_at DESC
    LIMIT 40`).all(rec.wins, rec.lives, VOD_RULES, rec.round, userId, Date.now()) as LineRow[];
  const pool = rows.filter((r) => !faced.includes(r.user_id)).slice(0, 10);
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
