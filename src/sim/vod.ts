import { z } from 'zod';
import { AGES, emoteStats, ROLES, type Role } from './roster';
import { HolidaySchema, type Holiday } from './schema';

/**
 * VOD mode: the async mode. Each round you shop for emotes, set their order (and
 * lanes), then watch your lineup fight someone else's lineup from the same round.
 * Nobody has to be online at the same time: the other side is a lineup someone saved
 * earlier (or a CPU one). Like the live game, this is pure functions over JSON, so the
 * server can replay a battle to check a result.
 */

export const VOD_GOLD = 10;
export const VOD_LIVES = 5;
export const VOD_WINS = 10;
export const VOD_SLOTS = 6;
export const BUY_COST = 3;
export const ITEM_COST = 3;
export const ROLL_COST = 1;
/** Copies of one emote merge up to this many: 1-2 is level 1, 3-5 level 2, 6 level 3. */
export const MAX_COPIES = 6;
/** The round each era opens in the shop. */
export const ERA_ROUND = [1, 3, 5, 7];
export type Lanes = 1 | 3;

/** Era power for VOD: flatter than live, so an early emote that's been merged up keeps up. */
const ERA_POWER = [1, 1.4, 1.85, 2.45];
/** Every emote costs the same here, so each role gets the same worth for its gold. */
export const VOD_TEMPLATE: Record<Role, { hp: number; dmg: number; cd: number; range: number; speed: number; width: number }> = {
  melee: { hp: 110, dmg: 16, cd: 30, range: 220, speed: 16, width: 320 },
  ranged: { hp: 50, dmg: 12, cd: 36, range: 1200, speed: 14, width: 320 },
  heavy: { hp: 150, dmg: 16, cd: 54, range: 260, speed: 9, width: 460 },
};
/** Each copy past the first adds this share of the base stats. */
const PER_COPY = 0.35;

export const VOD_ITEMS: { id: Holiday; name: string; effect: string }[] = [
  { id: 'christmas', name: 'Christmas', effect: '+50% HP' },
  { id: 'halloween', name: 'Halloween', effect: '+40% damage' },
  { id: 'pride', name: 'Pride', effect: '+30% move and attack speed' },
];

export const VodUnitSchema = z.object({
  emote: z.string(),
  era: z.number().int().min(0).max(3),
  copies: z.number().int().min(1).max(MAX_COPIES),
  item: HolidaySchema.nullable(),
});
export type VodUnit = z.infer<typeof VodUnitSchema>;

/** A team: VOD_SLOTS slots. With one lane the slot is the spawn order; with three, slots 0-1 are the top lane, 2-3 the middle, 4-5 the bottom. */
export const TeamSchema = z.array(VodUnitSchema.nullable()).length(VOD_SLOTS);
export type Team = z.infer<typeof TeamSchema>;

const slot = z.number().int().min(0).max(VOD_SLOTS - 1);
const offer = z.number().int().min(0).max(9);
export const VodActionSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('roll') }),
  /** Buy a shop emote into a slot: an empty one, or one with the same emote to merge. */
  z.object({ t: z.literal('buy'), offer, slot }),
  z.object({ t: z.literal('buyItem'), slot }),
  z.object({ t: z.literal('sell'), slot }),
  /** Move a slot onto another: swaps them, or merges two of the same emote. */
  z.object({ t: z.literal('move'), from: slot, to: slot }),
  z.object({ t: z.literal('freeze'), offer }),
  z.object({ t: z.literal('freezeItem') }),
]);
export type VodAction = z.infer<typeof VodActionSchema>;

export type Offer = { emote: string; era: number; frozen: boolean };
export type RoundResult = { round: number; outcome: 'win' | 'loss' | 'draw'; opponent: string; lanes: (0 | 1 | null)[] };

export type VodRun = {
  seed: number;
  /** PRNG state, kept in the run so a saved run carries on the same. */
  rng: number;
  lanes: Lanes;
  round: number;
  gold: number;
  lives: number;
  wins: number;
  team: Team;
  shop: Offer[];
  item: { id: Holiday; frozen: boolean } | null;
  history: RoundResult[];
  over: 'won' | 'lost' | null;
};

/** mulberry32 over the run's own state. */
function rand(run: VodRun): number {
  run.rng = (run.rng + 0x6d2b79f5) >>> 0;
  let t = run.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const levelOf = (copies: number) => (copies >= 6 ? 3 : copies >= 3 ? 2 : 1);
export const roleOf = (emote: string, era: number): Role => ROLES.find((r) => AGES[era]!.pool[r].includes(emote))!;

/** The highest era the shop sells in a round. */
export const topEra = (round: number) => ERA_ROUND.filter((r) => round >= r).length - 1;
const shopSize = (round: number) => (round >= 5 ? 5 : round >= 3 ? 4 : 3);

function pick(run: VodRun, maxEra: number, minEra = 0): Offer {
  const list = AGES.slice(minEra, maxEra + 1).flatMap((a, i) => ROLES.flatMap((r) => a.pool[r].map((emote) => ({ emote, era: minEra + i }))));
  const o = list[Math.floor(rand(run) * list.length)]!;
  return { ...o, frozen: false };
}

function restock(run: VodRun) {
  const kept = run.shop.filter((o) => o.frozen);
  const fresh: Offer[] = [];
  for (let i = kept.length; i < shopSize(run.round); i++) fresh.push(pick(run, topEra(run.round)));
  run.shop = [...kept, ...fresh];
  if (!run.item?.frozen) run.item = { id: VOD_ITEMS[Math.floor(rand(run) * VOD_ITEMS.length)]!.id, frozen: false };
}

export function newRun(seed: number, lanes: Lanes = 1): VodRun {
  const run: VodRun = {
    seed, rng: seed >>> 0, lanes, round: 1, gold: VOD_GOLD, lives: VOD_LIVES, wins: 0,
    team: Array(VOD_SLOTS).fill(null), shop: [], item: null, history: [], over: null,
  };
  restock(run);
  return run;
}

/** Why an action can't be done, or null. */
export function vodRefusal(run: VodRun, a: VodAction): string | null {
  if (run.over) return 'The run is over.';
  switch (a.t) {
    case 'roll':
      return run.gold < ROLL_COST ? 'Rolling costs 1 gold.' : null;
    case 'buy': {
      const o = run.shop[a.offer];
      if (!o) return 'Nothing there.';
      if (run.gold < BUY_COST) return `Emotes cost ${BUY_COST} gold.`;
      const at = run.team[a.slot];
      if (at && at.emote !== o.emote) return 'That slot is taken.';
      if (at && at.copies >= MAX_COPIES) return 'Already maxed.';
      return null;
    }
    case 'buyItem':
      if (!run.item) return 'Nothing there.';
      if (run.gold < ITEM_COST) return `Holidays cost ${ITEM_COST} gold.`;
      return run.team[a.slot] ? null : 'Put it on an emote.';
    case 'sell':
      return run.team[a.slot] ? null : 'Nothing to sell.';
    case 'move': {
      const from = run.team[a.from];
      const to = run.team[a.to];
      if (!from || a.from === a.to) return 'Nothing to move.';
      if (to && to.emote === from.emote && from.copies + to.copies > MAX_COPIES) return 'Too many copies to merge.';
      return null;
    }
    case 'freeze':
      return run.shop[a.offer] ? null : 'Nothing there.';
    case 'freezeItem':
      return run.item ? null : 'Nothing there.';
  }
}

/** Apply a shop action. Returns why it was refused, or null. */
export function vodApply(run: VodRun, a: VodAction): string | null {
  const why = vodRefusal(run, a);
  if (why) return why;
  switch (a.t) {
    case 'roll':
      run.gold -= ROLL_COST;
      restock(run);
      break;
    case 'buy': {
      const o = run.shop.splice(a.offer, 1)[0]!;
      run.gold -= BUY_COST;
      const at = run.team[a.slot];
      if (at) addCopies(run, at, 1);
      else run.team[a.slot] = { emote: o.emote, era: o.era, copies: 1, item: null };
      break;
    }
    case 'buyItem':
      run.gold -= ITEM_COST;
      run.team[a.slot]!.item = run.item!.id;
      run.item = null;
      break;
    case 'sell':
      run.gold += levelOf(run.team[a.slot]!.copies);
      run.team[a.slot] = null;
      break;
    case 'move': {
      const from = run.team[a.from]!;
      const to = run.team[a.to];
      if (to && to.emote === from.emote) {
        run.team[a.from] = null;
        to.item ??= from.item;
        addCopies(run, to, from.copies);
      } else {
        run.team[a.to] = from;
        run.team[a.from] = to ?? null;
      }
      break;
    }
    case 'freeze':
      run.shop[a.offer]!.frozen = !run.shop[a.offer]!.frozen;
      break;
    case 'freezeItem':
      run.item!.frozen = !run.item!.frozen;
      break;
  }
  return null;
}

/** Merging: reaching a new level puts an emote from a later era in the shop, as a reward. */
function addCopies(run: VodRun, u: VodUnit, n: number) {
  const before = levelOf(u.copies);
  u.copies = Math.min(MAX_COPIES, u.copies + n);
  if (levelOf(u.copies) > before) {
    const era = Math.min(3, topEra(run.round) + 1);
    run.shop.push(pick(run, era, era));
  }
}

/** Ends the shop: fight `them`, score the round and open the next shop. */
export function finishRound(run: VodRun, them: Team, opponent: string): { result: RoundResult; battle: Battle } {
  const battle = runBattle(run.team, them, run.lanes);
  const outcome = battle.winner === 0 ? 'win' : battle.winner === 1 ? 'loss' : 'draw';
  const result: RoundResult = { round: run.round, outcome, opponent, lanes: battle.laneWinners };
  run.history.push(result);
  if (outcome === 'win') run.wins += 1;
  if (outcome === 'loss') run.lives -= 1;
  if (run.wins >= VOD_WINS) run.over = 'won';
  else if (run.lives <= 0) run.over = 'lost';
  run.round += 1;
  run.gold = VOD_GOLD;
  restock(run);
  return { result, battle };
}

/* ---------------------------------------------------------------- the battle */

export const VOD_LANE = 5000;
/** A battle is called after this many ticks (60 s); each lane then goes to the side with more HP left. */
export const VOD_BATTLE_TICKS = 30 * 60;

export type Fighter = {
  id: number;
  side: 0 | 1;
  lane: number;
  slot: number;
  emote: string;
  era: number;
  role: Role;
  level: number;
  item: Holiday | null;
  x: number;
  hp: number;
  maxHp: number;
  dmg: number;
  cdMax: number;
  cd: number;
  range: number;
  speed: number;
  width: number;
  swing: number;
};

export type BattleFx =
  | { k: 'spawn'; id: number }
  | { k: 'hit'; from: number; to: number; dmg: number }
  | { k: 'death'; id: number };

export type BattleState = {
  tick: number;
  lanes: number;
  fighters: Fighter[];
  /** Per side, per lane: slots still waiting to walk out, front first. */
  waiting: [Fighter[][], Fighter[][]];
  fx: BattleFx[];
  /** Per lane: who took it, null for a draw, undefined while it's still going. */
  laneWinners: (0 | 1 | null | undefined)[];
};

export type Battle = { winner: 0 | 1 | null; laneWinners: (0 | 1 | null)[]; ticks: number; hpLeft: [number, number] };

/** A slot's lane and its place in that lane's line. */
export const laneOf = (slot: number, lanes: Lanes) => (lanes === 1 ? 0 : Math.floor(slot / (VOD_SLOTS / 3)));

/** What a team unit fights with. */
export function fighterStats(u: VodUnit) {
  const role = roleOf(u.emote, u.era);
  const t = VOD_TEMPLATE[role];
  const s = emoteStats(u.emote);
  const mul = ERA_POWER[u.era]! * (1 + PER_COPY * (u.copies - 1));
  const hp = Math.round(t.hp * mul * s.hp * (u.item === 'christmas' ? 1.5 : 1));
  const dmg = Math.round(t.dmg * mul * s.dmg * (u.item === 'halloween' ? 1.4 : 1));
  const fast = u.item === 'pride' ? 1.3 : 1;
  return {
    role, hp, dmg,
    cd: Math.max(8, Math.round(t.cd * s.cdMul / fast)),
    range: t.range,
    speed: Math.round(t.speed * fast),
    width: t.width,
  };
}

export function newBattle(a: Team, b: Team, lanes: Lanes): BattleState {
  let id = 1;
  const waiting: [Fighter[][], Fighter[][]] = [[], []];
  ([a, b] as const).forEach((team, side) => {
    for (let l = 0; l < lanes; l++) waiting[side]!.push([]);
    team.forEach((u, slot) => {
      if (!u) return;
      const st = fighterStats(u);
      const lane = laneOf(slot, lanes);
      waiting[side]![lane]!.push({
        id: id++, side: side as 0 | 1, lane, slot, emote: u.emote, era: u.era, role: st.role, level: levelOf(u.copies), item: u.item,
        x: side === 0 ? 0 : VOD_LANE, hp: st.hp, maxHp: st.hp, dmg: st.dmg, cdMax: st.cd, cd: 0,
        range: st.range, speed: st.speed, width: st.width, swing: 99,
      });
    });
  });
  return { tick: 0, lanes, fighters: [], waiting, fx: [], laneWinners: Array(lanes).fill(undefined) };
}

const dir = (side: 0 | 1) => (side === 0 ? 1 : -1);

function nearest(s: BattleState, u: Fighter): { target: Fighter | null; gap: number } {
  let target: Fighter | null = null;
  let gap = Infinity;
  for (const e of s.fighters) {
    if (e.side === u.side || e.lane !== u.lane || e.hp <= 0) continue;
    const g = (e.x - u.x) * dir(u.side);
    if (g >= -100 && g < gap) { gap = g; target = e; }
  }
  return { target, gap };
}

const sideHp = (s: BattleState, side: 0 | 1, lane?: number) =>
  [...s.fighters, ...s.waiting[side].flat()].filter((f) => f.side === side && (lane === undefined || f.lane === lane)).reduce((n, f) => n + Math.max(0, f.hp), 0);

/** One tick of the battle. Same rules as the live lane: simultaneous hits, then movement from one picture. */
export function battleStep(s: BattleState): BattleState {
  s.fx = [];
  if (s.laneWinners.every((w) => w !== undefined)) return s;
  s.tick += 1;

  // Walk out: the front of each lane's line leaves once there's room.
  for (const side of [0, 1] as const) {
    const home = side === 0 ? 0 : VOD_LANE;
    s.waiting[side].forEach((line) => {
      const next = line[0];
      if (!next) return;
      const clear = s.fighters.every((f) => f.side !== side || f.lane !== next.lane || (f.x - home) * dir(side) >= (f.width + next.width) / 2);
      if (clear) {
        line.shift();
        s.fighters.push(next);
        s.fx.push({ k: 'spawn', id: next.id });
      }
    });
  }

  const hits: { from: Fighter; to: Fighter }[] = [];
  for (const u of s.fighters) {
    if (u.cd > 0) u.cd -= 1;
    u.swing += 1;
    const { target, gap } = nearest(s, u);
    if (target && gap <= u.range && u.cd === 0) {
      u.cd = u.cdMax;
      u.swing = 0;
      hits.push({ from: u, to: target });
    }
  }
  for (const h of hits) {
    h.to.hp -= h.from.dmg;
    s.fx.push({ k: 'hit', from: h.from.id, to: h.to.id, dmg: h.from.dmg });
  }
  for (const f of s.fighters) if (f.hp <= 0) s.fx.push({ k: 'death', id: f.id });
  s.fighters = s.fighters.filter((f) => f.hp > 0);

  const gaps = new Map(s.fighters.map((u) => [u, nearest(s, u).gap]));
  const order = [...s.fighters].sort((a, b) => a.side - b.side || (b.x - a.x) * dir(a.side) || a.id - b.id);
  for (const u of order) {
    const gap = gaps.get(u)!;
    // No base to push here, so ranged emotes hold back at most of their range.
    const stop = u.role === 'ranged' ? Math.round(u.range * 0.8) : u.range;
    if (gap <= stop) continue;
    let move = Math.min(u.speed, gap === Infinity ? u.speed : Math.ceil((gap - stop) / 2));
    for (const f of s.fighters) {
      if (f === u || f.side !== u.side || f.lane !== u.lane) continue;
      const g = (f.x - u.x) * dir(u.side);
      if (g > 0) move = Math.min(move, g - Math.round((u.width + f.width) / 2));
    }
    if (move > 0) u.x = Math.max(0, Math.min(VOD_LANE, u.x + move * dir(u.side)));
  }

  // A lane is decided once a side has nobody left in it, on the field or waiting.
  for (let l = 0; l < s.lanes; l++) {
    if (s.laneWinners[l] !== undefined) continue;
    const alive = ([0, 1] as const).map((side) => s.fighters.some((f) => f.side === side && f.lane === l) || s.waiting[side][l]!.length > 0);
    if (!alive[0] || !alive[1]) s.laneWinners[l] = alive[0] ? 0 : alive[1] ? 1 : null;
    else if (s.tick >= VOD_BATTLE_TICKS) {
      const [h0, h1] = [sideHp(s, 0, l), sideHp(s, 1, l)];
      s.laneWinners[l] = h0 > h1 ? 0 : h1 > h0 ? 1 : null;
    }
  }
  return s;
}

/** The round's result once every lane is decided: more lanes wins, then more HP left. */
export function battleResult(s: BattleState): Battle {
  const lw = s.laneWinners.map((w) => w ?? null);
  const won = [lw.filter((w) => w === 0).length, lw.filter((w) => w === 1).length];
  const hpLeft: [number, number] = [sideHp(s, 0), sideHp(s, 1)];
  let winner: 0 | 1 | null = won[0]! > won[1]! ? 0 : won[1]! > won[0]! ? 1 : null;
  if (winner === null && s.lanes > 1) winner = hpLeft[0] > hpLeft[1] ? 0 : hpLeft[1] > hpLeft[0] ? 1 : null;
  return { winner, laneWinners: lw, ticks: s.tick, hpLeft };
}

export const battleOver = (s: BattleState) => s.laneWinners.every((w) => w !== undefined);

/** Fights a whole battle at once (the server's check, and the CPU's). */
export function runBattle(a: Team, b: Team, lanes: Lanes): Battle {
  const s = newBattle(a, b, lanes);
  while (!battleOver(s)) battleStep(s);
  return battleResult(s);
}

/* ---------------------------------------------------------------- CPU lineups */

const CPU_NAMES = ['xQc chatter', 'Lurker', 'Mod in disguise', 'Gifted sub', 'Day-one viewer', 'Backseater', 'Clip farmer', 'Reddit lurker'];

/**
 * A lineup a CPU shopper would have after `round` shops, for when no saved lineup of
 * someone else fits. Same seed, same lineup.
 */
export function cpuTeam(seed: number, round: number, lanes: Lanes): { team: Team; name: string } {
  const run = newRun(seed, lanes);
  for (let r = 1; r <= round; r++) {
    cpuShop(run);
    if (r < round) { run.round += 1; run.gold = VOD_GOLD; restock(run); }
  }
  return { team: run.team, name: CPU_NAMES[seed % CPU_NAMES.length]! };
}

/** A greedy shopper: merge first, then fill, then upgrade the weakest slot; frontline melee and heavies, ranged behind. */
export function cpuShop(run: VodRun) {
  let guard = 40;
  while (run.gold > 0 && guard-- > 0) {
    if (run.gold >= BUY_COST) {
      const merge = run.shop.findIndex((o) => run.team.some((u) => u?.emote === o.emote && u.copies < MAX_COPIES));
      if (merge >= 0) {
        const o = run.shop[merge]!;
        vodApply(run, { t: 'buy', offer: merge, slot: run.team.findIndex((u) => u?.emote === o.emote) });
        continue;
      }
      const empty = run.team.findIndex((u) => !u);
      if (empty >= 0 && run.shop.length) {
        const best = bestOffer(run);
        vodApply(run, { t: 'buy', offer: best, slot: empty });
        continue;
      }
      if (run.item && run.team.some((u) => u && !u.item)) {
        vodApply(run, { t: 'buyItem', slot: strongest(run.team, true) });
        continue;
      }
      // Full: swap the weakest for a better offer from a later era.
      const weak = weakest(run.team);
      const best = run.shop.length ? bestOffer(run) : -1;
      if (best >= 0 && run.shop[best]!.era > run.team[weak]!.era && levelOf(run.team[weak]!.copies) === 1) {
        vodApply(run, { t: 'sell', slot: weak });
        vodApply(run, { t: 'buy', offer: best, slot: weak });
        continue;
      }
    }
    if (run.gold >= ROLL_COST) vodApply(run, { t: 'roll' });
    else break;
  }
  arrange(run);
}

const worth = (u: VodUnit) => ERA_POWER[u.era]! * (1 + PER_COPY * (u.copies - 1));
function bestOffer(run: VodRun) {
  let best = 0;
  run.shop.forEach((o, i) => { if (o.era > run.shop[best]!.era) best = i; });
  return best;
}
function weakest(team: Team) {
  let w = -1;
  team.forEach((u, i) => { if (u && (w < 0 || worth(u) < worth(team[w]!))) w = i; });
  return w;
}
function strongest(team: Team, bare = false) {
  let w = -1;
  team.forEach((u, i) => { if (u && (!bare || !u.item) && (w < 0 || worth(u) > worth(team[w]!))) w = i; });
  return w;
}

/** Tanks in front, ranged at the back; with three lanes, spread out. */
function arrange(run: VodRun) {
  const rank = { heavy: 0, melee: 1, ranged: 2 } as const;
  const units = run.team.filter((u): u is VodUnit => !!u).sort((a, b) => rank[roleOf(a.emote, a.era)] - rank[roleOf(b.emote, b.era)] || worth(b) - worth(a));
  const team: Team = Array(VOD_SLOTS).fill(null);
  if (run.lanes === 1) units.forEach((u, i) => { team[i] = u; });
  else {
    // Deal front-liners across the lanes first, then the back row.
    units.forEach((u, i) => { team[(i % 3) * 2 + Math.floor(i / 3)] = u; });
  }
  run.team = team;
}
