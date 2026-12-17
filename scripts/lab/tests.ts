/**
 * The lab's measurements over a pool of evolved lines. Each one changes a single thing in
 * real lines and fights the changed and the unchanged line against the same opponents with
 * the same seeds, so the difference is that one thing's worth (a paired test).
 */
import { endTurn, ERA_ROUND, runBattle, VOD_SLOTS, type Team, type VodRun, type VodUnit } from '../../src/sim/vod';
import { vodDef, type ItemId } from '../../src/sim/vod-roster';
import { eraOf, rng, type Line, type Pool } from './bot';

/** a's share of the points against b over both seats: 1 always wins, 0.5 even. */
export function versus(a: Team, b: Team, seed: number) {
  const x = runBattle(a, b, seed, false).winner;
  const y = runBattle(b, a, seed + 1, false).winner;
  return ((x === 0 ? 1 : x === null ? 0.5 : 0) + (y === 1 ? 1 : y === null ? 0.5 : 0)) / 2;
}

export type Delta = { key: string; n: number; base: number; diff: number; se: number };

function paired(key: string, n: number, make: (r: () => number) => { base: Team; mod: Team; opp: Team } | null, seed: number): Delta {
  const r = rng(seed);
  let sum = 0, sum2 = 0, baseSum = 0, k = 0;
  for (let i = 0; i < n * 3 && k < n; i++) {
    const c = make(r);
    if (!c) continue;
    const s = Math.floor(r() * 1e9);
    const b = versus(c.base, c.opp, s);
    const d = versus(c.mod, c.opp, s) - b;
    baseSum += b; sum += d; sum2 += d * d; k++;
  }
  const mean = k ? sum / k : 0;
  const se = k > 1 ? Math.sqrt(Math.max(0, sum2 / k - mean * mean) / (k - 1)) : 1;
  return { key, n: k, base: k ? baseSum / k : 0, diff: mean, se };
}

const units = (t: Team) => t.filter((u): u is VodUnit => !!u);
const pad = (us: VodUnit[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)];
const pickIn = <T>(r: () => number, l: T[]) => l[Math.floor(r() * l.length)]!;
const oppFor = (pool: Pool, round: number, r: () => number) => { const l = pool.get(round); return l?.length ? pickIn(r, l).team : null; };

/**
 * Swap one emote of X's era and role in a line for X, keeping copies, item, gains and
 * place, so only the ability (and chat's ±1 stat nudges) differ.
 */
export function emoteWorth(lines: Line[], pool: Pool, X: string, n: number, seed: number): Delta {
  const era = eraOf(X);
  const role = vodDef(X).role;
  const like = (u: VodUnit) => u.emote !== X && eraOf(u.emote) === era && vodDef(u.emote).role === role;
  const cands = lines.filter((l) => l.round >= ERA_ROUND[era]! && l.team.some((u) => u && like(u)));
  return paired(X, n, (r) => {
    if (!cands.length) return null;
    const l = pickIn(r, cands);
    const opp = oppFor(pool, l.round, r);
    if (!opp) return null;
    const us = units(l.team);
    const at = pickIn(r, us.map((u, i) => (like(u) ? i : -1)).filter((i) => i >= 0));
    const mod = us.map((u) => ({ ...u }));
    mod[at] = { ...mod[at]!, emote: X, look: null, copy: X === 'JARVIS' ? (at > 0 ? mod[at - 1]!.emote : null) : null };
    // One end of shop turn for both, so emotes that grow in the shop get to.
    const s = Math.floor(r() * 1e9);
    return { base: shopEnd(pad(us), s), mod: shopEnd(pad(mod), s), opp };
  }, seed);
}

/** A line after one more end of shop turn (Abathur, YAM, LETHIMCOOK, JARVIS and the like). */
function shopEnd(team: Team, seed: number): Team {
  const run = { team: structuredClone(team), sold: false, rng: seed >>> 0 } as unknown as VodRun;
  endTurn(run);
  return run.team;
}

/** Give a random emote in a line item X, against it holding nothing. */
export function itemWorth(lines: Line[], pool: Pool, X: ItemId, n: number, seed: number): Delta {
  return paired(X, n, (r) => {
    const l = pickIn(r, lines);
    const opp = oppFor(pool, l.round, r);
    const us = units(l.team);
    if (!opp || !us.length) return null;
    const at = Math.floor(r() * us.length);
    const base = us.map((u, i) => (i === at ? { ...u, item: null } : u));
    const mod = us.map((u, i) => (i === at ? { ...u, item: X } : u));
    return { base: pad(base), mod: pad(mod), opp };
  }, seed);
}

/** Put A and B in a line side by side, against one slot apart (same emotes either way). */
export function duoWorth(lines: Line[], pool: Pool, A: string, B: string, n: number, seed: number): Delta {
  const from = ERA_ROUND[Math.max(eraOf(A), eraOf(B))]!;
  const cands = lines.filter((l) => l.round >= from && units(l.team).length >= 3);
  return paired(`${A} and ${B}`, n, (r) => {
    if (!cands.length) return null;
    const l = pickIn(r, cands);
    const opp = oppFor(pool, l.round, r);
    if (!opp) return null;
    const us = units(l.team).map((u) => ({ ...u }));
    const i = Math.floor(r() * (us.length - 2));
    const a = { ...us[i]!, emote: A, look: null, copy: null };
    const b = { ...us[i + 1]!, emote: B, look: null, copy: null };
    const c = us[i + 2]!;
    const side = [...us]; side.splice(i, 3, a, b, c);
    const apart = [...us]; apart.splice(i, 3, a, c, b);
    return { base: pad(apart), mod: pad(side), opp };
  }, seed);
}
