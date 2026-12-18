// Tournaments against a throwaway database, with a hand-moved clock and a lobby of 3.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';
import { finishRound, runBattle, vodApply, VOD_SLOTS, type Team, type VodAction, type VodRun } from '../src/sim/vod';
import { FIRST_SHOP_MS, GONE_MS, GRACE_MS, LOBBY_SEEN_MS, MAX_ROUNDS, MISSES_OUT, READY_KEEP_MS, READY_MS, SHOP_MS, TOURNAMENT_SIZE, WATCH_MS } from '../src/sim/tournament';
import { createSession, SESSION_COOKIE } from './auth';
import { openDb } from './db';
import { tournaments, type TournamentReply } from './tournament';
import { vodRoutes } from './vod';

vi.mock('./dgg-profile', async (orig) => ({ ...(await orig<typeof import('./dgg-profile')>()), cachedDggProfile: async () => null }));

type View = {
  lobby: { id: string | null; size: number; count: number; joined: boolean; players: unknown[]; check: { until: number; ready: number } | null; ready: boolean };
  mine: null | { id: string; state: string; round: number; deadline: number; runId: string; run: VodRun; sent: boolean; out: number | null; place: number | null; last: TournamentReply | null; standings: { name: string; lives: number; you: boolean; place: number | null; out: number | null; away: boolean; left: boolean }[] };
};

function setup(size = 3) {
  const db = openDb(mkdtempSync(join(tmpdir(), 'aoe-tour-')));
  let clock = 1_000_000;
  const t = tournaments(db, { size, now: () => clock });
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

/**
 * A fuller shopper than shopActions, so squads grow and differ: merge copies, fill empty
 * spots, sell the weakest for a better buy when full, roll once if nothing fits.
 */
function shopper(run: VodRun, seed: number): VodAction[] {
  const copy = structuredClone(run);
  const out: VodAction[] = [];
  const tryA = (a: VodAction) => { if (vodApply(copy, a)) return false; out.push(a); return true; };
  for (let guard = 0; guard < 20 && copy.gold > 0; guard++) {
    const merge = copy.shop.findIndex((o) => copy.team.some((u) => u?.emote === o.emote));
    if (merge >= 0 && tryA({ t: 'buy', offer: merge, slot: copy.team.findIndex((u) => u?.emote === copy.shop[merge]!.emote) })) continue;
    const empty = copy.team.findIndex((u) => !u);
    if (empty >= 0 && copy.shop.length && tryA({ t: 'buy', offer: (seed + guard) % copy.shop.length, slot: empty })) continue;
    if (empty < 0 && copy.shop.length && !copy.sold) {
      const weakest = copy.team.reduce((w, u, i) => (u && (!copy.team[w] || u.atk + u.hp < copy.team[w]!.atk + copy.team[w]!.hp) ? i : w), 0);
      if (tryA({ t: 'sell', slot: weakest })) continue;
    }
    if (!tryA({ t: 'roll' })) break;
  }
  return out;
}

describe('tournaments', () => {
  test('a full 12-player tournament plays to the end: one battle per player a round, one place each, the right rewards, replays that match', async () => {
    const { as, at, now, db } = setup(TOURNAMENT_SIZE);
    const names = Array.from({ length: TOURNAMENT_SIZE }, (_, i) => `p${String(i).padStart(2, '0')}`);
    const ps = names.map(as);
    for (const p of ps) expect((await p('/tournament/join', {})).status).toBe(200);
    // Everyone joined just now, so the ready check passes at once and it starts.
    const first = (await ps[0]!('/tournament')).body;
    expect(first.mine).toMatchObject({ state: 'running', round: 1 });
    const tid = first.mine!.id;
    const SLOW = 10; // misses the shop clock once, in round 3
    const LEAVER = 11; // closes the page after round 2
    let rounds = 0;
    for (let k = 0; k < MAX_ROUNDS + 5; k++) {
      // The pages ask (the leaver's has closed), then each player still in sends a turn.
      const views = await Promise.all(ps.map(async (p, i) => (i === LEAVER && k >= 2 ? null : (await p('/tournament')).body.mine!)));
      const live = views[0]!;
      if (live.state === 'done') break;
      const round = live.round;
      const alive = (db.prepare(`SELECT COUNT(*) AS n FROM tournament_entries WHERE tournament_id = ? AND out_round IS NULL`).get(tid) as { n: number }).n;
      for (const [i, p] of ps.entries()) {
        const v = views[i];
        if (!v || v.out !== null || v.state !== 'running') continue;
        if (i === SLOW && round === 3) continue;
        const sent = await p('/tournament/turn', { round, actions: shopper(v.run, i + round) });
        expect([sent.status, i, round, sent.body.error]).toEqual([200, i, round, undefined]);
      }
      // A round with a missing turn waits for the clock (the leaver's page counts as gone after a while).
      if ((await ps[0]!('/tournament')).body.mine!.round === round) {
        at(now() + Math.max(GONE_MS + 1, SHOP_MS + GRACE_MS + 1));
        await ps[0]!('/tournament');
      }
      expect((await ps[0]!('/tournament')).body.mine!.round === round + 1 || (await ps[0]!('/tournament')).body.mine!.state === 'done').toBe(true);
      // Everyone still in fought exactly once this round.
      const fought = db.prepare(`SELECT l.user_id, COUNT(*) AS n FROM vod_battles b JOIN vod_lines l ON l.id = b.line_id WHERE l.tournament = ? AND l.round = ? GROUP BY l.user_id`).all(tid, round) as { user_id: string; n: number }[];
      expect(fought.length).toBe(alive);
      expect(fought.every((f) => f.n === 1)).toBe(true);
      rounds++;
      // The battle plays back; the pages still open keep asking every few seconds meanwhile.
      for (let w = 0; w < WATCH_MS; w += 10_000) {
        at(now() + 10_000);
        for (const [i, p] of ps.entries()) if (!(i === LEAVER && k >= 1)) await p('/tournament');
      }
    }
    expect(rounds).toBeGreaterThan(2);
    const t = db.prepare(`SELECT state, round FROM tournaments WHERE id = ?`).get(tid) as { state: string; round: number };
    expect(t.state).toBe('done');
    // One place each, 1 to 12, and every run finished.
    const es = db.prepare(`SELECT e.user_id, e.place, e.out_round, e.misses, r.finished_at FROM tournament_entries e JOIN vod_runs r ON r.id = e.run_id WHERE e.tournament_id = ?`).all(tid) as { user_id: string; place: number; out_round: number | null; misses: number; finished_at: number | null }[];
    expect(es.map((e) => e.place).sort((a, b) => a - b)).toEqual(names.map((_, i) => i + 1));
    expect(es.every((e) => e.finished_at !== null)).toBe(true);
    // The leaver went out after two rounds without moves, with nothing; the slow player wasn't put out for one miss.
    const leaver = es.find((e) => e.user_id === `dev:${names[LEAVER]}`)!;
    expect(leaver.out_round).toBe(2 + MISSES_OUT);
    const pieces = (id: string) => (db.prepare(`SELECT item FROM user_unlocks WHERE user_id = ? AND reason = 'tournament'`).all(id) as { item: string }[]).map((r) => r.item).sort();
    expect(pieces(leaver.user_id)).toEqual([]);
    expect(es.find((e) => e.user_id === `dev:${names[SLOW]}`)!.out_round).not.toBe(3);
    for (const e of es) {
      if (e.place === 1) expect(pieces(e.user_id)).toEqual(['bg:podium', 'win:trophy']);
      else if (e.place <= 3) expect(pieces(e.user_id)).toEqual(['bg:podium']);
      else expect(pieces(e.user_id)).toEqual([]);
    }
    // Every battle of the winner replays to the outcome it was counted as, and history lists them all.
    const winner = es.find((e) => e.place === 1)!.user_id;
    const w = ps[names.indexOf(winner.slice(4))]!;
    const hist = (await w('/history')).body as unknown as { mine: { battle: number; outcome: string; tournament: boolean }[] };
    const played = (db.prepare(`SELECT COUNT(*) AS n FROM vod_battles b JOIN vod_lines l ON l.id = b.line_id WHERE l.tournament = ? AND l.user_id = ?`).get(tid, winner) as { n: number }).n;
    expect(hist.mine.filter((h) => h.tournament).length).toBe(Math.min(50, played));
    for (const h of hist.mine) {
      const rep = (await w(`/battles/${h.battle}`)).body as unknown as { a: Team; b: Team; seed: number; mirror: boolean; outcome: string };
      expect(rep.a.length).toBe(VOD_SLOTS);
      const won = runBattle(rep.a, rep.b, rep.seed, false, rep.mirror).winner;
      expect(won === 0 ? 'win' : won === 1 ? 'loss' : 'draw').toBe(rep.outcome);
    }
  }, 60_000);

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
