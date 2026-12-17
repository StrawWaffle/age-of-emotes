/**
 * The balance lab's players: bots that shop and line up by a set of numbers (a genome),
 * plus full runs against a pool of other bots' lines, matched like the server does
 * (same round, closest record, one of the ten closest). See scripts/vod-lab.ts.
 */
import {
  BUY_COST, ITEM_COST, MAX_COPIES, ROLL_COST, VOD_SLOTS, cpuShop, cpuTeam, finishRound, levelOf,
  newRun, opponentSeed, runBattle, vodApply, type Team, type VodRun, type VodUnit,
} from '../../src/sim/vod';
import { ITEM_IDS, VOD_ROSTER, vodDef, type ItemId } from '../../src/sim/vod-roster';

export const EMOTES = VOD_ROSTER.map((d) => d.emote);

/** What a bot plays by. Evolution changes these numbers. */
export type Genome = {
  /** How much it wants each emote. */
  val: Record<string, number>;
  /** Where it puts each emote: lower is nearer the front. */
  pos: Record<string, number>;
  item: Record<ItemId, number>;
  /** Extra want for a copy that merges. */
  merge: number;
  /** Extra want per level for keeping what it has (against selling). */
  keep: number;
  /** Extra want for giving an item to GIGACHAD. */
  giga: number;
  /** Below this, it rolls instead of buying. */
  bar: number;
};

/** Simple random numbers for the lab (not the game's). */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

const ROLE_POS = { heavy: 0, melee: 1, ranged: 2 } as const;

export function randomGenome(r: () => number): Genome {
  const val: Record<string, number> = {};
  const pos: Record<string, number> = {};
  for (const d of VOD_ROSTER) {
    val[d.emote] = d.era * 1.5 + gauss(r);
    pos[d.emote] = ROLE_POS[d.role] + gauss(r) * 0.8;
  }
  const item = Object.fromEntries(ITEM_IDS.map((i) => [i, 1 + gauss(r)])) as Record<ItemId, number>;
  return { val, pos, item, merge: 1 + gauss(r), keep: 1 + gauss(r) * 0.5, giga: gauss(r), bar: -1 + gauss(r) };
}

export function mutate(g: Genome, r: () => number, rate = 0.15, size = 0.6): Genome {
  const m = (x: number) => (r() < rate ? x + gauss(r) * size : x);
  const map = <K extends string>(o: Record<K, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, m(v as number)])) as Record<K, number>;
  return { val: map(g.val), pos: map(g.pos), item: map(g.item), merge: m(g.merge), keep: m(g.keep), giga: m(g.giga), bar: m(g.bar) };
}

export function cross(a: Genome, b: Genome, r: () => number): Genome {
  const pick = <K extends string>(x: Record<K, number>, y: Record<K, number>) =>
    Object.fromEntries(Object.keys(x).map((k) => [k, r() < 0.5 ? x[k as K] : y[k as K]])) as Record<K, number>;
  const s = (x: number, y: number) => (r() < 0.5 ? x : y);
  return { val: pick(a.val, b.val), pos: pick(a.pos, b.pos), item: pick(a.item, b.item), merge: s(a.merge, b.merge), keep: s(a.keep, b.keep), giga: s(a.giga, b.giga), bar: s(a.bar, b.bar) };
}

/** A line in the pool, as the server keeps them. */
export type Line = { round: number; wins: number; lives: number; team: Team };
export type Pool = Map<number, Line[]>;

export function poolOf(lines: Line[]): Pool {
  const p: Pool = new Map();
  for (const l of lines) (p.get(l.round) ?? p.set(l.round, []).get(l.round)!).push(l);
  return p;
}

/** The server's pick: same round, one of the ten closest records. */
export function matchLine(pool: Pool, round: number, wins: number, lives: number, r: () => number): Team | null {
  const list = pool.get(round);
  if (!list?.length) return null;
  const near = [...list].sort((a, b) => Math.abs(a.wins - wins) + Math.abs(a.lives - lives) - (Math.abs(b.wins - wins) + Math.abs(b.lives - lives))).slice(0, 10);
  return near[Math.floor(r() * near.length)]!.team;
}

const unitWant = (g: Genome, u: VodUnit) => g.val[u.emote]! + g.keep * (levelOf(u.copies) - 1) + (u.item ? 0.5 : 0);

/** Spend the turn's gold by the genome's wants. */
export function botShop(run: VodRun, g: Genome) {
  for (let guard = 0; guard < 40 && run.gold > 0; guard++) {
    type Choice = { score: number; act: () => void };
    let best: Choice | null = null;
    const offer = (score: number, act: () => void) => { if (!best || score > best.score) best = { score, act }; };
    if (run.gold >= BUY_COST) {
      run.shop.forEach((o, i) => {
        const v = g.val[o.emote]!;
        const same = run.team.findIndex((u) => u?.emote === o.emote && u.copies < MAX_COPIES);
        if (same >= 0) { offer(v + g.merge, () => vodApply(run, { t: 'buy', offer: i, slot: same })); return; }
        const empty = run.team.findIndex((u) => !u);
        if (empty >= 0) { offer(v, () => vodApply(run, { t: 'buy', offer: i, slot: empty })); return; }
        let weak = -1;
        run.team.forEach((u, k) => { if (u && (weak < 0 || unitWant(g, u) < unitWant(g, run.team[weak]!))) weak = k; });
        if (weak >= 0) offer(v - unitWant(g, run.team[weak]!), () => { vodApply(run, { t: 'sell', slot: weak }); vodApply(run, { t: 'buy', offer: i, slot: weak }); });
      });
    }
    if (run.item && run.gold >= ITEM_COST) {
      const id = run.item.id;
      let holder = -1;
      let hw = -Infinity;
      run.team.forEach((u, k) => {
        if (!u) return;
        const w = g.val[u.emote]! + (u.emote === 'GIGACHAD' ? g.giga : 0) - (u.item ? g.item[u.item] + 2 : 0);
        if (w > hw) { hw = w; holder = k; }
      });
      if (holder >= 0) offer(g.item[id] + (run.team[holder]!.item ? -g.item[run.team[holder]!.item!] : 0), () => vodApply(run, { t: 'buyItem', slot: holder }));
    }
    const pick = best as Choice | null;
    if (pick && pick.score > g.bar) { pick.act(); continue; }
    if (run.gold >= ROLL_COST) vodApply(run, { t: 'roll' });
    else break;
  }
}

/** Line up by the genome's places, then try swaps against a few lines from the pool. */
export function botArrange(run: VodRun, g: Genome, rivals: Team[], r: () => number, tries = 8) {
  const units = run.team.filter((u): u is VodUnit => !!u).sort((a, b) => g.pos[a.emote]! - g.pos[b.emote]!);
  const pad = (us: VodUnit[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)];
  run.team = pad(units);
  if (!rivals.length || units.length < 2) return;
  const score = (t: Team) => {
    let s = 0;
    rivals.forEach((o, k) => { const w = runBattle(t, o, 7919 * k + 1, false).winner; s += w === 0 ? 1 : w === null ? 0.5 : 0; });
    return s;
  };
  let cur = units;
  let curS = score(run.team);
  for (let i = 0; i < tries; i++) {
    const a = Math.floor(r() * cur.length);
    const b = Math.floor(r() * cur.length);
    if (a === b) continue;
    const next = [...cur];
    [next[a], next[b]] = [next[b]!, next[a]!];
    const s = score(pad(next));
    if (s > curS) { cur = next; curS = s; }
  }
  run.team = pad(cur);
}

export type RunOut = { wins: number; lives: number; rounds: number; lines: (Line & { outcome: 'win' | 'loss' | 'draw'; duos: string[] })[] };

/** A whole run. `g` null plays the game's own CPU shopper. */
export function playRun(g: Genome | null, seed: number, pool: Pool, search = true): RunOut {
  const r = rng(seed ^ 0x51ed);
  const run = newRun(seed);
  const lines: RunOut['lines'] = [];
  while (!run.over && run.round <= 30) {
    if (g) {
      botShop(run, g);
      const rivals = search ? Array.from({ length: 3 }, () => matchLine(pool, run.round, run.wins, run.lives, r)).filter((t): t is Team => !!t) : [];
      botArrange(run, g, rivals, r);
    } else cpuShop(run);
    const rec = { round: run.round, wins: run.wins, lives: run.lives };
    const them = matchLine(pool, run.round, run.wins, run.lives, r) ?? cpuTeam(opponentSeed(run), run.round).team;
    const { result, battle } = finishRound(run, them, 'lab', false);
    lines.push({ ...rec, team: structuredClone(run.team), outcome: result.outcome, duos: battle.duos[0] });
  }
  return { wins: run.wins, lives: run.lives, rounds: run.round - 1, lines };
}

export const eraOf = (emote: string) => vodDef(emote).era;
