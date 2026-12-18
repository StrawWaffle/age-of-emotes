/**
 * Strategy archetypes for the balance lab: bots committed to a plan (Yee stack, Pepe stack,
 * holiday classes, items, roll-and-merge, economy and freeze, one tall front), each still
 * evolved within its plan, plus an unconstrained "meta" bot. A plan is a fixed bias on the
 * genome's wants (evolution can't breed it away) and a few shop rules of its own.
 *
 * All plans shop with `planShop`, which is the game's `botShop` (src/sim/vod.ts) with three
 * additions: it freezes offers it wants before a roll and at the end of the turn, it judges
 * an item by who would hold it (role and place), and it can value holiday looks.
 */
import {
  cpuTeam, finishRound, levelOf, newRun, opponentSeed,
  type Genome, type Team, type VodRun, type VodUnit,
} from '../../src/sim/vod';
import {
  HOLIDAYS, PLAN_RULES, SCALING, lookCount, newStats, planShop, tankOf, unitSize as size,
  type PGenome, type PlanId, type PlanRules, type ShopStats,
} from '../../src/sim/vod-plans';
import { ITEM_IDS, VOD_ROSTER, vodDef } from '../../src/sim/vod-roster';
import { botArrange, cross, matchLine, mutate, randomGenome, type Line, type Pool, rng } from './bot';

export { HOLIDAYS, newStats, planShop, type PGenome, type PlanId, type ShopStats };
const ROLES = ['melee', 'ranged', 'heavy'] as const;

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const FIT_KEYS = ITEM_IDS.flatMap((i) => [...ROLES.map((role) => `${i}:${role}`), `${i}:front`]);

export function randomPGenome(r: () => number): PGenome {
  return {
    ...randomGenome(r),
    freeze: 2 + gauss(r),
    fit: Object.fromEntries(FIT_KEYS.map((k) => [k, gauss(r) * 0.5])),
    hol: Object.fromEntries(HOLIDAYS.map((h) => [h, gauss(r) * 0.5])),
  };
}

/**
 * A plan genome with a base genome's wants (the extra genes random). Emotes and items the
 * base doesn't know yet (new in this rules version) get random wants, so they evolve too.
 */
export function fromGenome(g: Genome, r: () => number): PGenome {
  const x = randomPGenome(r);
  return { ...x, val: { ...x.val, ...g.val }, pos: { ...x.pos, ...g.pos }, item: { ...x.item, ...g.item }, merge: g.merge, keep: g.keep, giga: g.giga, bar: g.bar };
}

export function pmutate(g: PGenome, r: () => number, rate = 0.15, size = 0.6): PGenome {
  const m = (x: number) => (r() < rate ? x + gauss(r) * size : x);
  const map = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, m(v)]));
  return { ...mutate(g, r, rate, size), freeze: m(g.freeze), fit: map(g.fit), hol: map(g.hol) };
}

export function pcross(a: PGenome, b: PGenome, r: () => number): PGenome {
  const pick = (x: Record<string, number>, y: Record<string, number>) => Object.fromEntries(Object.keys(x).map((k) => [k, r() < 0.5 ? x[k]! : y[k]!]));
  return { ...cross(a, b, r), freeze: r() < 0.5 ? a.freeze : b.freeze, fit: pick(a.fit, b.fit), hol: pick(a.hol, b.hol) };
}

/* ---------------------------------------------------------------- the plans */

/** A plan as the lab reports it: how it shops (src/sim/vod-plans.ts) plus its name and goal. */
export type Plan = PlanRules & {
  name: string;
  /** The plan's own rules, for the report. */
  rule: string;
  /** What its final line must hold to count as the plan, for the report. */
  goal: string;
  matches: (t: Team) => boolean;
};

const units = (t: Team) => t.filter((u): u is VodUnit => !!u);
const teamOf = (e: string) => vodDef(e).team;

export const PLANS: Plan[] = [
  {
    ...PLAN_RULES.meta, name: 'Meta (free)',
    rule: 'No plan: the evolved wants alone.',
    goal: '—',
    matches: () => true,
  },
  {
    ...PLAN_RULES.yee, name: 'Yee stack',
    rule: 'Yee emotes +3 want; never below an average emote of their era.',
    goal: '3 or more Yee emotes',
    matches: (t) => units(t).filter((u) => teamOf(u.emote) === 'yee').length >= 3,
  },
  {
    ...PLAN_RULES.pepe, name: 'Pepe stack',
    rule: 'Pepe emotes +3.5 want; never below an average emote of their era.',
    goal: '4 or more Pepe emotes',
    matches: (t) => units(t).filter((u) => teamOf(u.emote) === 'pepe').length >= 4,
  },
  {
    ...PLAN_RULES.holiday, name: 'Holiday classes',
    rule: 'Picks one look (Christmas, Halloween or Pride: evolved want plus what the line already has); offers in it +3, a merge that would overwrite it −3; SNIFFA +2 in Halloween lines.',
    goal: '4 or more emotes in one holiday look',
    matches: (t) => HOLIDAYS.some((h) => lookCount(t, h) >= 4),
  },
  {
    ...PLAN_RULES.items, name: 'Item-heavy',
    rule: 'Items +2.5 want, and an emote without an item is the first holder.',
    goal: '5 or more emotes holding items',
    matches: (t) => units(t).filter((u) => u.item).length >= 5,
  },
  {
    ...PLAN_RULES.merge, name: 'Roll and merge',
    rule: 'Merges +3 want up to round 4 (+1 after); with 3 or more emotes up to round 4, new emotes −1.5 (it rolls for copies instead); always freezes a copy that merges.',
    goal: '3 or more emotes at level 2, or one at level 3',
    matches: (t) => { const ls = units(t).map((u) => levelOf(u.copies)); return ls.filter((l) => l >= 2).length >= 3 || ls.includes(3); },
  },
  {
    ...PLAN_RULES.economy, name: 'Economy and freeze',
    rule: 'Emotes that grow in the shop (Abathur, YAM, LETHIMCOOK, FISHIES, GLIZZY) +2.5 want; freezes more (threshold −2) and always freezes a copy that merges; never sells while it holds LETHIMCOOK.',
    goal: '3 or more of the shop-growth emotes',
    matches: (t) => units(t).filter((u) => SCALING.has(u.emote)).length >= 3,
  },
  {
    ...PLAN_RULES.tall, name: 'Tall front',
    rule: 'One big tank at the front: heavy emotes +1.5 want while it has none, copies of its tank +3, tank helpers (GIGACHAD, peepoHug, Abathur, DCOLON, GODSTINY, BINGQILIN) +1, items go to the tank (+3), and the tank always stands first.',
    goal: 'a heavy front with twice the attack plus health of any other emote (3 or more emotes)',
    matches: (t) => {
      const us = units(t);
      if (us.length < 3 || vodDef(us[0]!.emote).role !== 'heavy') return false;
      return us.slice(1).every((u) => size(us[0]!) >= 2 * size(u));
    },
  },
];
export const planOf = (id: string) => PLANS.find((p) => p.id === id)!;

/** Keeps a plan's core emotes at or above an average emote of their era. */
export function fixPlan(g: PGenome, p: Plan): PGenome {
  if (!p.core) return g;
  const val = { ...g.val };
  for (const d of VOD_ROSTER) if (p.core(d.emote)) val[d.emote] = Math.max(val[d.emote] ?? 0, d.era * 1.5);
  return { ...g, val };
}

/* ---------------------------------------------------------------- lining up */

/** Line up by the genome (with swap search); a tall front always puts its tank first. */
export function planArrange(run: VodRun, g: PGenome, p: Plan, rivals: Team[], r: () => number) {
  if (p.id !== 'tall') { botArrange(run, g, rivals, r); return; }
  const t = tankOf(run.team);
  const tank = t >= 0 ? run.team[t]!.emote : null;
  botArrange(run, tank ? { ...g, pos: { ...g.pos, [tank]: -10 } } : g, rivals, r);
  const at = tankOf(run.team);
  if (at > 0) { const us = units(run.team); const [u] = us.splice(at, 1); run.team = [u!, ...us, ...Array(run.team.length - us.length - 1).fill(null)]; }
}

/* ---------------------------------------------------------------- a run */

export type PLine = Line & { plan: PlanId };
/** Plans are judged on lines from this round on (the cyver era), when a plan has had time to form. */
export const LATE = 5;
export type PlanRunOut = {
  plan: PlanId; wins: number; lives: number; rounds: number;
  lines: (PLine & { outcome: 'win' | 'loss' | 'draw'; duos: string[] })[];
  turns: number[];
  stats: ShopStats;
  /** Its lines from round LATE on, and how many of them meet each plan's goal. */
  late: number;
  meets: Record<PlanId, number>;
};

export function playPlanRun(g: PGenome, p: Plan, seed: number, pool: Pool, search = true): PlanRunOut {
  const r = rng(seed ^ 0x51ed);
  const run = newRun(seed);
  const st = newStats();
  const lines: PlanRunOut['lines'] = [];
  const turns: number[] = [];
  while (!run.over && run.round <= 30) {
    planShop(run, g, p, st);
    const rivals = search ? Array.from({ length: 3 }, () => matchLine(pool, run.round, run.wins, run.lives, r)).filter((t): t is Team => !!t) : [];
    planArrange(run, g, p, rivals, r);
    const rec = { round: run.round, wins: run.wins, lives: run.lives };
    const them = matchLine(pool, run.round, run.wins, run.lives, r) ?? cpuTeam(opponentSeed(run), run.round).team;
    const { result, battle } = finishRound(run, them, 'lab', false);
    lines.push({ ...rec, plan: p.id, team: structuredClone(run.team), outcome: result.outcome, duos: battle.duos[0] });
    turns.push(battle.turns);
  }
  const late = lines.filter((l) => l.round >= LATE);
  const meets = Object.fromEntries(PLANS.map((q) => [q.id, late.filter((l) => q.matches(l.team)).length])) as Record<PlanId, number>;
  return { plan: p.id, wins: run.wins, lives: run.lives, rounds: run.round - 1, lines, turns, stats: st, late: late.length, meets };
}
