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
import type { Holiday } from '../../src/sim/schema';
import {
  BUY_COST, ITEM_COST, MAX_COPIES, ROLL_COST, cpuTeam, finishRound, levelOf, newRun, opponentSeed, unitStats, vodApply,
  type Team, type VodRun, type VodUnit,
} from '../../src/sim/vod';
import { ITEM_IDS, VOD_ROSTER, vodDef, type ItemId } from '../../src/sim/vod-roster';
import { botArrange, cross, matchLine, mutate, randomGenome, type Genome, type Line, type Pool, rng } from './bot';

export const HOLIDAYS: Holiday[] = ['christmas', 'halloween', 'pride'];
const ROLES = ['melee', 'ranged', 'heavy'] as const;

/** A genome with the genes the plan bots add: freezing, item fit and holiday looks. */
export type PGenome = Genome & {
  /** Want at or above which an offer is frozen before a roll and at the end of the turn. */
  freeze: number;
  /** How well an item suits its holder: `${item}:${role}` and `${item}:front`. */
  fit: Record<string, number>;
  /** Extra want for an offer in each holiday look. */
  hol: Record<string, number>;
};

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

/** A plan genome with a base genome's wants (the extra genes random). */
export function fromGenome(g: Genome, r: () => number): PGenome {
  return { ...randomPGenome(r), val: { ...g.val }, pos: { ...g.pos }, item: { ...g.item }, merge: g.merge, keep: g.keep, giga: g.giga, bar: g.bar };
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

export type PlanId = 'meta' | 'yee' | 'pepe' | 'holiday' | 'items' | 'merge' | 'economy' | 'tall';

/** What a plan looks at while it shops. */
type Ctx = { run: VodRun; look: Holiday | null; tank: number };

export type Plan = {
  id: PlanId;
  name: string;
  /** The plan's own rules, for the report. */
  rule: string;
  /** What its final line must hold to count as the plan, for the report. */
  goal: string;
  /** Emotes the plan is built on: their want can't evolve below an average emote of their era. */
  core?: (emote: string) => boolean;
  /** Extra want for buying an offer (`onto` is the unit it would merge into). */
  bias?: (emote: string, look: Holiday | null, c: Ctx, onto: VodUnit | null) => number;
  /** Extra want for keeping a unit it has. */
  keep?: (u: VodUnit, k: number, c: Ctx) => number;
  /** Extra want for any item, and for one held by a given unit. */
  item?: number;
  holder?: (u: VodUnit, k: number, c: Ctx) => number;
  /** Lowers the freeze threshold. */
  freeze?: number;
  /** Always freeze a copy that merges when the turn ends or before a roll. */
  freezeCopies?: boolean;
  /** Never sell to make room. */
  noSell?: (c: Ctx) => boolean;
  matches: (t: Team) => boolean;
};

const units = (t: Team) => t.filter((u): u is VodUnit => !!u);
const teamOf = (e: string) => vodDef(e).team;
const SCALING = new Set(['Abathur', 'YAM', 'LETHIMCOOK', 'FISHIES', 'GLIZZY']);
const TANK_SUPPORT = new Set(['GIGACHAD', 'peepoHug', 'Abathur', 'DCOLON', 'GODSTINY', 'BINGQILIN']);
const size = (u: VodUnit) => { const s = unitStats(u); return s.atk + s.hp; };
const lookCount = (t: Team, h: Holiday) => units(t).filter((u) => u.look === h).length;

/** The one big tank: the heavy unit with the most attack plus health, or -1. */
function tankOf(t: Team) {
  let at = -1;
  t.forEach((u, k) => { if (u && vodDef(u.emote).role === 'heavy' && (at < 0 || size(u) > size(t[at]!))) at = k; });
  return at;
}

export const PLANS: Plan[] = [
  {
    id: 'meta', name: 'Meta (free)', rule: 'No plan: the evolved wants alone.', goal: '—',
    matches: () => true,
  },
  {
    id: 'yee', name: 'Yee stack', rule: 'Yee emotes +3 want; never below an average emote of their era.', goal: '3 or more Yee emotes',
    core: (e) => teamOf(e) === 'yee',
    bias: (e) => (teamOf(e) === 'yee' ? 3 : 0),
    keep: (u) => (teamOf(u.emote) === 'yee' ? 3 : 0),
    matches: (t) => units(t).filter((u) => teamOf(u.emote) === 'yee').length >= 3,
  },
  {
    id: 'pepe', name: 'Pepe stack', rule: 'Pepe emotes +3.5 want; never below an average emote of their era.', goal: '4 or more Pepe emotes',
    core: (e) => teamOf(e) === 'pepe',
    bias: (e) => (teamOf(e) === 'pepe' ? 3.5 : 0),
    keep: (u) => (teamOf(u.emote) === 'pepe' ? 3.5 : 0),
    matches: (t) => units(t).filter((u) => teamOf(u.emote) === 'pepe').length >= 4,
  },
  {
    id: 'holiday', name: 'Holiday classes',
    rule: 'Picks one look (Christmas, Halloween or Pride: evolved want plus what the line already has); offers in it +3, a merge that would overwrite it −3; SNIFFA +2 in Halloween lines.',
    goal: '4 or more emotes in one holiday look',
    bias: (e, look, c, onto) => {
      if (!c.look) return look ? 1 : 0;
      let v = look === c.look ? 3 : 0;
      if (onto?.look === c.look && look && look !== c.look) v -= 3;
      if (e === 'SNIFFA' && c.look === 'halloween') v += 2;
      return v;
    },
    keep: (u, _k, c) => (c.look && u.look === c.look ? 3 : 0),
    matches: (t) => HOLIDAYS.some((h) => lookCount(t, h) >= 4),
  },
  {
    id: 'items', name: 'Item-heavy', rule: 'Items +2.5 want, and an emote without an item is the first holder.', goal: '5 or more emotes holding items',
    item: 2.5,
    holder: (u) => (u.item ? 0 : 1),
    matches: (t) => units(t).filter((u) => u.item).length >= 5,
  },
  {
    id: 'merge', name: 'Roll and merge',
    rule: 'Merges +3 want up to round 4 (+1 after); with 3 or more emotes up to round 4, new emotes −1.5 (it rolls for copies instead); always freezes a copy that merges.',
    goal: '3 or more emotes at level 2, or one at level 3',
    bias: (_e, _l, c, onto) => {
      if (onto) return c.run.round <= 4 ? 3 : 1;
      return c.run.round <= 4 && units(c.run.team).length >= 3 ? -1.5 : 0;
    },
    keep: (u) => (levelOf(u.copies) - 1) * 1,
    freezeCopies: true,
    matches: (t) => { const ls = units(t).map((u) => levelOf(u.copies)); return ls.filter((l) => l >= 2).length >= 3 || ls.includes(3); },
  },
  {
    id: 'economy', name: 'Economy and freeze',
    rule: 'Emotes that grow in the shop (Abathur, YAM, LETHIMCOOK, FISHIES, GLIZZY) +2.5 want; freezes more (threshold −2) and always freezes a copy that merges; never sells while it holds LETHIMCOOK.',
    goal: '3 or more of the shop-growth emotes',
    core: (e) => SCALING.has(e),
    bias: (e) => (SCALING.has(e) ? 2.5 : 0),
    keep: (u) => (SCALING.has(u.emote) ? 2.5 : 0),
    freeze: 2,
    freezeCopies: true,
    noSell: (c) => c.run.team.some((u) => u?.emote === 'LETHIMCOOK'),
    matches: (t) => units(t).filter((u) => SCALING.has(u.emote)).length >= 3,
  },
  {
    id: 'tall', name: 'Tall front',
    rule: 'One big tank at the front: heavy emotes +1.5 want while it has none, copies of its tank +3, tank helpers (GIGACHAD, peepoHug, Abathur, DCOLON, GODSTINY, BINGQILIN) +1, items go to the tank (+3), and the tank always stands first.',
    goal: 'a heavy front with twice the attack plus health of any other emote (3 or more emotes)',
    bias: (e, _l, c, onto) => {
      let v = TANK_SUPPORT.has(e) ? 1 : 0;
      if (c.tank < 0 && vodDef(e).role === 'heavy') v += 1.5;
      if (onto && c.tank >= 0 && c.run.team[c.tank] === onto) v += 3;
      return v;
    },
    keep: (_u, k, c) => (k === c.tank ? 3 : 0),
    holder: (_u, k, c) => (k === c.tank ? 3 : 0),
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

/* ---------------------------------------------------------------- shopping */

/** freezes: offers and items carried frozen into the next turn. */
export type ShopStats = { freezes: number; opens: number; deadOpens: number; views: number; deadViews: number };
export const newStats = (): ShopStats => ({ freezes: 0, opens: 0, deadOpens: 0, views: 0, deadViews: 0 });

function ctxOf(run: VodRun, g: PGenome, p: Plan): Ctx {
  let look: Holiday | null = null;
  if (p.id === 'holiday') {
    let best = -Infinity;
    for (const h of HOLIDAYS) {
      // Christmas has the most emotes, Pride the fewest.
      const s = (g.hol[h] ?? 0) + 1.5 * lookCount(run.team, h) + (h === 'christmas' ? 0.5 : h === 'pride' ? -1 : 0);
      if (s > best) { best = s; look = h; }
    }
  }
  return { run, look, tank: p.id === 'tall' ? tankOf(run.team) : -1 };
}

const baseWant = (g: PGenome, e: string, look: Holiday | null) => (g.val[e] ?? vodDef(e).era * 1.5) + (look ? g.hol[look] ?? 0 : 0);
const unitWant = (g: PGenome, p: Plan, c: Ctx, u: VodUnit, k: number) =>
  baseWant(g, u.emote, u.look) + g.keep * (levelOf(u.copies) - 1) + (u.item ? 0.5 : 0) + (p.keep?.(u, k, c) ?? 0);

/** What buying offer i is worth, and how, or null. */
function emoteOption(run: VodRun, g: PGenome, p: Plan, c: Ctx, i: number): { score: number; merge: boolean; act: () => void } | null {
  const o = run.shop[i]!;
  const v = (onto: VodUnit | null) => baseWant(g, o.emote, o.look) + (p.bias?.(o.emote, o.look, c, onto) ?? 0);
  const same = run.team.findIndex((u) => u?.emote === o.emote && u.copies < MAX_COPIES);
  if (same >= 0) return { score: v(run.team[same]!) + g.merge, merge: true, act: () => vodApply(run, { t: 'buy', offer: i, slot: same }) };
  const empty = run.team.findIndex((u) => !u);
  if (empty >= 0) return { score: v(null), merge: false, act: () => vodApply(run, { t: 'buy', offer: i, slot: empty }) };
  if (p.noSell?.(c)) return null;
  let weak = -1;
  let ww = Infinity;
  run.team.forEach((u, k) => { if (u) { const w = unitWant(g, p, c, u, k); if (w < ww) { ww = w; weak = k; } } });
  if (weak < 0) return null;
  return { score: v(null) - ww, merge: false, act: () => { vodApply(run, { t: 'sell', slot: weak }); vodApply(run, { t: 'buy', offer: i, slot: weak }); } };
}

/** The front as the bot will line up: the unit with the lowest place gene. */
function frontOf(run: VodRun, g: PGenome, c: Ctx) {
  if (c.tank >= 0) return c.tank;
  let at = -1;
  run.team.forEach((u, k) => { if (u && (at < 0 || (g.pos[u.emote] ?? 1) < (g.pos[run.team[at]!.emote] ?? 1))) at = k; });
  return at;
}

/** The shop item's worth to its best holder (replacing what it holds), or null. */
function itemOption(run: VodRun, g: PGenome, p: Plan, c: Ctx): { score: number; act: () => void } | null {
  if (!run.item) return null;
  const id = run.item.id;
  const front = frontOf(run, g, c);
  const fit = (item: ItemId, u: VodUnit, k: number) =>
    (g.item[item] ?? 1) + (g.fit[`${item}:${vodDef(u.emote).role}`] ?? 0) + (k === front ? g.fit[`${item}:front`] ?? 0 : 0)
    + (u.emote === 'GIGACHAD' ? g.giga : 0) + 0.2 * (levelOf(u.copies) - 1);
  let best: { score: number; act: () => void } | null = null;
  let bestPick = -Infinity;
  run.team.forEach((u, k) => {
    if (!u) return;
    const score = fit(id, u, k) - (u.item ? fit(u.item, u, k) + 0.5 : 0) + (p.item ?? 0) + (p.holder?.(u, k, c) ?? 0);
    // Between holders, a little for the emote it wants most.
    const pick = score + 0.15 * unitWant(g, p, c, u, k);
    if (pick > bestPick) { bestPick = pick; best = { score, act: () => vodApply(run, { t: 'buyItem', slot: k }) }; }
  });
  return best;
}

/** Freeze what it wants to keep through a roll or into the next turn. */
function freezeGood(run: VodRun, g: PGenome, p: Plan, c: Ctx) {
  const bar = g.freeze - (p.freeze ?? 0);
  let frozen = run.shop.filter((o) => o.frozen).length;
  const opts = run.shop.map((o, i) => ({ i, o, opt: o.frozen ? null : emoteOption(run, g, p, c, i) }))
    .filter((x) => x.opt).sort((a, b) => b.opt!.score - a.opt!.score);
  for (const { i, opt } of opts) {
    // Leave at least one fresh offer.
    if (frozen >= 2) break;
    if (opt!.score >= bar || (p.freezeCopies && opt!.merge)) { vodApply(run, { t: 'freeze', offer: i }); frozen++; }
  }
  if (run.item && !run.item.frozen) {
    const it = itemOption(run, g, p, c);
    if (it && it.score >= bar) vodApply(run, { t: 'freezeItem' });
  }
}

/** A plan bot's shop turn: like botShop, plus freezing, item fit and the plan's wants. */
export function planShop(run: VodRun, g: PGenome, p: Plan, st: ShopStats) {
  // What was frozen last turn is in front of it now; it decides again.
  run.shop.forEach((o, i) => { if (o.frozen) vodApply(run, { t: 'freeze', offer: i }); });
  if (run.item?.frozen) vodApply(run, { t: 'freezeItem' });
  let fresh = true;
  let open = true;
  for (let guard = 0; guard < 40 && run.gold > 0; guard++) {
    const c = ctxOf(run, g, p);
    let best: { score: number; act: () => void } | null = null;
    if (run.gold >= BUY_COST) for (let i = 0; i < run.shop.length; i++) { const o = emoteOption(run, g, p, c, i); if (o && (!best || o.score > best.score)) best = o; }
    if (run.gold >= ITEM_COST) { const o = itemOption(run, g, p, c); if (o && (!best || o.score > best.score)) best = o; }
    if (fresh && run.gold >= BUY_COST) {
      // A dead shop: nothing in it the bot wants above its bar.
      const dead = !best || best.score <= g.bar;
      st.views++; if (dead) st.deadViews++;
      if (open) { st.opens++; if (dead) st.deadOpens++; }
    }
    fresh = false;
    open = false;
    if (best && best.score > g.bar) { best.act(); continue; }
    if (run.gold >= ROLL_COST) { freezeGood(run, g, p, c); vodApply(run, { t: 'roll' }); fresh = true; continue; }
    break;
  }
  freezeGood(run, g, p, ctxOf(run, g, p));
  // What stays frozen into the next turn.
  st.freezes += run.shop.filter((o) => o.frozen).length + (run.item?.frozen ? 1 : 0);
}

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
