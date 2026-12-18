// The daily challenge and the boards, against a throwaway database.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';
import { dailySeed, dailyDay } from '../src/sim/daily';
import { newRun, VOD_RULES, type VodAction, type VodRun } from '../src/sim/vod';
import { createSession, SESSION_COOKIE } from './auth';
import { boardsChanged, dailyBoard, seasonBoard } from './boards';
import { openDb, type Db } from './db';
import { vodRoutes } from './vod';

vi.mock('./dgg-profile', async (orig) => ({ ...(await orig<typeof import('./dgg-profile')>()), cachedDggProfile: async () => null }));

function setup() {
  const db = openDb(mkdtempSync(join(tmpdir(), 'aoe-daily-')));
  const app = new Hono().route('/api/vod', vodRoutes(db));
  const as = (id: string, name: string) => {
    const cookie = `${SESSION_COOKIE}=${createSession(db, id, name)}`;
    return (path: string, body?: unknown) => app.request(`/api/vod${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  const anon = (path: string) => app.request(`/api/vod${path}`);
  return { db, as, anon };
}

function shopActions(run: VodRun): VodAction[] {
  const n = Math.min(3, Math.floor(run.gold / 3), run.shop.length);
  return Array.from({ length: n }, (_, slot) => ({ t: 'buy', offer: 0, slot }) as VodAction);
}

type Daily = { id: string; day: string; run: VodRun; finished: boolean; place: { rank: number; of: number } | null };
type Reply = { run: VodRun; them: unknown; profile: { name: string; cpu: boolean }; result: { outcome: string }; daily?: { rank: number; of: number } | null };

/** Plays a run to the end with the plain shop turn; returns every reply. */
async function playOut(call: ReturnType<ReturnType<typeof setup>['as']>, id: string, start: VodRun) {
  const replies: Reply[] = [];
  let run = start;
  for (let i = 0; i < 80 && !run.over; i++) {
    const r = await call(`/runs/${id}/turn`, { round: run.round, actions: run.team.some(Boolean) ? [] : shopActions(run) });
    expect(r.status).toBe(200);
    const body = (await r.json()) as Reply;
    replies.push(body);
    run = body.run;
  }
  expect(run.over).not.toBeNull();
  return replies;
}

let n = 0;
/** A user and a run with a set record, straight into the database. */
function addRun(db: Db, o: { user: string; team?: 'yee' | 'pepe'; daily?: string; rules?: number; wins: number; lives: number; rounds?: number; at: number; done?: boolean }) {
  db.prepare(`INSERT INTO users (id, name, created_at, last_seen_at, team) VALUES (?, ?, 0, 0, ?) ON CONFLICT(id) DO NOTHING`).run(`dev:${o.user}`, o.user, o.team ?? null);
  const id = `r${++n}`;
  const run = { ...newRun(1), wins: o.wins, lives: o.lives, over: o.done ? (o.wins >= 10 ? 'won' : 'lost') : null };
  db.prepare(`INSERT INTO vod_runs (id, user_id, rules, run, faced, created_at, updated_at, daily, wins, lives, rounds, finished_at)
    VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, `dev:${o.user}`, o.rules ?? VOD_RULES, JSON.stringify(run), o.at, o.at, o.daily ?? null, o.wins, o.lives, o.rounds ?? o.wins + 5 - o.lives, o.done ? o.at : null);
  return id;
}

describe('daily challenge', () => {
  test('everyone gets the same shop and the same CPU opponents, and the lines stay out of matchmaking', async () => {
    const { as } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const da = (await (await a('/daily', {})).json()) as Daily;
    const db_ = (await (await b('/daily', {})).json()) as Daily;
    expect(da.day).toBe(dailyDay());
    // The ranked daily's seed is the server's secret: not the public one the signed-out daily practises on.
    expect(da.run).not.toEqual(newRun(dailySeed(da.day)));
    expect(db_.run).toEqual(da.run);
    expect(da.id).not.toBe(db_.id);
    // The same moves meet the same opponent with the same result, round after round.
    let ra = da.run;
    let rb = db_.run;
    for (let round = 1; round <= 3 && !ra.over; round++) {
      const x = (await (await a(`/runs/${da.id}/turn`, { round, actions: round === 1 ? shopActions(ra) : [] })).json()) as Reply;
      const y = (await (await b(`/runs/${db_.id}/turn`, { round, actions: round === 1 ? shopActions(rb) : [] })).json()) as Reply;
      expect(x.profile.cpu).toBe(true);
      expect(y.them).toEqual(x.them);
      expect(y.profile).toEqual(x.profile);
      expect(y.run).toEqual(x.run);
      ra = x.run;
      rb = y.run;
    }
    // Neither daily line is in the pool: a normal run of round 1 still meets a CPU.
    const c = as('dev:carol', 'carol');
    const rc = (await (await c('/runs', {})).json()) as { id: string; run: VodRun };
    const met = (await (await c(`/runs/${rc.id}/turn`, { round: 1, actions: shopActions(rc.run) })).json()) as Reply;
    expect(met.profile.cpu).toBe(true);
    // And the daily isn't the run the menu offers to continue.
    expect(await (await a('/current')).json()).toBeNull();
  });

  test('one attempt a day: starting again carries on, a finished one is refused; the result says where it placed', async () => {
    const { as, anon } = setup();
    const a = as('dev:alice', 'alice');
    const first = (await (await a('/daily', {})).json()) as Daily;
    const again = (await (await a('/daily', {})).json()) as Daily;
    expect(again.id).toBe(first.id);
    const replies = await playOut(a, first.id, first.run);
    // Only the last reply carries the place; the board has one finished run.
    expect(replies.slice(0, -1).every((r) => r.daily === null)).toBe(true);
    expect(replies.at(-1)!.daily).toMatchObject({ rank: 1, of: 1 });
    const refused = await a('/daily', {});
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ played: true });
    const status = (await (await a('/daily')).json()) as { mine: Daily };
    expect(status.mine).toMatchObject({ id: first.id, finished: true, place: { rank: 1, of: 1 } });
    // Signed out, the board is readable and the day is today's.
    expect((await anon('/boards/daily')).status).toBe(200);
    expect(await (await anon('/daily')).json()).toMatchObject({ day: dailyDay(), mine: null });
  });

  test('the daily board ranks by wins, then lives left, then fewer rounds, then who finished first', () => {
    const { db } = setup();
    const day = '2026-12-17';
    addRun(db, { user: 'late', daily: day, wins: 10, lives: 3, rounds: 12, at: 500, done: true });
    addRun(db, { user: 'early', daily: day, wins: 10, lives: 3, rounds: 12, at: 400, done: true });
    addRun(db, { user: 'quick', daily: day, wins: 10, lives: 3, rounds: 11, at: 900, done: true });
    addRun(db, { user: 'clean', daily: day, wins: 10, lives: 5, rounds: 14, at: 950, done: true });
    addRun(db, { user: 'lost', daily: day, wins: 6, lives: 0, at: 100, done: true });
    addRun(db, { user: 'playing', daily: day, wins: 9, lives: 5, at: 100 });
    addRun(db, { user: 'yesterday', daily: '2026-12-16', wins: 10, lives: 5, at: 100, done: true });
    addRun(db, { user: 'normal', wins: 10, lives: 5, at: 100, done: true });
    const b = dailyBoard(db, day, null);
    expect(b.top.map((r) => r.name)).toEqual(['clean', 'quick', 'early', 'late', 'lost']);
    expect(b.top.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(b.total).toBe(5);
  });
});

describe('season board', () => {
  test("each player's best online run: 10-win runs by fewest losses then earliest, then the rest by record; daily and old rules left out", () => {
    const { db } = setup();
    addRun(db, { user: 'ann', wins: 10, lives: 2, at: 100, done: true });
    addRun(db, { user: 'ann', wins: 4, lives: 0, at: 50, done: true });
    addRun(db, { user: 'ben', wins: 10, lives: 4, at: 300, done: true });
    addRun(db, { user: 'cid', wins: 10, lives: 4, at: 200, done: true });
    addRun(db, { user: 'dee', wins: 8, lives: 1, at: 100 });
    addRun(db, { user: 'eve', wins: 8, lives: 3, at: 400, done: false });
    addRun(db, { user: 'fay', wins: 9, lives: 0, at: 50, done: true });
    addRun(db, { user: 'gus', wins: 10, lives: 5, at: 1, daily: '2026-12-17', done: true });
    addRun(db, { user: 'hal', wins: 10, lives: 5, at: 1, rules: VOD_RULES - 1, done: true });
    addRun(db, { user: 'ivy', wins: 0, lives: 5, rounds: 0, at: 1 });
    const b = seasonBoard(db, VOD_RULES, null);
    expect(b.top.map((r) => `${r.name} ${r.wins}/${r.lives}`)).toEqual(['cid 10/4', 'ben 10/4', 'ann 10/2', 'fay 9/0', 'eve 8/3', 'dee 8/1']);
  });

  test('hidden players are left off for everyone else but see their own place; the team tally counts wins', async () => {
    const { db, as, anon } = setup();
    addRun(db, { user: 'ann', team: 'yee', wins: 10, lives: 5, at: 1, done: true });
    addRun(db, { user: 'ben', team: 'pepe', wins: 7, lives: 2, at: 1 });
    addRun(db, { user: 'cid', wins: 3, lives: 4, at: 1 });
    const a = as('dev:ann', 'ann');
    expect(await (await a('/boards/hide', { hide: true })).json()).toEqual({ hidden: true });
    const others = (await (await anon('/boards/season')).json()) as { top: { name: string; rank: number }[]; mine: null; hidden: null };
    expect(others.top.map((r) => [r.name, r.rank])).toEqual([['ben', 1], ['cid', 2]]);
    expect(others).toMatchObject({ mine: null, hidden: null });
    const own = (await (await a('/boards/season')).json()) as { top: { name: string; you?: true }[]; mine: { rank: number }; hidden: boolean };
    expect(own.mine.rank).toBe(1);
    expect(own.hidden).toBe(true);
    expect(own.top[0]).toMatchObject({ name: 'ann', you: true });
    const ben = (await (await as('dev:ben', 'ben')('/boards/season')).json()) as { top: { name: string }[]; mine: { rank: number } };
    expect(ben.top.map((r) => r.name)).toEqual(['ben', 'cid']);
    expect(ben.mine.rank).toBe(1);
    await a('/boards/hide', { hide: false });
    expect(((await (await anon('/boards/season')).json()) as { top: unknown[] }).top).toHaveLength(3);
    expect((await anon('/boards/hide')).status).toBe(404);

    // The tally: battles won this season by each team's players.
    const { id, run } = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    await playOut(a, id, run);
    const wins = (db.prepare(`SELECT COUNT(*) AS n FROM vod_battles WHERE run_id = ? AND outcome = 'win'`).get(id) as { n: number }).n;
    db.prepare(`UPDATE users SET team = 'yee' WHERE id = 'dev:ann'`).run();
    boardsChanged(db);
    expect(((await (await anon('/boards/season')).json()) as { war: { yee: number; pepe: number } }).war).toEqual({ yee: wins, pepe: 0 });
  });

  test('the top is cut at 50 and your own place is still given when lower', () => {
    const { db } = setup();
    for (let i = 0; i < 60; i++) addRun(db, { user: `p${i}`, wins: 9, lives: 5, at: i });
    const b = seasonBoard(db, VOD_RULES, 'dev:p55');
    expect(b.top).toHaveLength(50);
    expect(b.total).toBe(60);
    expect(b.mine).toMatchObject({ rank: 56, name: 'p55', you: true });
  });
});
