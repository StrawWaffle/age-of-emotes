/**
 * Shopping plans: how a bot committed to a style shops (Yee stack, Pepe stack, holiday
 * classes, items, roll-and-merge, economy and freeze, one tall front, or free "meta").
 * The balance lab (scripts/lab/plans.ts) evolves a genome for each; the game's CPU
 * opponents play them as personalities (`cpuTeam` in vod.ts, genomes in cpu-plans.json).
 *
 * `planShop` is `botShop` with three additions: it freezes offers it wants before a roll
 * and at the end of the turn, it judges an item by who would hold it (role and place),
 * and it can value holiday looks.
 */
import type { Holiday } from './schema';
import { BUY_COST, ITEM_COST, MAX_COPIES, ROLL_COST, VOD_SLOTS, levelOf, unitStats, vodApply, type Genome, type Team, type VodRun, type VodUnit } from './vod';
import { vodDef, type ItemId } from './vod-roster';

export const HOLIDAYS: Holiday[] = ['christmas', 'halloween', 'pride'];

/** A genome with the genes the plan bots add: freezing, item fit and holiday looks. */
export type PGenome = Genome & {
  /** Want at or above which an offer is frozen before a roll and at the end of the turn. */
  freeze: number;
  /** How well an item suits its holder: `${item}:${role}` and `${item}:front`. */
  fit: Record<string, number>;
  /** Extra want for an offer in each holiday look. */
  hol: Record<string, number>;
};

export type PlanId = 'meta' | 'yee' | 'pepe' | 'holiday' | 'items' | 'merge' | 'economy' | 'tall';
export const PLAN_IDS: PlanId[] = ['meta', 'yee', 'pepe', 'holiday', 'items', 'merge', 'economy', 'tall'];

/** What a plan looks at while it shops. */
export type PlanCtx = { run: VodRun; look: Holiday | null; tank: number };

/** How a plan shops. */
export type PlanRules = {
  id: PlanId;
  /** Emotes the plan is built on: their want can't evolve below an average emote of their era. */
  core?: (emote: string) => boolean;
  /** Extra want for buying an offer (`onto` is the unit it would merge into). */
  bias?: (emote: string, look: Holiday | null, c: PlanCtx, onto: VodUnit | null) => number;
  /** Extra want for keeping a unit it has. */
  keep?: (u: VodUnit, k: number, c: PlanCtx) => number;
  /** Extra want for any item, and for one held by a given unit. */
  item?: number;
  holder?: (u: VodUnit, k: number, c: PlanCtx) => number;
  /** Lowers the freeze threshold. */
  freeze?: number;
  /** Always freeze a copy that merges when the turn ends or before a roll. */
  freezeCopies?: boolean;
  /** Never sell to make room. */
  noSell?: (c: PlanCtx) => boolean;
};

const units = (t: Team) => t.filter((u): u is VodUnit => !!u);
const teamOf = (e: string) => vodDef(e).team;
export const SCALING = new Set(['Abathur', 'YAM', 'LETHIMCOOK', 'FISHIES', 'GLIZZY']);
export const TANK_SUPPORT = new Set(['GIGACHAD', 'peepoHug', 'Abathur', 'DCOLON', 'GODSTINY', 'BINGQILIN']);
export const unitSize = (u: VodUnit) => { const s = unitStats(u); return s.atk + s.hp; };
export const lookCount = (t: Team, h: Holiday) => units(t).filter((u) => u.look === h).length;

/** The one big tank: the heavy unit with the most attack plus health, or -1. */
export function tankOf(t: Team) {
  let at = -1;
  t.forEach((u, k) => { if (u && vodDef(u.emote).role === 'heavy' && (at < 0 || unitSize(u) > unitSize(t[at]!))) at = k; });
  return at;
}

export const PLAN_RULES: Record<PlanId, PlanRules> = {
  meta: { id: 'meta' },
  yee: {
    id: 'yee',
    core: (e) => teamOf(e) === 'yee',
    bias: (e) => (teamOf(e) === 'yee' ? 3 : 0),
    keep: (u) => (teamOf(u.emote) === 'yee' ? 3 : 0),
  },
  pepe: {
    id: 'pepe',
    core: (e) => teamOf(e) === 'pepe',
    bias: (e) => (teamOf(e) === 'pepe' ? 3.5 : 0),
    keep: (u) => (teamOf(u.emote) === 'pepe' ? 3.5 : 0),
  },
  holiday: {
    id: 'holiday',
    bias: (e, look, c, onto) => {
      if (!c.look) return look ? 1 : 0;
      let v = look === c.look ? 3 : 0;
      if (onto?.look === c.look && look && look !== c.look) v -= 3;
      if (e === 'SNIFFA' && c.look === 'halloween') v += 2;
      return v;
    },
    keep: (u, _k, c) => (c.look && u.look === c.look ? 3 : 0),
  },
  items: {
    id: 'items',
    item: 2.5,
    holder: (u) => (u.item ? 0 : 1),
  },
  merge: {
    id: 'merge',
    bias: (_e, _l, c, onto) => {
      if (onto) return c.run.round <= 4 ? 3 : 1;
      return c.run.round <= 4 && units(c.run.team).length >= 3 ? -1.5 : 0;
    },
    keep: (u) => (levelOf(u.copies) - 1) * 1,
    freezeCopies: true,
  },
  economy: {
    id: 'economy',
    core: (e) => SCALING.has(e),
    bias: (e) => (SCALING.has(e) ? 2.5 : 0),
    keep: (u) => (SCALING.has(u.emote) ? 2.5 : 0),
    freeze: 2,
    freezeCopies: true,
    noSell: (c) => c.run.team.some((u) => u?.emote === 'LETHIMCOOK'),
  },
  tall: {
    id: 'tall',
    bias: (e, _l, c, onto) => {
      let v = TANK_SUPPORT.has(e) ? 1 : 0;
      if (c.tank < 0 && vodDef(e).role === 'heavy') v += 1.5;
      if (onto && c.tank >= 0 && c.run.team[c.tank] === onto) v += 3;
      return v;
    },
    keep: (_u, k, c) => (k === c.tank ? 3 : 0),
    holder: (_u, k, c) => (k === c.tank ? 3 : 0),
  },
};

/* ---------------------------------------------------------------- shopping */

/** freezes: offers and items carried frozen into the next turn. */
export type ShopStats = { freezes: number; opens: number; deadOpens: number; views: number; deadViews: number };
export const newStats = (): ShopStats => ({ freezes: 0, opens: 0, deadOpens: 0, views: 0, deadViews: 0 });

function ctxOf(run: VodRun, g: PGenome, p: PlanRules): PlanCtx {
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
const unitWant = (g: PGenome, p: PlanRules, c: PlanCtx, u: VodUnit, k: number) =>
  baseWant(g, u.emote, u.look) + g.keep * (levelOf(u.copies) - 1) + (u.item ? 0.5 : 0) + (p.keep?.(u, k, c) ?? 0);

/** What buying offer i is worth, and how, or null. */
function emoteOption(run: VodRun, g: PGenome, p: PlanRules, c: PlanCtx, i: number): { score: number; merge: boolean; act: () => void } | null {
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
function frontOf(run: VodRun, g: PGenome, c: PlanCtx) {
  if (c.tank >= 0) return c.tank;
  let at = -1;
  run.team.forEach((u, k) => { if (u && (at < 0 || (g.pos[u.emote] ?? 1) < (g.pos[run.team[at]!.emote] ?? 1))) at = k; });
  return at;
}

/** The shop item's worth to its best holder (replacing what it holds), or null. */
function itemOption(run: VodRun, g: PGenome, p: PlanRules, c: PlanCtx): { score: number; act: () => void } | null {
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
function freezeGood(run: VodRun, g: PGenome, p: PlanRules, c: PlanCtx) {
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
export function planShop(run: VodRun, g: PGenome, p: PlanRules, st: ShopStats = newStats()) {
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

/** Line up by the place genes; a tall front puts its tank first. No search (the CPU's way). */
export function planLineup(run: VodRun, g: PGenome, p: PlanRules) {
  const us = units(run.team).sort((a, b) => (g.pos[a.emote] ?? 1) - (g.pos[b.emote] ?? 1));
  if (p.id === 'tall') {
    const t = tankOf(us);
    if (t > 0) us.unshift(...us.splice(t, 1));
  }
  run.team = [...us, ...Array(VOD_SLOTS - us.length).fill(null)];
}
