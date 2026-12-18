// VOD online against a throwaway database: runs, replayed turns, lines meeting lines.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';
import { finishRound, runBattle, vodApply, type Team, type VodAction, type VodRun } from '../src/sim/vod';
import { createSession, SESSION_COOKIE } from './auth';
import { openDb } from './db';
import { vodRoutes } from './vod';

vi.mock('./dgg-profile', async (orig) => ({ ...(await orig<typeof import('./dgg-profile')>()), cachedDggProfile: async () => null }));

function setup() {
  const db = openDb(mkdtempSync(join(tmpdir(), 'aoe-vod-')));
  const app = new Hono().route('/api/vod', vodRoutes(db));
  const as = (id: string, name: string) => {
    const cookie = `${SESSION_COOKIE}=${createSession(db, id, name)}`;
    return (path: string, body?: unknown) => app.request(`/api/vod${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  return { db, as };
}

/** A plain shop turn: buy the first offer into the first three slots. */
function shopActions(run: VodRun): VodAction[] {
  const n = Math.min(3, Math.floor(run.gold / 3), run.shop.length);
  return Array.from({ length: n }, (_, slot) => ({ t: 'buy', offer: 0, slot }) as VodAction);
}

describe('VOD online', () => {
  test('a page on other rules is told to update; one without the header is let through', async () => {
    const { db } = setup();
    const { createSession: cs, SESSION_COOKIE: SC } = await import('./auth');
    const { VOD_RULES } = await import('../src/sim/vod');
    const app = new Hono().route('/api/vod', vodRoutes(db));
    const cookie = `${SC}=${cs(db, 'dev:carol', 'carol')}`;
    const old = await app.request('/api/vod/current', { headers: { cookie, 'x-aoe-rules': String(VOD_RULES - 1) } });
    expect(old.status).toBe(426);
    expect(await old.json()).toMatchObject({ update: true });
    expect((await app.request('/api/vod/current', { headers: { cookie, 'x-aoe-rules': String(VOD_RULES) } })).status).toBe(200);
    expect((await app.request('/api/vod/current', { headers: { cookie } })).status).toBe(200);
  });

  test('a turn is replayed on the server and meets a CPU when nobody else has played', async () => {
    const { as } = setup();
    const a = as('dev:alice', 'alice');
    expect((await a('/current')).status).toBe(200);
    const start = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    const local = structuredClone(start.run);
    const actions = shopActions(local);
    const res = await a(`/runs/${start.id}/turn`, { round: 1, actions });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { run: VodRun; them: never; profile: { cpu: boolean; name: string }; result: { outcome: string }; seed: number; reseed: number };
    expect(body.profile.cpu).toBe(true);
    // The browser gets the same battle from the same moves, opponent and seeds the server dealt.
    for (const x of actions) expect(vodApply(local, x)).toBeNull();
    const ahead = structuredClone(local);
    const mine = finishRound(local, body.them, body.profile.name, true, { seed: body.seed, reseed: body.reseed });
    expect(mine.result.outcome).toBe(body.result.outcome);
    expect(local).toEqual(body.run);
    // The next shop couldn't have been worked out from the run as it was.
    finishRound(ahead, body.them, body.profile.name, false, { seed: body.seed });
    expect(ahead.rng).not.toBe(body.run.rng);
    // The battle's replay meets the same CPU line on the same seed, with the same result.
    const rep = (await (await a(`/battles/${(body as unknown as { battle: number }).battle}`)).json()) as { a: Team; b: Team; seed: number; mirror: boolean; outcome: string };
    expect(rep.b).toEqual(body.them);
    expect(rep.seed).toBe(body.seed);
    const w = runBattle(rep.a, rep.b, rep.seed, false, rep.mirror).winner;
    expect(w === 0 ? 'win' : w === 1 ? 'loss' : 'draw').toBe(rep.outcome);
  });

  test('the next player of that round meets the saved line, and never their own', async () => {
    const { as } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const ra = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    await a(`/runs/${ra.id}/turn`, { round: 1, actions: shopActions(ra.run) });
    const ra2 = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    const self = (await (await a(`/runs/${ra2.id}/turn`, { round: 1, actions: shopActions(ra2.run) })).json()) as { profile: { cpu: boolean } };
    expect(self.profile.cpu).toBe(true);
    const rb = (await (await b('/runs', {})).json()) as { id: string; run: VodRun };
    const met = (await (await b(`/runs/${rb.id}/turn`, { round: 1, actions: shopActions(rb.run) })).json()) as { profile: { cpu: boolean; name: string; url: string | null } };
    expect(met.profile).toMatchObject({ cpu: false, name: 'alice', url: null });
  });

  test('a player meets the other line with its team name and the card its player picked', async () => {
    const { as, db } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const { createSession: cs, SESSION_COOKIE: SC } = await import('./auth');
    const { Hono: H } = await import('hono');
    const app = new H().route('/api/vod', vodRoutes(db));
    const cookie = `${SC}=${cs(db, 'dev:alice', 'alice')}`;
    const put = (body: unknown) => app.request('/api/vod/card', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await put({ photo: 'NOT_AN_EMOTE', bg: 'grid' })).status).toBe(400);
    expect((await put({ photo: 'GRUG', bg: 'disco' })).status).toBe(400);
    // Picks are earned: a fresh player has the starters only.
    expect((await put({ photo: 'GRUG', bg: 'lined' })).status).toBe(403);
    expect((await put({ photo: null, bg: 'mint' })).status).toBe(403);
    // A drop (kept in user_unlocks) and a picture won with count once they're there.
    db.prepare(`INSERT INTO user_unlocks (user_id, item, reason, created_at) VALUES ('dev:alice', 'bg:mint', 'drop', 0)`).run();
    expect((await put({ photo: null, bg: 'mint' })).status).toBe(200);
    expect(await (await a('/card')).json()).toMatchObject({ card: { photo: null, bg: 'mint' }, profile: { name: 'alice', photo: 'Chatting' }, progress: { battles: 0, given: ['bg:mint'] } });
    const ra = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    await a(`/runs/${ra.id}/turn`, { round: 1, actions: [{ t: 'name', a: 1, b: 3 }, ...shopActions(ra.run)] });
    const rb = (await (await b('/runs', {})).json()) as { id: string; run: VodRun };
    const met = (await (await b(`/runs/${rb.id}/turn`, { round: 1, actions: shopActions(rb.run) })).json()) as { profile: Record<string, unknown> };
    expect(met.profile).toMatchObject({ name: 'alice', bg: 'mint', runName: 'Cozy Frogs' });
    // Bob's first battle counted: what it earned comes back with the reply.
    expect(Array.isArray((met as { unlocked?: unknown }).unlocked)).toBe(true);
    expect((await b(`/runs/${rb.id}/turn`, { round: 2, actions: [{ t: 'name', a: 99, b: 0 }] })).status).toBe(400);
  });

  test('history lists who you met and who met your lines; either side can watch the battle, nobody else', async () => {
    const { as, db } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const c = as('dev:carol', 'carol');
    const ra = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    await a(`/runs/${ra.id}/turn`, { round: 1, actions: shopActions(ra.run) });
    const rb = (await (await b('/runs', {})).json()) as { id: string; run: VodRun };
    const met = (await (await b(`/runs/${rb.id}/turn`, { round: 1, actions: shopActions(rb.run) })).json()) as { battle: number; result: { outcome: string } };
    type H = { mine: { battle: number; outcome: string; vs: { name: string; cpu: boolean } }[]; theirs: { battle: number; outcome: string; vs: { name: string; cpu: boolean } }[] };
    const ha = (await (await a('/history')).json()) as H;
    expect(ha.mine).toHaveLength(1);
    expect(ha.mine[0]!.vs.cpu).toBe(true);
    const flip: Record<string, string> = { win: 'loss', loss: 'win', draw: 'draw' };
    expect(ha.theirs).toEqual([expect.objectContaining({ battle: met.battle, outcome: flip[met.result.outcome], vs: expect.objectContaining({ name: 'bob', cpu: false }) })]);
    const hb = (await (await b('/history')).json()) as H;
    expect(hb.mine[0]).toMatchObject({ battle: met.battle, outcome: met.result.outcome, vs: { name: 'alice', cpu: false } });
    expect(hb.theirs).toEqual([]);
    expect((await a(`/battles/${met.battle}`)).status).toBe(200);
    expect((await b(`/battles/${met.battle}`)).status).toBe(200);
    expect((await c(`/battles/${met.battle}`)).status).toBe(404);
    // A player hidden from the boards is "A player" in other people's history too.
    db.prepare(`UPDATE users SET hide_from_boards = 1 WHERE id = 'dev:bob'`).run();
    expect(((await (await a('/history')).json()) as H).theirs[0]!.vs.name).toBe('A player');
  });

  test('a battle can be shared by its player only, and the link replays the same battle', async () => {
    const { as, db } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const { runBattle } = await import('../src/sim/vod');
    const { Hono: H } = await import('hono');
    const app = new H().route('/api/vod', vodRoutes(db));
    const ra = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    await a(`/runs/${ra.id}/turn`, { round: 1, actions: shopActions(ra.run) });
    const rb = (await (await b('/runs', {})).json()) as { id: string; run: VodRun };
    const turn = (await (await b(`/runs/${rb.id}/turn`, { round: 1, actions: shopActions(rb.run) })).json()) as { battle: number; result: { outcome: string } };
    expect((await a(`/battles/${turn.battle}/share`, {})).status).toBe(404);
    const { token } = (await (await b(`/battles/${turn.battle}/share`, {})).json()) as { token: string };
    expect(((await (await b(`/battles/${turn.battle}/share`, {})).json()) as { token: string }).token).toBe(token);
    const rep = (await (await app.request(`/api/vod/replays/${token}`)).json()) as { a: never; b: never; seed: number; left: { name: string }; right: { name: string; cpu: boolean }; outcome: string };
    expect(rep.left.name).toBe('bob');
    expect(rep.right).toMatchObject({ name: 'alice', cpu: false });
    const again = runBattle(rep.a, rep.b, rep.seed);
    expect(again.winner === 0 ? 'win' : again.winner === 1 ? 'loss' : 'draw').toBe(turn.result.outcome);
    db.prepare("UPDATE users SET hide_from_boards = 1 WHERE id = 'dev:alice'").run();
    expect(((await (await app.request(`/api/vod/replays/${token}`)).json()) as { right: { name: string } }).right.name).toBe('A player');
    expect((await app.request('/api/vod/replays/nope')).status).toBe(404);
  });

  test('moves the rules refuse, other players\' runs and replayed rounds are turned away; a resent turn gets its battle again', async () => {
    const { as } = setup();
    const a = as('dev:alice', 'alice');
    const b = as('dev:bob', 'bob');
    const ra = (await (await a('/runs', {})).json()) as { id: string; run: VodRun };
    const tooMuch: VodAction[] = [0, 1, 2, 3].map((slot) => ({ t: 'buy', offer: 0, slot }));
    expect((await a(`/runs/${ra.id}/turn`, { round: 1, actions: tooMuch })).status).toBe(409);
    expect((await b(`/runs/${ra.id}/turn`, { round: 1, actions: [] })).status).toBe(404);
    const first = await a(`/runs/${ra.id}/turn`, { round: 1, actions: shopActions(ra.run) });
    expect(first.status).toBe(200);
    // The same turn again (its reply got lost): the same battle, not a second one.
    const again = await a(`/runs/${ra.id}/turn`, { round: 1, actions: shopActions(ra.run) });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    // A different turn for a round already played is refused.
    expect((await a(`/runs/${ra.id}/turn`, { round: 1, actions: [] })).status).toBe(409);
    expect((await a(`/runs/${ra.id}/turn`, { round: 2, actions: [{ t: 'nope' }] })).status).toBe(400);
  });

  test('a turn held open while its round is played is refused, not fought a second time', async () => {
    const { db } = setup();
    const app = new Hono().route('/api/vod', vodRoutes(db));
    const cookie = `${SESSION_COOKIE}=${createSession(db, 'dev:dave', 'dave')}`;
    const start = (await (await app.request('/api/vod/runs', { method: 'POST', headers: { cookie } })).json()) as { id: string; run: VodRun };
    const url = `http://x/api/vod/runs/${start.id}/turn`;
    // The cheat: send the headers now and the body later, after seeing how the round went.
    let push!: (s: string) => void;
    let close!: () => void;
    const body = new ReadableStream<Uint8Array>({ start(ctl) { push = (s) => ctl.enqueue(new TextEncoder().encode(s)); close = () => ctl.close(); } });
    const held = app.request(new Request(url, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body, duplex: 'half' } as RequestInit));
    const played = await app.request(url, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ round: 1, actions: shopActions(start.run) }) });
    expect(played.status).toBe(200);
    push(JSON.stringify({ round: 1, actions: [{ t: 'buy', offer: 0, slot: 0 }] }));
    close();
    expect((await held).status).toBe(409);
    const n = db.prepare('SELECT COUNT(*) AS n FROM vod_battles WHERE run_id = ?').get(start.id) as { n: number };
    expect(n.n).toBe(1);
  });
  test('one player with many lines in a round counts once, so others still get met', async () => {
    const { db, as } = setup();
    const play = async (who: ReturnType<typeof as>) => {
      const start = (await (await who('/runs', {})).json()) as { id: string; run: VodRun };
      return (await (await who(`/runs/${start.id}/turn`, { round: 1, actions: shopActions(start.run) })).json()) as { profile: { name: string } };
    };
    const flood = as('dev:flood', 'flood');
    await play(flood);
    await play(as('dev:bob', 'bob'));
    // flood's line 50 more times, all newer than bob's.
    const l = db.prepare(`SELECT * FROM vod_lines WHERE user_id = 'dev:flood'`).get() as Record<string, unknown>;
    for (let k = 1; k <= 50; k++) db.prepare(`INSERT INTO vod_lines (run_id, user_id, rules, round, wins, lives, team, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(l.run_id as string, 'dev:flood', l.rules as number, 1, l.wins as number, l.lives as number, l.team as string, Date.now() + k);
    const carl = as('dev:carl', 'carl');
    const met = new Set<string>();
    for (let k = 0; k < 12; k++) met.add((await play(carl)).profile.name);
    expect(met).toEqual(new Set(['flood', 'bob']));
  });
});
