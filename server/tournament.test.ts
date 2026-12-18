// Tournaments against a throwaway database, with a hand-moved clock and a lobby of 3.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';
import { finishRound, vodApply, type VodAction, type VodRun } from '../src/sim/vod';
import { FIRST_SHOP_MS, GONE_MS, GRACE_MS, LOBBY_SEEN_MS, READY_KEEP_MS, READY_MS, SHOP_MS, WATCH_MS } from '../src/sim/tournament';
import { createSession, SESSION_COOKIE } from './auth';
import { openDb } from './db';
import { tournaments, type TournamentReply } from './tournament';
import { vodRoutes } from './vod';

vi.mock('./dgg-profile', async (orig) => ({ ...(await orig<typeof import('./dgg-profile')>()), cachedDggProfile: async () => null }));

type View = {
  lobby: { id: string | null; size: number; count: number; joined: boolean; players: unknown[]; check: { until: number; ready: number } | null; ready: boolean };
  mine: null | { id: string; state: string; round: number; deadline: number; runId: string; run: VodRun; sent: boolean; out: number | null; place: number | null; last: TournamentReply | null; standings: { name: string; lives: number; you: boolean; place: number | null; out: number | null; away: boolean; left: boolean }[] };
};

function setup() {
  const db = openDb(mkdtempSync(join(tmpdir(), 'aoe-tour-')));
  let clock = 1_000_000;
  const t = tournaments(db, { size: 3, now: () => clock });
  // Mounted as the real server does: next to the VOD routes, under their rules check.
  const app = new Hono().route('/api/vod', vodRoutes(db)).route('/api/vod/tournament', t.app);
  const as = (name: string) => {
    const cookie = `${SESSION_COOKIE}=${createSession(db, `dev:${name}`, name)}`;
    return async (path: string, body?: unknown) => {
      const r = await app.request(`/api/vod${path}`, {
        method: body === undefined ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json', 'x-who': name },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, body: (await r.json()) as View & { error?: string } };
    };
  };
  return { db, t, as, at: (ms: number) => { clock = ms; }, now: () => clock };
}

/** Buy what the gold allows into the first slots. */
function shopActions(run: VodRun): VodAction[] {
  const n = Math.min(3, Math.floor(run.gold / 3), run.shop.length);
  const copy = structuredClone(run);
  return Array.from({ length: n }, (_, slot) => ({ t: 'buy', offer: 0, slot }) as VodAction).filter((a) => !vodApply(copy, a));
}

describe('tournaments', () => {
  test('a full lobby starts, a round is played once everyone sent their turn, and both sides of a pair see one battle', async () => {
    const { as } = setup();
    const ps = ['ann', 'bea', 'cat'].map(as);
    expect((await ps[0]!('/tournament/join', {})).body.lobby).toMatchObject({ count: 1, joined: true, size: 3 });
    // Players in the lobby see who's in; others only the count.
    expect((await ps[2]!('/tournament')).body.lobby).toMatchObject({ count: 1, joined: false, players: [] });
    const two = (await ps[1]!('/tournament/join', {})).body.lobby as unknown as { players: { name: string; you: boolean }[] };
    expect(two.players.map((x) => [x.name, x.you])).toEqual([['ann', false], ['bea', true]]);
    const started = (await ps[2]!('/tournament/join', {})).body;
    expect(started.mine).toMatchObject({ state: 'running', round: 1 });
    // Tournament runs aren't the player's online run.
    expect((await ps[0]!('/current')).body).toBeNull();

    const sent: Record<string, { run: VodRun; actions: VodAction[] }> = {};
    for (const [i, p] of ps.entries()) {
      const v = (await p('/tournament')).body.mine!;
      const actions = shopActions(v.run);
      sent[i] = { run: v.run, actions };
      const after = (await p('/tournament/turn', { round: 1, actions })).body.mine!;
      if (i < 2) expect(after).toMatchObject({ round: 1, sent: true });
    }
    const views = await Promise.all(ps.map(async (p) => (await p('/tournament')).body.mine!));
    expect(views.every((v) => v.round === 2 && v.last?.result.round === 1)).toBe(true);
    // Each browser plays the same battle from its own side and gets the server's run.
    for (const [i, v] of views.entries()) {
      const local = structuredClone(sent[i]!.run);
      for (const a of sent[i]!.actions) expect(vodApply(local, a)).toBeNull();
      const r = v.last!;
      const mine = finishRound(local, r.them, r.profile.name, true, { seed: r.seed, reseed: r.reseed, mirror: r.mirror, endless: true });
      expect(mine.result.outcome).toBe(r.result.outcome);
      expect(local).toEqual(r.run);
    }
    // Two of them met each other (one mirrored) with opposite outcomes; the third met a CPU.
    const paired = views.filter((v) => !v.last!.profile.cpu);
    expect(paired).toHaveLength(2);
    expect(paired.map((v) => v.last!.mirror).sort()).toEqual([false, true]);
    const flip = { win: 'loss', loss: 'win', draw: 'draw' } as const;
    expect(paired[0]!.last!.result.outcome).toBe(flip[paired[1]!.last!.result.outcome]);
    expect(paired[0]!.last!.seed).toBe(paired[1]!.last!.seed);
    // A turn for a round already played is turned away.
    expect((await ps[0]!('/tournament/turn', { round: 1, actions: [] })).status).toBe(409);
    // Normal turns can't be sent on a tournament run.
    expect((await ps[0]!(`/runs/${views[0]!.runId}/turn`, { round: 2, actions: [] })).status).toBe(409);
    // Both sides can watch the battle again from history.
    const hist = (await ps[0]!('/history')).body as unknown as { mine: { battle: number; tournament: boolean }[] };
    expect(hist.mine[0]!.tournament).toBe(true);
    const rep = (await ps[0]!(`/battles/${hist.mine[0]!.battle}`)).body as unknown as { seed: number; mirror: boolean };
    expect(rep.seed).toBe(views[0]!.last!.seed);
    expect(rep.mirror).toBe(views[0]!.last!.mirror);
  });

  test('time running out plays the round with the moves that came in; the tournament ends with one place each and the winner\u2019s pieces', async () => {
    const { as, at, now, db } = setup();
    const ps = ['ann', 'bea', 'cat'].map(as);
    for (const p of ps) await p('/tournament/join', {});
    // Only ann shops in round 1; the clock runs out on the others.
    const v = (await ps[0]!('/tournament')).body.mine!;
    await ps[0]!('/tournament/turn', { round: 1, actions: shopActions(v.run) });
    expect((await ps[1]!('/tournament')).body.mine!.round).toBe(1);
    at(now() + FIRST_SHOP_MS + GRACE_MS + 1);
    expect((await ps[1]!('/tournament')).body.mine!.round).toBe(2);
    // Then everyone shops each round until it's over.
    for (let k = 0; k < 80; k++) {
      const views = await Promise.all(ps.map(async (p) => (await p('/tournament')).body.mine!));
      if (views[0]!.state === 'done') break;
      for (const [i, p] of ps.entries()) if (views[i]!.out === null && views[i]!.state === 'running') await p('/tournament/turn', { round: views[i]!.round, actions: shopActions(views[i]!.run) });
      at(now() + 1000);
    }
    const end = (await ps[0]!('/tournament')).body.mine!;
    expect(end.state).toBe('done');
    expect(end.standings.map((s) => s.place).sort()).toEqual([1, 2, 3]);
    const winner = (db.prepare(`SELECT user_id FROM tournament_entries WHERE place = 1`).get() as { user_id: string }).user_id;
    const got = (db.prepare(`SELECT item FROM user_unlocks WHERE user_id = ? AND reason = 'tournament'`).all(winner) as { item: string }[]).map((r) => r.item).sort();
    expect(got).toEqual(['bg:podium', 'win:trophy']);
    // Tournament lines never turn up in the online pool.
    const b = as('dee');
    const run = (await b('/runs', {})).body as unknown as { id: string; run: VodRun };
    const met = (await b(`/runs/${run.id}/turn`, { round: 1, actions: shopActions(run.run) })).body as unknown as { profile: { cpu: boolean } };
    expect(met.profile.cpu).toBe(true);
  });

  test('a lobby place lapses when the page stops asking; two accounts from one address both get in and are listed for the admin', async () => {
    const { as, at, now, db } = setup();
    const ann = as('ann');
    const alt = as('alt');
    await ann('/tournament/join', {});
    for (const id of ['dev:ann', 'dev:alt']) db.prepare(`INSERT INTO user_ips (user_id, ip_hash, first_seen, last_seen) VALUES (?, 'same-address', 0, 0)`).run(id);
    expect((await alt('/tournament/join', {})).status).toBe(200);
    const { sharedInTournaments } = await import('./ips');
    expect(sharedInTournaments(db, now()).map((r) => r.names.split(', ').sort())).toEqual([['alt', 'ann']]);
    at(now() + LOBBY_SEEN_MS + 1);
    expect((await as('cat')('/tournament')).body.lobby.count).toBe(0);
  });
  test('a suspended player is turned away and loses a lobby seat; taking players out of a running one places them last and can end it', async () => {
    const { db, as, t } = setup();
    const ann = as('ann');
    await ann('/tournament/join', {});
    db.prepare(`UPDATE users SET suspended_until = ?, suspended_reason = 'testing' WHERE id = 'dev:ann'`).run(Date.now() + 86_400_000);
    const refused = await ann('/tournament/join', {});
    expect(refused.status).toBe(403);
    expect(refused.body.error).toContain('testing');
    expect((await as('bea')('/tournament')).body.lobby.count).toBe(0);
    db.prepare(`UPDATE users SET suspended_until = NULL`).run();

    const ps = ['ann', 'bea', 'cat'].map(as);
    for (const p of ps) await p('/tournament/join', {});
    const id = (await ps[0]!('/tournament')).body.mine!.id;
    expect(t.remove(id, 'dev:cat')).toBe('Out in 3rd place.');
    expect(t.remove(id, 'dev:cat')).toBe('Already out.');
    expect(t.remove(id, 'dev:bea')).toBe('Out in 2nd place; that ended the tournament.');
    const end = (await ps[0]!('/tournament')).body.mine!;
    expect(end).toMatchObject({ state: 'done', place: 1 });
    expect((db.prepare(`SELECT item FROM user_unlocks WHERE user_id = 'dev:ann' ORDER BY item`).all() as { item: string }[]).map((r) => r.item)).toEqual(['bg:podium', 'win:trophy']);
  });

  test('a lobby page waiting on what it saw gets an answer as soon as someone joins', async () => {
    const { as } = setup();
    const ann = as('ann');
    const seen = (await ann('/tournament/join', {})).body as View & { sig: string };
    const t0 = Date.now();
    const waiting = ann(`/tournament?wait=${seen.sig}`);
    await new Promise((r) => setTimeout(r, 200));
    await as('bea')('/tournament/join', {});
    const got = (await waiting).body as View & { sig: string };
    expect(got.lobby.count).toBe(2);
    expect(got.sig).not.toBe(seen.sig);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  test('a lobby that fills after a while checks everyone is there: who doesn\u2019t answer loses the seat, the others keep theirs', async () => {
    const { as, at, now } = setup();
    const [ann, bea, cat, dan] = ['ann', 'bea', 'cat', 'dan'].map(as);
    await ann!('/tournament/join', {});
    await bea!('/tournament/join', {});
    // Joining counts as ready for a couple of minutes; after that the check asks again.
    at(now() + READY_KEEP_MS + 1000);
    await ann!('/tournament');
    const full = (await cat!('/tournament/join', {})).body;
    expect(full.mine).toBeNull();
    expect(full.lobby.check).toMatchObject({ ready: 1 });
    expect(full.lobby.ready).toBe(true);
    expect((await dan!('/tournament/join', {})).status).toBe(409);
    expect((await bea!('/tournament/ready', {})).body.lobby.check).toMatchObject({ ready: 2 });
    at(now() + READY_MS + 1);
    const after = (await bea!('/tournament')).body.lobby;
    expect(after).toMatchObject({ count: 2, check: null, joined: true });
    expect((await ann!('/tournament')).body.lobby.joined).toBe(false);
    // The next join fills it again, and the two who answered are still counted as ready.
    const go = (await dan!('/tournament/join', {})).body;
    expect(go.mine).toMatchObject({ state: 'running', round: 1 });
  });

  test('a player who has gone isn\u2019t waited for, and two rounds without moves puts them out, last and with nothing', async () => {
    const { as, at, now, db } = setup();
    const ps = ['ann', 'bea', 'cat'].map(as);
    for (const p of ps) await p('/tournament/join', {});
    // cat's page goes quiet; the other two send their moves.
    at(now() + GONE_MS + 1000);
    const vs = [];
    for (const p of ps.slice(0, 2)) vs.push((await p('/tournament')).body.mine!);
    for (const [i, p] of ps.slice(0, 2).entries()) await p('/tournament/turn', { round: 1, actions: shopActions(vs[i]!.run) });
    const r1 = (await ps[0]!('/tournament')).body.mine!;
    expect(r1.round).toBe(2);
    expect(r1.standings.find((x) => x.name === 'cat')).toMatchObject({ away: true, left: false });
    // ann and bea stay (their pages keep asking) but don't shop this round; cat is out after it.
    at(now() + WATCH_MS + SHOP_MS + GRACE_MS + 1);
    await ps[1]!('/tournament');
    const r2 = (await ps[0]!('/tournament')).body.mine!;
    expect(r2.round).toBe(3);
    const catNow = r2.standings.find((x) => x.name === 'cat')!;
    expect(catNow).toMatchObject({ left: true, place: 3 });
    expect(r2.standings.filter((x) => x.out === null)).toHaveLength(2);
    expect((db.prepare(`SELECT COUNT(*) AS n FROM user_unlocks WHERE user_id = 'dev:cat' AND reason = 'tournament'`).get() as { n: number }).n).toBe(0);
  });
  test('after a restart nobody is taken for gone; one on old rules, or one whose rounds keep failing, is closed', async () => {
    const { db, as, at, now } = setup();
    const ps = ['rex', 'roy', 'ray'].map(as);
    for (const p of ps) await p('/tournament/join', {});
    const id = (db.prepare(`SELECT id FROM tournaments WHERE state = 'running'`).get() as { id: string }).id;
    // Down for a minute: on the way back up the seats count as seen and the clock gets a full shop.
    at(now() + 60_000);
    tournaments(db, { size: 3, now });
    const e = db.prepare(`SELECT seen_at FROM tournament_entries WHERE tournament_id = ?`).all(id) as { seen_at: number }[];
    expect(e.every((x) => x.seen_at === now())).toBe(true);
    expect((db.prepare(`SELECT deadline FROM tournaments WHERE id = ?`).get(id) as { deadline: number }).deadline).toBeGreaterThanOrEqual(now() + SHOP_MS);
    // A round that throws (a run that no longer parses) three times closes it; its players can join another.
    db.prepare(`UPDATE vod_runs SET run = '{}' WHERE tournament = ?`).run(id);
    const t2 = tournaments(db, { size: 3, now });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    at(now() + SHOP_MS + GRACE_MS + 1);
    for (let k = 0; k < 3; k++) await t2.tick();
    err.mockRestore();
    expect((db.prepare(`SELECT state FROM tournaments WHERE id = ?`).get(id) as { state: string }).state).toBe('done');
    expect((await ps[0]!('/tournament/join', {})).status).toBe(200);
    // Old rules: closed at start-up.
    for (const p of ps.slice(1)) await p('/tournament/join', {});
    db.prepare(`UPDATE tournaments SET rules = rules - 1 WHERE state = 'running'`).run();
    tournaments(db, { size: 3, now });
    expect((db.prepare(`SELECT COUNT(*) AS n FROM tournaments WHERE state = 'running'`).get() as { n: number }).n).toBe(0);
  });
});
