/**
 * The lab's measurements over a pool of evolved lines. Each one changes a single thing in
 * real lines and fights the changed and the unchanged line against the same opponents with
 * the same seeds, so the difference is that one thing's worth (a paired test).
 */
import { cheer, endTurn, ERA_ROUND, levelOf, runBattle, VOD_SLOTS, type Team, type VodRun, type VodUnit } from '../../src/sim/vod';
import { ITEMS, vodDef, type ItemId } from '../../src/sim/vod-roster';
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
    // FISHIES works in the shop, before any battle: credit the cheers it would have given
    // in this line, one per copy bought and one per friend's level-up.
    if (X === 'FISHIES') {
      const n = mod[at]!.copies + mod.reduce((k, u, i) => k + (i === at ? 0 : levelOf(u.copies) - 1), 0);
      const run = { team: pad(mod), rng: (s ^ 0x5bd1e995) >>> 0 } as unknown as VodRun;
      for (let k = 0; k < n; k++) cheer(run, at);
    }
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
  // Only lines from rounds where the shop sells X.
  const open = lines.filter((l) => l.round >= ERA_ROUND[ITEMS.find((i) => i.id === X)!.era]!);
  return paired(X, n, (r) => {
    if (!open.length) return null;
    const l = pickIn(r, open);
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

/** side0 and side1: the share of battles won from each seat, whoever sat there. */
export type Versus = { n: number; share: number; se: number; aWin: number; draw: number; bWin: number; side0: number; side1: number };

/**
 * Lines of set A against lines of set B from the same round, both seats (versus): A's share
 * of the points, ± from the pairs, and single-battle win, draw and loss rates. Rounds are
 * drawn by how many lines both sets have there, so A against B mirrors B against A.
 */
export function versusSets(A: Line[], B: Line[], n: number, seed: number): Versus {
  const r = rng(seed);
  const byRound = (ls: Line[]) => { const m = new Map<number, Line[]>(); for (const l of ls) (m.get(l.round) ?? m.set(l.round, []).get(l.round)!).push(l); return m; };
  const a = byRound(A), b = byRound(B);
  const rounds: number[] = [];
  const weights: number[] = [];
  for (const [round, la] of a) { const lb = b.get(round); if (lb) { rounds.push(round); weights.push(la.length + lb.length); } }
  const total = weights.reduce((x, y) => x + y, 0);
  let sum = 0, sum2 = 0, k = 0, aWin = 0, draw = 0, bWin = 0, side0 = 0, side1 = 0;
  for (let i = 0; i < n && total > 0; i++) {
    let x = r() * total, j = 0;
    while (x >= weights[j]! && j < weights.length - 1) x -= weights[j++]!;
    const la = pickIn(r, a.get(rounds[j]!)!).team, lb = pickIn(r, b.get(rounds[j]!)!).team;
    const s = Math.floor(r() * 1e9);
    const w1 = runBattle(la, lb, s, false).winner;
    const w2 = runBattle(lb, la, s + 1, false).winner;
    for (const w of [w1, w2]) { if (w === 0) side0++; else if (w === 1) side1++; }
    for (const w of [w1 === 0 ? 'a' : w1 === 1 ? 'b' : 'd', w2 === 1 ? 'a' : w2 === 0 ? 'b' : 'd']) { if (w === 'a') aWin++; else if (w === 'b') bWin++; else draw++; }
    const p = ((w1 === 0 ? 1 : w1 === null ? 0.5 : 0) + (w2 === 1 ? 1 : w2 === null ? 0.5 : 0)) / 2;
    sum += p; sum2 += p * p; k++;
  }
  const mean = k ? sum / k : 0.5;
  const se = k > 1 ? Math.sqrt(Math.max(0, sum2 / k - mean * mean) / (k - 1)) : 1;
  const nb = Math.max(1, 2 * k);
  return { n: k, share: mean, se, aWin: aWin / nb, draw: draw / nb, bWin: bWin / nb, side0: side0 / nb, side1: side1 / nb };
}
