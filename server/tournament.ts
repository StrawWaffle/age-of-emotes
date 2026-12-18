// Tournaments (src/sim/tournament.ts has the numbers). One lobby is open at a time; it
// fills to TOURNAMENT_SIZE players with the page open, then checks they're still there:
// everyone has READY_MS to press Ready (joining in the last READY_KEEP_MS counts), and
// whoever doesn't loses their seat while the rest keep theirs. Then every round:
// everyone left shops against the clock and sends their moves; when all have, or the time
// is up, the server plays the moves, pairs the players at random and fights each pair
// once (on one seed, the second player from the other side), and the losers lose a life.
// Out of lives is out; the last one left wins. A player whose page has gone quiet isn't
// waited for, and one who sends nothing MISSES_OUT rounds running is out, placed last. Pages ask GET /tournament every few
// seconds, which also moves things on; a timer here does it when nobody is asking. A page
// waiting in the lobby sends back the `sig` it last got (?wait=), and the answer is held
// until something changes or 25 s pass: a hidden tab's timers can be slowed to once a
// minute, but an answer arriving isn't, so the start isn't missed by much.
//
// The runs, lines and battles are ordinary vod_ rows marked with the tournament, so the
// battle history and replays work for them; they're kept out of the online pool and the
// season board. Accounts entering from one address aren't turned away, only listed on the
// admin page (server/ips.ts), to look into if it turns into a problem.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { newlyOwned } from '../src/sim/cosmetics';
import {
  FIRST_SHOP_MS, GONE_MS, GRACE_MS, LOBBY_SEEN_MS, MAX_ROUNDS, MISSES_OUT, pairUp, placeLast, placeOut, READY_KEEP_MS, READY_MS, SHOP_MS, TOURNAMENT_SIZE, WATCH_MS, type Standing,
} from '../src/sim/tournament';
import {
  cpuTeam, endTurn, newRun, runBattle, scoreRound, TeamSchema, VodActionSchema, VodRunSchema, vodApply, VOD_RULES,
  type RoundResult, type Team, type VodProfile, type VodRun,
} from '../src/sim/vod';
import { SESSION_COOKIE, userForSession } from './auth';
import type { Db } from './db';
import { dropFor, progressFor } from './unlocks';
import { secretInt } from './secret';
import { parseCard, playerCard } from './vod';

/** How long a lobby page's ?wait= request is held at most (Cloudflare gives up at 100 s). */
const WAIT_MS = 25_000;

const TurnSchema = z.object({ round: z.number().int().min(1).max(200), actions: z.array(VodActionSchema).max(300) });

type TRow = { id: string; rules: number; size: number; state: 'open' | 'running' | 'done'; created_at: number; started_at: number | null; round: number; deadline: number | null; finished_at: number | null; check_at: number | null };
type ERow = { tournament_id: string; user_id: string; joined_at: number; seen_at: number; run_id: string | null; turn: string | null; turn_round: number | null; last_foe: string | null; out_round: number | null; place: number | null; ready_at: number | null; misses: number };

/** What a page gets back for a tournament round: like an online turn's reply, plus the seed and side of the shared battle. */
export type TournamentReply = {
  run: VodRun; them: Team; profile: VodProfile; result: RoundResult; battle: number; seed: number; mirror: boolean; reseed: number;
  unlocked: string[]; place: number | null; done: boolean;
};

export type TournamentOpts = {
  /** Players needed to start (tests use fewer). */
  size?: number;
  now?: () => number;
};

export function tournaments(db: Db, opts: TournamentOpts = {}) {
  const size = opts.size ?? TOURNAMENT_SIZE;
  const now = opts.now ?? Date.now;
  const me = (c: Context) => userForSession(db, getCookie(c, SESSION_COOKIE));

  const openOne = () => db.prepare(`SELECT * FROM tournaments WHERE state = 'open' ORDER BY created_at LIMIT 1`).get() as TRow | undefined;
  const entries = (id: string) => db.prepare(`SELECT * FROM tournament_entries WHERE tournament_id = ? ORDER BY joined_at`).all(id) as ERow[];
  /** The tournament a player is in that isn't over, else the last one they finished (for its result). */
  const mineOf = (userId: string) => db.prepare(`
    SELECT t.* FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
    WHERE e.user_id = ? AND t.state != 'open' ORDER BY t.started_at DESC LIMIT 1`).get(userId) as TRow | undefined;
  const entryOf = (id: string, userId: string) => db.prepare(`SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?`).get(id, userId) as ERow | undefined;

  /* ---------------------------------------------------------------- after a restart */

  {
    const t = now();
    // A tournament on rules that changed in the meantime can't go on: its lines no longer meet.
    for (const r of db.prepare(`SELECT id FROM tournaments WHERE state = 'running' AND rules != ?`).all(VOD_RULES) as { id: string }[]) closeBroken(r.id, t);
    // The server was away, not the players: nobody is taken for gone, and the shop clock gets its time back.
    db.prepare(`UPDATE tournament_entries SET seen_at = ? WHERE tournament_id IN (SELECT id FROM tournaments WHERE state = 'running')`).run(t);
    db.prepare(`UPDATE tournaments SET deadline = MAX(COALESCE(deadline, 0), ?) WHERE state = 'running'`).run(t + SHOP_MS);
  }

  /** Ends a tournament that can't be played on, with no places (and no rewards). */
  function closeBroken(id: string, at: number) {
    db.prepare(`UPDATE tournaments SET state = 'done', finished_at = ?, deadline = NULL WHERE id = ?`).run(at, id);
    db.prepare(`UPDATE vod_runs SET finished_at = COALESCE(finished_at, ?) WHERE tournament = ?`).run(at, id);
  }
  /** Rounds that threw, per tournament: after a few in a row it's closed, so its players aren't stuck in it. */
  const failures = new Map<string, number>();

  /* ---------------------------------------------------------------- moving on */

  let busy = false;
  /** Starts a full lobby, and plays a round whose turns are all in or whose time is up. */
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const t = now();
      const open = openOne();
      if (open) {
        // Lobby places lapse when the page stops asking.
        db.prepare(`DELETE FROM tournament_entries WHERE tournament_id = ? AND seen_at < ?`).run(open.id, t - LOBBY_SEEN_MS);
        // Suspended accounts (server/suspend.ts) lose their seat.
        db.prepare(`DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id IN (SELECT id FROM users WHERE suspended_until > ?)`).run(open.id, t);
        const seated = entries(open.id);
        if (seated.length >= open.size) {
          // Full: the ready check. A Ready (or a join) from the last couple of minutes counts.
          if (open.check_at === null) {
            db.prepare(`UPDATE tournaments SET check_at = ? WHERE id = ?`).run(t, open.id);
            db.prepare(`UPDATE tournament_entries SET ready_at = NULL WHERE tournament_id = ? AND ready_at < ?`).run(open.id, t - READY_KEEP_MS);
          }
          if (entries(open.id).every((e) => e.ready_at !== null)) start(open, t);
          else if (t >= (open.check_at ?? t) + READY_MS) {
            // Whoever didn't answer loses the seat; the lobby fills again.
            db.prepare(`DELETE FROM tournament_entries WHERE tournament_id = ? AND ready_at IS NULL`).run(open.id);
            db.prepare(`UPDATE tournaments SET check_at = NULL WHERE id = ?`).run(open.id);
          }
        } else if (open.check_at !== null) {
          // Someone left during the check: back to filling.
          db.prepare(`UPDATE tournaments SET check_at = NULL WHERE id = ?`).run(open.id);
        }
      }
      for (const r of db.prepare(`SELECT * FROM tournaments WHERE state = 'running'`).all() as TRow[]) {
        const left = entries(r.id).filter((e) => e.out_round === null);
        // A player whose page has gone quiet isn't waited for.
        const allIn = left.every((e) => e.turn_round === r.round || t - e.seen_at > GONE_MS);
        if (!allIn && t < (r.deadline ?? 0) + GRACE_MS) continue;
        try {
          await playRound(r, t);
          failures.delete(r.id);
        } catch (err) {
          console.error('tournament round', r.id, err);
          const n = (failures.get(r.id) ?? 0) + 1;
          failures.set(r.id, n);
          if (n >= 3) { closeBroken(r.id, t); failures.delete(r.id); }
        }
      }
    } finally {
      busy = false;
    }
  }

  function start(t: TRow, at: number) {
    db.exec('BEGIN');
    try {
      for (const e of entries(t.id)) {
        const id = randomBytes(12).toString('base64url');
        const run = newRun(randomInt(0, 2 ** 31));
        db.prepare(`INSERT INTO vod_runs (id, user_id, rules, run, faced, created_at, updated_at, wins, lives, rounds, tournament) VALUES (?, ?, ?, ?, '[]', ?, ?, 0, ?, 0, ?)`)
          .run(id, e.user_id, VOD_RULES, JSON.stringify(run), at, at, run.lives, t.id);
        db.prepare(`UPDATE tournament_entries SET run_id = ? WHERE tournament_id = ? AND user_id = ?`).run(id, t.id, e.user_id);
      }
      db.prepare(`UPDATE tournaments SET state = 'running', rules = ?, started_at = ?, round = 1, deadline = ? WHERE id = ?`).run(VOD_RULES, at, at + FIRST_SHOP_MS, t.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  type User = { id: string; name: string; team: string | null; card: string | null; hidden: number };
  const userRow = (id: string) => db.prepare(`SELECT id, name, team, card, hide_from_boards AS hidden FROM users WHERE id = ?`).get(id) as User;
  const runOf = (runId: string) => VodRunSchema.parse(JSON.parse((db.prepare(`SELECT run FROM vod_runs WHERE id = ?`).get(runId) as { run: string }).run));

  async function playRound(t0: TRow, at: number) {
    // Every player's card first, which can take a moment (a destiny.gg profile); then the
    // tournament is read again as it is now and the round played without awaiting anything,
    // so a turn sent or a player taken out meanwhile isn't lost.
    const cards = new Map<string, VodProfile>();
    await Promise.all(entries(t0.id).filter((e) => e.run_id).map(async (e) => {
      const u = userRow(e.user_id);
      cards.set(e.user_id, await playerCard(u.id, u.name, u.team, u.card, u.hidden, runOf(e.run_id!)));
    }));
    const t = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(t0.id) as TRow;
    if (t.state !== 'running' || t.round !== t0.round) return;
    const left = entries(t.id).filter((e) => e.out_round === null);
    const round = t.round;
    // Each player's moves, then the end of their shop turn: the lines as they fight.
    type P = { e: ERow; run: VodRun; before: { wins: number; lives: number }; profile: VodProfile; progress: ReturnType<typeof progressFor>; line?: number };
    const ps: P[] = [];
    for (const e of left) {
      const run = runOf(e.run_id!);
      if (e.turn_round === round && e.turn) for (const a of JSON.parse(e.turn) as unknown[]) {
        const act = VodActionSchema.safeParse(a);
        if (!act.success || vodApply(run, act.data)) break;
      }
      const before = { wins: run.wins, lives: run.lives };
      endTurn(run);
      const profile = cards.get(e.user_id)!;
      ps.push({ e, run, before, profile, progress: progressFor(db, e.user_id) });
    }
    const by = new Map(ps.map((p) => [p.e.user_id, p]));
    const { pairs, odd } = pairUp(ps.map((p) => p.e.user_id), new Map(ps.map((p) => [p.e.user_id, p.e.last_foe ?? ''])), () => randomInt(0, 1_000_000) / 1_000_000);

    // The one left over meets the last line of whoever went out most recently, or a CPU line.
    const ghost = odd ? db.prepare(`
      SELECT l.id, l.team, l.user_id FROM tournament_entries e JOIN vod_lines l ON l.run_id = e.run_id
      WHERE e.tournament_id = ? AND e.out_round IS NOT NULL ORDER BY e.out_round DESC, l.round DESC, l.id DESC LIMIT 1`).get(t.id) as { id: number; team: string; user_id: string } | undefined : undefined;
    const ghostProfile = ghost ? cards.get(ghost.user_id) ?? null : null;

    const replies = new Map<string, Omit<TournamentReply, 'unlocked' | 'place' | 'done'>>();
    db.exec('BEGIN');
    try {
      const addLine = (p: P) => {
        const r = db.prepare(`INSERT INTO vod_lines (run_id, user_id, rules, round, wins, lives, team, created_at, tournament) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(p.e.run_id, p.e.user_id, t.rules, round, p.before.wins, p.before.lives, JSON.stringify(p.run.team), at, t.id);
        p.line = Number(r.lastInsertRowid);
      };
      ps.forEach(addLine);
      const fought = (p: P, against: number | null, outcome: RoundResult['outcome'], seed: number, mirror: boolean, cpu: number | null) => Number(db.prepare(`
        INSERT INTO vod_battles (run_id, line_id, against_line, outcome, created_at, seed, mirror, cpu) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(p.e.run_id, p.line!, against, outcome, at, seed, mirror ? 1 : 0, cpu).lastInsertRowid);
      // Each run's next shop is dealt from a secret (server/secret.ts), so it can't be worked out ahead.
      const settle = (p: P, them: Team, foe: VodProfile, against: number | null, outcome: RoundResult['outcome'], seed: number, mirror: boolean, cpu: number | null = null) => {
        const reseed = secretInt(db, 'shop', p.e.run_id!, round + 1);
        const result = scoreRound(p.run, outcome, foe.name, true, reseed);
        const battle = fought(p, against, outcome, seed, mirror, cpu);
        replies.set(p.e.user_id, { run: p.run, them, profile: foe, result, battle, seed, mirror, reseed });
      };
      for (const [x, y] of pairs) {
        const a = by.get(x)!;
        const b = by.get(y)!;
        const seed = secretInt(db, 'battle', a.e.run_id!, round);
        const them = { a: structuredClone(a.run.team), b: structuredClone(b.run.team) };
        const won = runBattle(them.a, them.b, seed, false).winner;
        settle(a, them.b, b.profile, b.line!, won === 0 ? 'win' : won === 1 ? 'loss' : 'draw', seed, false);
        settle(b, them.a, a.profile, a.line!, won === 1 ? 'win' : won === 0 ? 'loss' : 'draw', seed, true);
        db.prepare(`UPDATE tournament_entries SET last_foe = ? WHERE tournament_id = ? AND user_id = ?`).run(y, t.id, x);
        db.prepare(`UPDATE tournament_entries SET last_foe = ? WHERE tournament_id = ? AND user_id = ?`).run(x, t.id, y);
      }
      if (odd) {
        const p = by.get(odd)!;
        const seed = secretInt(db, 'battle', p.e.run_id!, round);
        let them: Team;
        let foe: VodProfile;
        let cpuSeed: number | null = null;
        if (ghost && ghostProfile) {
          them = TeamSchema.parse(JSON.parse(ghost.team));
          foe = ghostProfile;
        } else {
          // Stored with the battle, so a replay meets the same CPU line (server/vod.ts replayFrom).
          cpuSeed = secretInt(db, 'cpu', p.e.run_id!, round);
          const cpu = cpuTeam(cpuSeed, round);
          them = cpu.team;
          foe = cpu.profile;
        }
        const won = runBattle(p.run.team, them, seed, false).winner;
        settle(p, them, foe, ghost?.id ?? null, won === 0 ? 'win' : won === 1 ? 'loss' : 'draw', seed, false, cpuSeed);
        db.prepare(`UPDATE tournament_entries SET last_foe = NULL WHERE tournament_id = ? AND user_id = ?`).run(t.id, odd);
      }

      // Rounds in a row without moves: that many and the player is out, below this round's others.
      const misses = new Map(ps.map((p) => [p.e.user_id, p.e.turn_round === round && p.e.turn ? 0 : p.e.misses + 1]));
      for (const [id, n] of misses) db.prepare(`UPDATE tournament_entries SET misses = ? WHERE tournament_id = ? AND user_id = ?`).run(n, t.id, id);
      const gone = new Set(ps.filter((p) => p.run.lives > 0 && misses.get(p.e.user_id)! >= MISSES_OUT).map((p) => p.e.user_id));

      // Who's out, and the places.
      const st = (p: P): Standing => ({ id: p.e.user_id, lives: p.run.lives, wins: p.run.wins, joined: p.e.joined_at });
      const out = ps.filter((p) => p.run.lives <= 0);
      const still = ps.filter((p) => p.run.lives > 0 && !gone.has(p.e.user_id));
      const places = placeOut(out.map(st), still.length);
      [...gone].forEach((id, i) => places.set(id, still.length + out.length + 1 + i));
      const done = still.length <= 1 || round >= MAX_ROUNDS;
      if (done) for (const [id, place] of placeLast(still.map(st))) places.set(id, place);
      for (const [id, place] of places) {
        db.prepare(`UPDATE tournament_entries SET place = ?, out_round = CASE WHEN ? THEN ? ELSE out_round END WHERE tournament_id = ? AND user_id = ?`)
          .run(place, by.get(id)!.run.lives <= 0 || gone.has(id) ? 1 : 0, round, t.id, id);
        // The top three earn the tournament's card pieces (not by leaving early).
        const give = gone.has(id) ? [] : place === 1 ? ['win:trophy', 'bg:podium'] : place <= 3 ? ['bg:podium'] : [];
        for (const item of give) db.prepare(`INSERT OR IGNORE INTO user_unlocks (user_id, item, reason, created_at) VALUES (?, ?, 'tournament', ?)`).run(id, item, at);
      }

      for (const p of ps) {
        const reply = replies.get(p.e.user_id)!;
        const finished = places.has(p.e.user_id);
        db.prepare(`UPDATE vod_runs SET run = ?, updated_at = ?, wins = ?, lives = ?, rounds = ?, finished_at = ? WHERE id = ?`)
          .run(JSON.stringify(p.run), at, p.run.wins, p.run.lives, p.run.history.length, finished ? at : null, p.e.run_id);
        if (finished) dropFor(db, p.e.user_id, progressFor(db, p.e.user_id), p.run.wins);
        const full: TournamentReply = { ...reply, unlocked: newlyOwned(p.progress, progressFor(db, p.e.user_id)), place: places.get(p.e.user_id) ?? null, done };
        db.prepare(`UPDATE vod_runs SET last_turn = ? WHERE id = ?`).run(JSON.stringify({ round, reply: full }), p.e.run_id);
      }
      db.prepare(`UPDATE tournament_entries SET turn = NULL, turn_round = NULL WHERE tournament_id = ?`).run(t.id);
      if (done) db.prepare(`UPDATE tournaments SET state = 'done', finished_at = ?, deadline = NULL WHERE id = ?`).run(at, t.id);
      else db.prepare(`UPDATE tournaments SET round = ?, deadline = ? WHERE id = ?`).run(round + 1, at + WATCH_MS + SHOP_MS, t.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  /* ---------------------------------------------------------------- what a page sees */

  function standings(t: TRow, userId: string | null) {
    const rows = db.prepare(`
      SELECT e.user_id, e.out_round, e.place, e.turn_round, e.seen_at, e.misses, u.name, u.team, u.card, u.hide_from_boards AS hidden, r.lives, r.wins
      FROM tournament_entries e JOIN users u ON u.id = e.user_id LEFT JOIN vod_runs r ON r.id = e.run_id
      WHERE e.tournament_id = ?`).all(t.id) as { user_id: string; out_round: number | null; place: number | null; turn_round: number | null; seen_at: number; misses: number; name: string; team: string | null; card: string | null; hidden: number; lives: number | null; wins: number | null }[];
    const list = rows.map((r) => ({
      name: r.hidden && r.user_id !== userId ? 'A player' : r.name,
      photo: parseCard(r.card).photo ?? (r.team === 'yee' ? 'YEE' : r.team === 'pepe' ? 'PEPE' : 'Chatting'),
      lives: r.lives ?? 0, wins: r.wins ?? 0, out: r.out_round, place: r.place, ready: r.turn_round === t.round, you: r.user_id === userId,
      away: t.state === 'running' && r.out_round === null && now() - r.seen_at > GONE_MS, left: r.out_round !== null && r.misses >= MISSES_OUT,
    }));
    return list.sort((a, b) => (a.place ?? 0) - (b.place ?? 0) || (a.out === null ? 0 : 1) - (b.out === null ? 0 : 1) || b.lives - a.lives || b.wins - a.wins);
  }

  function view(userId: string | null) {
    const t = now();
    const open = openOne();
    const joined = !!(open && userId && entryOf(open.id, userId));
    // Who's in is shown to the players in the lobby (hidden ones as "A player"); others see the count.
    const players = open && joined ? (db.prepare(`
      SELECT e.user_id, e.ready_at, u.name, u.team, u.card, u.hide_from_boards AS hidden FROM tournament_entries e JOIN users u ON u.id = e.user_id
      WHERE e.tournament_id = ? ORDER BY e.joined_at`).all(open.id) as { user_id: string; ready_at: number | null; name: string; team: string | null; card: string | null; hidden: number }[]).map((r) => ({
      name: r.hidden && r.user_id !== userId ? 'A player' : r.name,
      photo: parseCard(r.card).photo ?? (r.team === 'yee' ? 'YEE' : r.team === 'pepe' ? 'PEPE' : 'Chatting'),
      you: r.user_id === userId,
      ready: open.check_at !== null && r.ready_at !== null,
    })) : [];
    // The ready check, while it's on: until when, and who has answered.
    const seated = open ? entries(open.id) : [];
    const check = open && open.check_at !== null ? { until: open.check_at + READY_MS, ready: seated.filter((e) => e.ready_at !== null).length } : null;
    const ready = !!(check && userId && seated.find((e) => e.user_id === userId)?.ready_at);
    const lobby = open ? { id: open.id, size: open.size, count: seated.length, joined, players, check, ready } : { id: null, size, count: 0, joined: false, players, check: null, ready: false };
    let mine = null;
    const m = userId ? mineOf(userId) : undefined;
    // A finished tournament stays on show for an hour, for its result.
    if (m && (m.state === 'running' || (m.finished_at ?? 0) > t - 3_600_000)) {
      const e = entryOf(m.id, userId!)!;
      const row = db.prepare(`SELECT run, last_turn FROM vod_runs WHERE id = ?`).get(e.run_id) as { run: string; last_turn: string | null };
      const last = row.last_turn ? (JSON.parse(row.last_turn) as { round: number; reply: TournamentReply }) : null;
      mine = {
        id: m.id, state: m.state, round: m.round, deadline: m.deadline, runId: e.run_id, run: JSON.parse(row.run) as VodRun,
        sent: e.turn_round === m.round, out: e.out_round, place: e.place, last: last?.reply ?? null, standings: standings(m, userId),
      };
    }
    return { now: t, lobby, mine };
  }

  /* ---------------------------------------------------------------- routes */

  const app = new Hono();

  /** What a page has seen, to wait on: the lobby's seats and the player's tournament. */
  const sigOf = (v: ReturnType<typeof view>) => createHash('sha256').update(JSON.stringify([
    v.lobby.id, v.lobby.count, v.lobby.joined, v.lobby.players.map((p) => p.name), v.lobby.check, v.lobby.ready, v.mine?.id, v.mine?.state, v.mine?.round,
  ])).digest('base64url').slice(0, 16);
  const signed = (v: ReturnType<typeof view>) => ({ ...v, sig: sigOf(v) });
  /** Long polls held now, per player and in all. */
  const waiting = new Map<string, number>();
  let waitingAll = 0;

  app.get('/', async (c) => {
    const user = me(c);
    // Asking keeps a lobby seat, and in a tournament shows the player is still there
    // (noted before moving on, so a player just back isn't taken for gone).
    if (user) db.prepare(`UPDATE tournament_entries SET seen_at = ? WHERE user_id = ? AND tournament_id IN (SELECT id FROM tournaments WHERE state != 'done')`).run(now(), user.id);
    await tick();
    let v = view(user?.id ?? null);
    const wait = c.req.query('wait');
    // A page holds at most a couple of waits (a second tab), and the server a few thousand.
    if (wait && user && (waiting.get(user.id) ?? 0) < 2 && waitingAll < 2000) {
      waiting.set(user.id, (waiting.get(user.id) ?? 0) + 1);
      waitingAll++;
      try {
        const until = Date.now() + WAIT_MS;
        const signal = c.req.raw.signal;
        while (sigOf(v) === wait && Date.now() < until && !signal?.aborted) {
          await new Promise((res) => setTimeout(res, 1000));
          v = view(user.id);
        }
      } finally {
        const n = (waiting.get(user.id) ?? 1) - 1;
        if (n > 0) waiting.set(user.id, n); else waiting.delete(user.id);
        waitingAll--;
      }
    }
    return c.json(signed(v));
  });

  app.post('/join', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const m = mineOf(user.id);
    if (m?.state === 'running' && entryOf(m.id, user.id)!.out_round === null) return c.json({ error: 'You\u2019re still in a tournament.' }, 409);
    let open = openOne();
    if (!open) {
      const id = randomBytes(9).toString('base64url');
      db.prepare(`INSERT INTO tournaments (id, rules, size, state, created_at) VALUES (?, ?, ?, 'open', ?)`).run(id, VOD_RULES, size, now());
      open = openOne()!;
    }
    if (!entryOf(open.id, user.id)) {
      if (open.check_at !== null) return c.json({ error: 'The lobby is full and checking that everyone is still there. If someone misses the check, a seat opens in a few seconds.' }, 409);
      // Joining counts as Ready for the next couple of minutes.
      db.prepare(`INSERT INTO tournament_entries (tournament_id, user_id, joined_at, seen_at, ready_at) VALUES (?, ?, ?, ?, ?)`).run(open.id, user.id, now(), now(), now());
    }
    await tick();
    return c.json(signed(view(user.id)));
  });

  /** "I'm here", for the ready check. */
  app.post('/ready', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const open = openOne();
    if (!open || !entryOf(open.id, user.id)) return c.json({ error: 'You don\u2019t have a seat in the lobby. Join again.' }, 409);
    db.prepare(`UPDATE tournament_entries SET ready_at = ?, seen_at = ? WHERE tournament_id = ? AND user_id = ?`).run(now(), now(), open.id, user.id);
    await tick();
    return c.json(signed(view(user.id)));
  });

  app.post('/leave', (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const open = openOne();
    if (open) db.prepare(`DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id = ?`).run(open.id, user.id);
    return c.json(signed(view(user.id)));
  });

  /** This round's moves. They can be sent again (replacing the last) until the round is played. */
  app.post('/turn', async (c) => {
    const user = me(c);
    if (!user) return c.json({ error: 'Sign in first.' }, 401);
    const m = mineOf(user.id);
    const e = m && entryOf(m.id, user.id);
    if (!m || !e || m.state !== 'running' || e.out_round !== null) return c.json({ error: 'You\u2019re not playing in a tournament.' }, 409);
    const body = TurnSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That turn makes no sense.' }, 400);
    const run = runOf(e.run_id!);
    const stale = (error: string) => c.json({ error, run }, 409);
    if (body.data.round !== m.round) return stale('That round has been played.');
    const copy = structuredClone(run);
    for (const a of body.data.actions) {
      const refused = vodApply(copy, a);
      if (refused) return stale(`The server refused a move. ${refused}`);
    }
    db.prepare(`UPDATE tournament_entries SET turn = ?, turn_round = ?, seen_at = ? WHERE tournament_id = ? AND user_id = ?`)
      .run(JSON.stringify(body.data.actions), m.round, now(), m.id, user.id);
    await tick();
    return c.json(signed(view(user.id)));
  });

  return { app, tick, remove: (tournamentId: string, userId: string) => removeEntry(db, tournamentId, userId, now()) };
}

/**
 * Takes a player out (the admin page, or a suspension): from an open lobby their seat
 * goes; in a running tournament they're out this round, placed below everyone still in,
 * and if that leaves one player, that player has won. Says what it did.
 */
export function removeEntry(db: Db, tournamentId: string, userId: string, at = Date.now()): string {
  const t = db.prepare(`SELECT * FROM tournaments WHERE id = ?`).get(tournamentId) as TRow | undefined;
  const e = db.prepare(`SELECT * FROM tournament_entries WHERE tournament_id = ? AND user_id = ?`).get(tournamentId, userId) as ERow | undefined;
  if (!t || !e) return 'Not in that tournament.';
  if (t.state === 'open') {
    db.prepare(`DELETE FROM tournament_entries WHERE tournament_id = ? AND user_id = ?`).run(tournamentId, userId);
    return 'Taken out of the lobby.';
  }
  if (t.state !== 'running' || e.out_round !== null || e.place !== null) return 'Already out.';
  db.exec('BEGIN');
  try {
    const still = (db.prepare(`SELECT COUNT(*) AS n FROM tournament_entries WHERE tournament_id = ? AND out_round IS NULL AND place IS NULL`).get(tournamentId) as { n: number }).n;
    db.prepare(`UPDATE tournament_entries SET out_round = ?, place = ?, turn = NULL, turn_round = NULL WHERE tournament_id = ? AND user_id = ?`).run(t.round, still, tournamentId, userId);
    db.prepare(`UPDATE vod_runs SET lives = 0, finished_at = ? WHERE id = ?`).run(at, e.run_id);
    const left = db.prepare(`SELECT user_id, run_id FROM tournament_entries WHERE tournament_id = ? AND out_round IS NULL AND place IS NULL`).all(tournamentId) as { user_id: string; run_id: string }[];
    if (left.length <= 1) {
      for (const w of left) {
        db.prepare(`UPDATE tournament_entries SET place = 1 WHERE tournament_id = ? AND user_id = ?`).run(tournamentId, w.user_id);
        db.prepare(`UPDATE vod_runs SET finished_at = ? WHERE id = ?`).run(at, w.run_id);
        for (const item of ['win:trophy', 'bg:podium']) db.prepare(`INSERT OR IGNORE INTO user_unlocks (user_id, item, reason, created_at) VALUES (?, ?, 'tournament', ?)`).run(w.user_id, item, at);
      }
      db.prepare(`UPDATE tournaments SET state = 'done', finished_at = ?, deadline = NULL WHERE id = ?`).run(at, tournamentId);
    }
    db.exec('COMMIT');
    const nth = `${still}${still % 100 >= 11 && still % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][still % 10] ?? 'th'}`;
    return left.length <= 1 ? `Out in ${nth} place; that ended the tournament.` : `Out in ${nth} place.`;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
