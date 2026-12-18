import { z } from 'zod';
import { nameText, RUN_FIRST, RUN_SECOND, seedName } from './run-names';
import { ARENAS, CARD_BGS, ENTRANCES, INKS, KOS, TAUNTS, WINS, type Looks } from './card';
import { variantsOf } from './roster';
import { HolidaySchema, type Holiday } from './schema';
import cpuGenome from './cpu-genome.json';
import cpuPlans from './cpu-plans.json';
import { PLAN_RULES, planLineup, planShop, type PGenome, type PlanId } from './vod-plans';
import { baseStats, isTough, ITEM_IDS, ITEMS, VOD_BY_NAME, VOD_ROSTER, vodDef, type ItemId, type VodTeam } from './vod-roster';

/**
 * VOD mode: the async one, turn-based like Super Auto Pets. Each round you shop for
 * emotes and line them up, then watch your line fight someone else's line from the
 * same round. Pure functions over JSON with a seeded RNG, so a battle replays the same
 * anywhere (the server can check results). Design and the owner's notes:
 * content/vod-abilities.md; each emote's ability text is in vod-roster.ts.
 */

export const VOD_GOLD = 10;
export const VOD_LIVES = 5;
export const VOD_WINS = 10;
export const VOD_SLOTS = 6;
export const BUY_COST = 3;
export const ITEM_COST = 2;
export const ROLL_COST = 1;
/** Copies of one emote merge up to this many: 1-2 is level 1, 3-5 level 2, 6 level 3. */
export const MAX_COPIES = 6;
/** The round each era opens in the shop. */
export const ERA_ROUND = [1, 3, 5, 7];
/**
 * The rules version. Bump it with every balance patch: saved lines only meet lines
 * from the same rules, and online runs started on older rules are left behind.
 */
export const VOD_RULES = 7;
/** No attack or health goes over this. */
export const STAT_CAP = 50;
/** A battle still going after this many turns goes to the side with more health left. */
export const MAX_TURNS = 60;
/** Chance a shop offer comes as one of the emote's holiday variants. */
const VARIANT_CHANCE = 0.3;

export const VodUnitSchema = z.object({
  emote: z.string().refine((e) => VOD_BY_NAME.has(e)),
  copies: z.number().int().min(1).max(MAX_COPIES),
  look: HolidaySchema.nullable(),
  item: z.enum(ITEM_IDS).nullable(),
  /** Stats gained for good in the shop, on top of the base and copies. */
  atk: z.number().int().min(0),
  hp: z.number().int().min(0),
  /** JARVIS: the emote whose ability it copied for the next battle. */
  copy: z.string().nullable(),
});
export type VodUnit = z.infer<typeof VodUnitSchema>;

/** A line: VOD_SLOTS slots, slot 0 at the front. */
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
  /** Take a slot's emote out and put it in at another slot, the ones between shifting one place toward where it was. Never merges. */
  z.object({ t: z.literal('insert'), from: slot, to: slot }),
  z.object({ t: z.literal('freeze'), offer }),
  z.object({ t: z.literal('freezeItem') }),
  /** Name the team: a word from each list in run-names.ts. Changes nothing in the game. */
  z.object({ t: z.literal('name'), a: z.number().int().min(0).max(RUN_FIRST.length - 1), b: z.number().int().min(0).max(RUN_SECOND.length - 1) }),
]);
export type VodAction = z.infer<typeof VodActionSchema>;

const OfferSchema = z.object({ emote: z.string().refine((e) => VOD_BY_NAME.has(e)), look: HolidaySchema.nullable(), frozen: z.boolean() });
export type Offer = z.infer<typeof OfferSchema>;
const RoundResultSchema = z.object({ round: z.number(), outcome: z.enum(['win', 'loss', 'draw']), opponent: z.string() });
export type RoundResult = z.infer<typeof RoundResultSchema>;

export const VodRunSchema = z.object({
  v: z.literal(2),
  seed: z.number(),
  /** PRNG state, kept in the run so a saved run carries on the same. */
  rng: z.number(),
  round: z.number().int().min(1),
  gold: z.number().int(),
  lives: z.number().int(),
  wins: z.number().int(),
  team: TeamSchema,
  shop: z.array(OfferSchema),
  item: z.object({ id: z.enum(ITEM_IDS), frozen: z.boolean() }).nullable(),
  /** Whether anything was sold this shop turn (LETHIMCOOK). */
  sold: z.boolean(),
  history: z.array(RoundResultSchema),
  over: z.enum(['won', 'lost']).nullable(),
  /** The team's name as word numbers (run-names.ts); none yet means the one the seed gives. */
  name: z.tuple([z.number().int(), z.number().int()]).optional(),
});
export type VodRun = z.infer<typeof VodRunSchema>;

/** mulberry32 over a state holder. */
function next(h: { rng: number }): number {
  h.rng = (h.rng + 0x6d2b79f5) >>> 0;
  let t = h.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pickOf = <T>(h: { rng: number }, list: T[]): T => list[Math.floor(next(h) * list.length)]!;

export const levelOf = (copies: number) => (copies >= 6 ? 3 : copies >= 3 ? 2 : 1);
const cap = (n: number) => Math.max(0, Math.min(STAT_CAP, n));

/** A line-up emote's attack and health right now. */
export function unitStats(u: VodUnit): { atk: number; hp: number } {
  const b = baseStats(u.emote);
  const extra = u.copies - 1;
  const g = u.emote === 'GIGACHAD' ? 2 : 1;
  return {
    atk: cap(b.atk + extra + u.atk + (u.item === 'BLADE' ? 4 * g : 0)),
    hp: Math.max(1, cap(b.hp + extra + u.hp + (u.item === 'ZoomerSippy' ? 5 * g : 0))),
  };
}

/* ---------------------------------------------------------------- the shop */

/** The highest era the shop sells in a round. */
export const topEra = (round: number) => ERA_ROUND.filter((r) => round >= r).length - 1;
const shopSize = (round: number) => (round >= 5 ? 5 : round >= 3 ? 4 : 3);

function rollOffer(run: VodRun, maxEra: number, minEra = 0): Offer {
  const def = pickOf(run, VOD_ROSTER.filter((x) => x.era >= minEra && x.era <= maxEra));
  const variants = variantsOf(def.emote);
  const look = variants.length && next(run) < VARIANT_CHANCE ? pickOf(run, variants) : null;
  return { emote: def.emote, look, frozen: false };
}

function restock(run: VodRun) {
  const kept = run.shop.filter((o) => o.frozen);
  const fresh: Offer[] = [];
  for (let i = kept.length; i < shopSize(run.round); i++) fresh.push(rollOffer(run, topEra(run.round)));
  run.shop = [...kept, ...fresh];
  if (!run.item?.frozen) run.item = { id: pickOf(run, ITEMS.filter((x) => x.era <= topEra(run.round))).id, frozen: false };
}

export function newRun(seed: number): VodRun {
  const run: VodRun = {
    v: 2, seed, rng: seed >>> 0, round: 1, gold: VOD_GOLD, lives: VOD_LIVES, wins: 0,
    team: Array(VOD_SLOTS).fill(null), shop: [], item: null, sold: false, history: [], over: null,
  };
  restock(run);
  return run;
}

/** Why an action can't be done, or null. */
export function vodRefusal(run: VodRun, a: VodAction): string | null {
  if (run.over) return 'The run is over.';
  switch (a.t) {
    case 'roll':
      return run.gold < ROLL_COST ? `Rolling costs ${ROLL_COST} gold.` : null;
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
      if (run.gold < ITEM_COST) return `Items cost ${ITEM_COST} gold.`;
      return run.team[a.slot] ? null : 'Give it to an emote.';
    case 'sell':
      return run.team[a.slot] ? null : 'Nothing to sell.';
    case 'move': {
      const from = run.team[a.from];
      const to = run.team[a.to];
      if (!from || a.from === a.to) return 'Nothing to move.';
      if (to && to.emote === from.emote && from.copies + to.copies > MAX_COPIES) return 'Too many copies to merge.';
      return null;
    }
    case 'insert':
      return run.team[a.from] && a.from !== a.to ? null : 'Nothing to move.';
    case 'freeze':
      return run.shop[a.offer] ? null : 'Nothing there.';
    case 'freezeItem':
      return run.item ? null : 'Nothing there.';
    case 'name':
      return RUN_FIRST[a.a] && RUN_SECOND[a.b] ? null : 'No such name.';
  }
}

/** The team's name, as words. */
export const runName = (run: VodRun) => nameText(run.name ?? seedName(run.seed));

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
      if (at) {
        if (o.look) at.look = o.look;
        addCopies(run, a.slot, 1);
      } else run.team[a.slot] = { emote: o.emote, copies: 1, look: o.look, item: null, atk: 0, hp: 0, copy: null };
      if (o.emote === 'FISHIES') cheer(run, a.slot);
      break;
    }
    case 'buyItem':
      run.gold -= ITEM_COST;
      run.team[a.slot]!.item = run.item!.id;
      run.item = null;
      break;
    case 'sell': {
      const u = run.team[a.slot]!;
      run.gold += levelOf(u.copies);
      run.team[a.slot] = null;
      run.sold = true;
      if (u.emote === 'GLIZZY') {
        const L = levelOf(u.copies);
        for (const f of run.team) if (f) { f.atk += L === 1 ? 0 : L - 1; f.hp += L === 3 ? 2 : 1; }
      }
      break;
    }
    case 'move': {
      const from = run.team[a.from]!;
      const to = run.team[a.to];
      if (to && to.emote === from.emote) {
        run.team[a.from] = null;
        to.look = from.look ?? to.look;
        to.item = to.item ?? from.item;
        to.atk = Math.max(to.atk, from.atk);
        to.hp = Math.max(to.hp, from.hp);
        addCopies(run, a.to, from.copies);
      } else {
        run.team[a.to] = from;
        run.team[a.from] = to ?? null;
      }
      break;
    }
    case 'insert': {
      const u = run.team.splice(a.from, 1)[0]!;
      run.team.splice(a.to, 0, u);
      break;
    }
    case 'freeze':
      run.shop[a.offer]!.frozen = !run.shop[a.offer]!.frozen;
      break;
    case 'freezeItem':
      run.item!.frozen = !run.item!.frozen;
      break;
    case 'name':
      run.name = [a.a, a.b];
      break;
  }
  return null;
}

/** Merging: reaching a new level puts an emote from the next era in the shop, as a reward. */
function addCopies(run: VodRun, at: number, n: number) {
  const u = run.team[at]!;
  const before = levelOf(u.copies);
  u.copies = Math.min(MAX_COPIES, u.copies + n);
  const after = levelOf(u.copies);
  if (after > before) {
    const era = Math.min(3, topEra(run.round) + 1);
    run.shop.push(rollOffer(run, era, era));
    // FISHIES cheer any friend's level-up, their own too.
    run.team.forEach((fish, fi) => { if (fish?.emote === 'FISHIES') cheer(run, fi); });
  }
}

/** FISHIES at `at`: two random friends +L/+(L+1) for good. Exported for the balance lab. */
export function cheer(run: VodRun, at: number) {
  const fish = run.team[at]!;
  const others = run.team.map((f, i) => (f && i !== at ? i : -1)).filter((i) => i >= 0);
  const g = levelOf(fish.copies) === 3 ? 2 : 1;
  for (let k = 0; k < 2 && others.length; k++) {
    const i = others.splice(Math.floor(next(run) * others.length), 1)[0]!;
    run.team[i]!.atk += g;
    run.team[i]!.hp += g;
  }
}

/** End of the shop turn: the abilities that act then, front to back. */
export function endTurn(run: VodRun) {
  const team = run.team;
  const yee = team.filter((u) => u && vodDef(u.emote).team === 'yee').length;
  team.forEach((u, i) => {
    if (!u) return;
    const L = levelOf(u.copies);
    switch (u.emote) {
      case 'Abathur':
        for (let k = 1; k <= L; k++) { const f = team[i - k]; if (f) { f.atk += 1; f.hp += 1; } }
        break;
      case 'YAM':
        { const k = yee - 1 >= 1 ? 2 : 1; u.atk += L * k; u.hp += L * k; }
        break;
      case 'LETHIMCOOK':
        if (!run.sold) { u.atk += L + 1; u.hp += L; }
        break;
      case 'JARVIS': {
        const ahead = team[i - 1];
        u.copy = ahead && ahead.emote !== 'JARVIS' ? ahead.emote : null;
        break;
      }
    }
  });
  // Christmas class: a random Christmas emote (with 4, every one) +1 health for good.
  const xmas = team.filter((u): u is VodUnit => !!u && u.look === 'christmas');
  if (xmas.length >= 4) for (const u of xmas) u.hp += 1;
  else if (xmas.length >= 2) pickOf(run, xmas).hp += 1;
}

/** Ends the shop: end-of-turn abilities, fight `them`, score the round and open the next shop. */
/** The seed of a round's battle (who acts first when both can, and other draws). */
export const battleSeed = (runSeed: number, round: number) => (runSeed ^ Math.imul(round, 2654435761)) >>> 0;

/**
 * How a round's battle is fought when it isn't the run's own: a tournament pair fights one
 * battle on one seed, the second player from the other side (`mirror`), and a tournament
 * run doesn't end at 10 wins (`endless`), only when the lives run out. A server-played round
 * deals the next shop from a fresh random state (`reseed`), so the shops after this one can't
 * be worked out from the run in advance.
 */
export type RoundOpts = { seed?: number; mirror?: boolean; endless?: boolean; reseed?: number };

export function finishRound(run: VodRun, them: Team, opponent: string, record = true, opts: RoundOpts = {}): { result: RoundResult; battle: BattleResult } {
  endTurn(run);
  const battle = runBattle(run.team, them, opts.seed ?? battleSeed(run.seed, run.round), record, opts.mirror);
  const result = scoreRound(run, battle.winner === 0 ? 'win' : battle.winner === 1 ? 'loss' : 'draw', opponent, opts.endless, opts.reseed);
  return { result, battle };
}

/** Counts a fought round (after endTurn) and opens the next shop. */
export function scoreRound(run: VodRun, outcome: RoundResult['outcome'], opponent: string, endless = false, reseed?: number): RoundResult {
  const result: RoundResult = { round: run.round, outcome, opponent };
  run.history.push(result);
  if (outcome === 'win') run.wins += 1;
  if (outcome === 'loss') run.lives -= 1;
  if (run.wins >= VOD_WINS && !endless) run.over = 'won';
  else if (run.lives <= 0) run.over = 'lost';
  run.round += 1;
  run.gold = VOD_GOLD;
  run.sold = false;
  if (reseed !== undefined) run.rng = reseed >>> 0;
  restock(run);
  return result;
}

/* ---------------------------------------------------------------- the battle */

/**
 * Duos: emotes that combine on destiny.gg (a `.emote.A + .emote.B` rule in its CSS, see
 * wiki/emote-rendering.md) get a bonus standing next to each other, in either order.
 * The card keeps it secret until the player has seen it in a battle.
 */
export const DUOS: { a: string; b: string; text: string }[] = [
  { a: 'PARDNER', b: 'YEEHAW', text: 'Pardners. Next to each other, both get +1/+1 at the start of battle.' },
  { a: 'TRUMPED', b: 'MALARKEY', text: "Debate night. Next to each other, they JAQ the enemy front at the start of battle." },
  { a: 'GIGACHAD', b: 'ChokeDank', text: 'Next to each other, GIGACHAD holds ChokeDank up. ChokeDank gets +2/+2, and its hits take twice as much attack off.' },
];
export const duoName = (d: (typeof DUOS)[number]) => `${d.a} and ${d.b}`;
export const duosOf = (emote: string) => DUOS.filter((d) => d.a === emote || d.b === emote);

export type Status = 'muted' | 'jaq' | 'sus' | 'cooked';
export const STATUS_TEXT: Record<Status, string> = {
  muted: 'Muted: its ability does nothing this battle',
  jaq: "JAQ'd: its attack and ability deal 2 less",
  sus: 'Sus: takes extra damage from every hit',
  cooked: 'Cooked: takes damage after every turn',
};

export type Fighter = {
  id: number;
  side: 0 | 1;
  emote: string;
  /** Whose ability it uses (JARVIS copies), or null for none. */
  ability: string | null;
  level: number;
  team: VodTeam;
  look: Holiday | null;
  item: ItemId | null;
  /** Chips the enemy front from behind every turn. */
  shoots: boolean;
  /** Drawn bigger: built to take hits (isTough). */
  big: boolean;
  atk: number;
  hp: number;
  maxHp: number;
  status: Status | null;
  statusN: number;
  /** Times each capped effect has gone off this battle. */
  used: Record<string, number>;
  ducks: number;
  skips: number;
  /** Chatting: fire the next ability again at this level, this many times. */
  repeat: { level: number; times: number } | null;
  /** ChokeDank held by GIGACHAD: its hits take twice the attack. */
  grip: boolean;
  /** Set once it faints, with who knocked it out. */
  gone: boolean;
  killer: Fighter | null;
};

/** What the screen shows of a fighter. */
export type FighterView = Pick<Fighter, 'id' | 'emote' | 'look' | 'item' | 'level' | 'atk' | 'hp' | 'status' | 'big'>;
export type Frame = {
  lines: [FighterView[], FighterView[]];
  /** What just happened, as a line of text. */
  note: string;
  /** Who acted (highlighted), and damage numbers to float; `from` is who dealt it, if anyone. */
  actor: number | null;
  hits: { id: number; dmg: number; from: number | null }[];
  clash: boolean;
  /** 0 during the start of battle, then the turn it happened in. */
  turn: number;
  /** The closing frame, with the outcome. */
  last?: boolean;
};
export type BattleResult = {
  winner: 0 | 1 | null;
  frames: Frame[];
  turns: number;
  hpLeft: [number, number];
  /** The duos that went off on each side (duoName). */
  duos: [string[], string[]];
};

/** Items that work twice: anything GIGACHAD holds, and Clap held by SOY (their destiny.gg pair). */
const GIGA = (f: Fighter) => (f.emote === 'GIGACHAD' || (f.emote === 'SOY' && f.item === 'Clap') ? 2 : 1);

class Battle {
  lines: [Fighter[], Fighter[]] = [[], []];
  frames: Frame[] = [];
  hits: { id: number; dmg: number; from: number | null }[] = [];
  hurtQ: { f: Fighter; source: Fighter | null }[] = [];
  rng: { rng: number };
  nextId = 1;
  turn = 0;
  duos: [string[], string[]] = [[], []];
  /** Which side acts first wherever both act at once, drawn by lot for each battle, so neither seat has an edge. */
  seats: [0 | 1, 0 | 1] = [0, 1];

  /** `record` false skips the frames, for simulations that only need the outcome. */
  constructor(a: Team, b: Team, seed: number, readonly record = true, readonly mirror = false) {
    this.rng = { rng: seed >>> 0 };
    ([a, b] as const).forEach((team, side) => {
      for (const u of team) if (u) this.lines[side]!.push(this.fighter(u, side as 0 | 1));
    });
  }

  fighter(u: VodUnit, side: 0 | 1): Fighter {
    const def = vodDef(u.emote);
    const st = unitStats(u);
    const level = levelOf(u.copies);
    const ability = u.emote === 'JARVIS' ? u.copy : u.emote;
    return {
      id: this.nextId++, side, emote: u.emote, ability, level, team: def.team, look: u.look, item: u.item, shoots: def.shoots, big: isTough(u.emote),
      atk: st.atk, hp: st.hp, maxHp: st.hp, status: null, statusN: 0, used: {},
      ducks: ability === 'DuckerZ' ? level : 0, skips: 0, repeat: null, grip: false, gone: false, killer: null,
    };
  }

  token(emote: string, side: 0 | 1, atk: number, hp: number, like?: Fighter): Fighter {
    const def = vodDef(emote);
    return {
      id: this.nextId++, side, emote, ability: emote, level: 1, team: def.team, look: like?.look ?? null, item: null, shoots: def.shoots, big: isTough(emote),
      atk: cap(atk), hp: cap(hp), maxHp: cap(hp), status: null, statusN: 0, used: {}, ducks: 0, skips: 0, repeat: null, grip: false, gone: false, killer: null,
    };
  }

  /* ---- helpers */
  alive = (f: Fighter | undefined | null): f is Fighter => !!f && !f.gone && f.hp > 0;
  foes = (f: Fighter) => this.lines[f.side === 0 ? 1 : 0].filter(this.alive);
  friends = (f: Fighter) => this.lines[f.side].filter((x) => x !== f && this.alive(x));
  line = (side: 0 | 1) => this.lines[side];
  ahead = (f: Fighter) => { const l = this.line(f.side); const i = l.indexOf(f); return i > 0 ? l[i - 1] : undefined; };
  behind = (f: Fighter) => { const l = this.line(f.side); const i = l.indexOf(f); return i >= 0 ? l[i + 1] : undefined; };
  behindAlive = (f: Fighter) => { const l = this.line(f.side); return l.slice(l.indexOf(f) + 1).find((x) => this.alive(x)); };
  /** Ability check: muted emotes have none. */
  has = (f: Fighter, name: string) => this.alive(f) && f.status !== 'muted' && f.ability === name;
  hasDead = (f: Fighter, name: string) => f.status !== 'muted' && f.ability === name;
  capped(f: Fighter, key: string, max: number) {
    const n = f.used[key] ?? 0;
    if (n >= max) return false;
    f.used[key] = n + 1;
    return true;
  }
  buff(f: Fighter | undefined, atk: number, hp: number) {
    if (!this.alive(f)) return;
    f.atk = cap(f.atk + atk);
    f.hp = cap(f.hp + hp);
    f.maxHp = cap(f.maxHp + hp);
  }
  setStatus(f: Fighter | undefined, s: Status, n = 0) {
    if (!this.alive(f)) return;
    f.status = s;
    f.statusN = n;
    if (s === 'muted') f.ducks = 0;
  }
  most(list: Fighter[], key: 'hp' | 'atk', least = false) {
    let best: Fighter | undefined;
    for (const f of list) if (!best || (least ? f[key] < best[key] : f[key] > best[key])) best = f;
    return best;
  }
  view(): [FighterView[], FighterView[]] {
    const v = (f: Fighter): FighterView => ({ id: f.id, emote: f.emote, look: f.look, item: f.item, level: f.level, atk: f.atk, hp: Math.max(0, f.hp), status: f.status, big: f.big });
    return [this.lines[0].filter((f) => !f.gone).map(v), this.lines[1].filter((f) => !f.gone).map(v)];
  }
  frame(note: string, actor: Fighter | null = null, clash = false, last = false) {
    if (!this.record) { this.hits = []; return; }
    // Say whose emote it was: "Their PARDNER shoots the last enemy."
    if (actor && note.startsWith(actor.emote)) note = `${actor.side === 0 ? 'Your' : 'Their'} ${note}`;
    // And whose the target was: "Their YEEHAW shoots your front", not "the enemy front".
    if (actor) {
      const o = actor.side === 0 ? 'their' : 'your';
      note = note.replace(/\bthe enemy front\b/g, `${o} front`).replace(/\bthe (last|biggest|weakest) enemy\b/g, `${o} $1 emote`);
    }
    this.frames.push({ lines: this.view(), note, actor: actor?.id ?? null, hits: this.hits, clash, turn: this.turn, ...(last ? { last } : {}) });
    this.hits = [];
  }

  /** Damage from `source` (an emote, or null). Returns what landed. */
  damage(target: Fighter | undefined, amount: number, source: Fighter | null): number {
    if (!this.alive(target)) return 0;
    let n = amount;
    if (source?.status === 'jaq') n -= 2;
    if (source && source.team && target.team && source.team !== target.team) n += 1;
    if (n <= 0) return 0;
    if (target.ducks > 0) { target.ducks -= 1; this.hits.push({ id: target.id, dmg: 0, from: source?.id ?? null }); return 0; }
    if (target.item === 'CheckEm' && this.capped(target, 'CheckEm', GIGA(target))) { this.hits.push({ id: target.id, dmg: 0, from: source?.id ?? null }); return 0; }
    if (target.status === 'sus') n += target.statusN;
    if (this.has(target, 'PepoTurtle')) n = Math.max(1, n - target.level);
    // TRUMPED won't concede: a knockout blow leaves it on 1 health, level times a battle.
    if (n >= target.hp && this.has(target, 'TRUMPED') && this.capped(target, 'TRUMPED', target.level)) {
      n = target.hp - 1;
      if (n <= 0) { this.hits.push({ id: target.id, dmg: 0, from: source?.id ?? null }); return 0; }
    }
    target.hp -= n;
    if (target.hp <= 0 && !target.killer) target.killer = source;
    this.hits.push({ id: target.id, dmg: n, from: source?.id ?? null });
    this.hurtQ.push({ f: target, source });
    return n;
  }

  /** Runs an ability, then again if Chatting asked for a repeat. */
  fire(f: Fighter, run: (L: number) => boolean | void) {
    if (run(f.level) === false) return;
    const r = f.repeat;
    if (r) {
      f.repeat = null;
      for (let i = 0; i < r.times; i++) run(r.level);
    }
  }

  /* ---- triggers */

  startOfBattle() {
    this.frame('The squads face off.');
    // Wherever both sides act at once, the side that goes first is drawn by lot for each battle.
    // `mirror` turns the lot over, so the same battle can be fought with the sides swapped.
    const first = (next(this.rng) < 0.5 ? 0 : 1) ^ (this.mirror ? 1 : 0);
    this.seats = [first, 1 - first] as [0 | 1, 0 | 1];
    this.classes();
    // Items that set things up, then abilities, front to back.
    const order = (): Fighter[] => {
      const out: Fighter[] = [];
      for (let i = 0; i < VOD_SLOTS; i++) for (const s of this.seats) { const f = this.lines[s][i]; if (f) out.push(f); }
      return out;
    };
    for (const f of order()) {
      if (!this.alive(f) || !f.item) continue;
      const g = GIGA(f);
      if (f.item === 'Chatting') {
        const target = this.ahead(f);
        if (this.alive(target)) target.repeat = { level: f.level, times: g };
        if (f.emote === 'SMASHit') f.repeat = { level: f.level, times: g };
      } else if (f.item === 'Clap') { this.buff(this.ahead(f), 2 * g, 2 * g); this.frame(`${f.emote}'s Clap: the friend ahead +${2 * g}/+${2 * g}.`, f); }
      else if (f.item === 'SoyPoint') { this.damage(this.foes(f)[0], 2 * g, f); this.frame(`${f.emote}'s SoyPoint hits the enemy front.`, f); }
    }
    for (const f of order()) {
      if (!this.alive(f) || f.status === 'muted' || !f.ability) continue;
      const before = this.hits.length;
      const did = this.sob(f);
      if (did) this.frame(did, f);
      else if (this.hits.length > before) this.frame('', f);
      this.settle();
    }
  }

  classes() {
    for (const side of this.seats) {
      const mine = this.lines[side];
      const them = this.lines[side === 0 ? 1 : 0];
      const notes: string[] = [];
      const yee = mine.filter((f) => f.team === 'yee');
      const pepe = mine.filter((f) => f.team === 'pepe');
      if (yee.length >= 4) { const extra = them.filter((f) => f.team === 'pepe').length; for (const f of yee) this.buff(f, 2 + extra, 2); notes.push('Yee'); }
      else if (yee.length >= 2) { for (const f of yee) this.buff(f, 1, 1); notes.push('Yee'); }
      if (pepe.length >= 6) { for (const f of pepe) this.buff(f, 3, 5); notes.push('Pepe'); }
      else if (pepe.length >= 4) { for (const f of pepe) this.buff(f, 2, 3); notes.push('Pepe'); }
      else if (pepe.length >= 2) { for (const f of pepe) this.buff(f, 0, 1); notes.push('Pepe'); }
      const pride = mine.filter((f) => f.look === 'pride');
      if (pride.length >= 4) { for (const f of pride) this.buff(f, 2, 3); notes.push('Pride'); }
      else if (pride.length >= 2) { for (const f of pride) this.buff(f, 2, 0); notes.push('Pride'); }
      for (const d of DUOS) {
        const i = mine.findIndex((f, k) => f.emote === d.a && [mine[k - 1], mine[k + 1]].some((x) => x?.emote === d.b));
        if (i < 0) continue;
        const a = mine[i]!;
        const b = [mine[i - 1], mine[i + 1]].find((x) => x?.emote === d.b)!;
        if (d.a === 'PARDNER') { this.buff(a, 1, 1); this.buff(b, 1, 1); }
        if (d.a === 'GIGACHAD') { b.grip = true; this.buff(b, 2, 2); }
        if (d.a === 'TRUMPED') this.setStatus(them.find(this.alive), 'jaq');
        notes.push(`${duoName(d)} duo`);
        this.duos[side].push(duoName(d));
      }
      if (notes.length) this.frame(`${side === 0 ? 'Your' : 'Their'} classes: ${notes.join(', ')}.`);
    }
  }

  /** Start-of-battle abilities. Returns a note when something happened. */
  sob(f: Fighter): string | null {
    let note: string | null = null;
    const foes = () => this.foes(f);
    this.fire(f, (L) => {
      switch (f.ability) {
        case 'Klappa': for (let i = 0; i < L + 1; i++) { const t = foes(); if (t.length) this.damage(pickOf(this.rng, t), 1, f); } note = `${f.emote} throws ${L + 1} mascots.`; break;
        case 'GameOfThrows': this.damage(this.most(foes(), 'hp'), 2 * L, f); note = `${f.emote} throws at the biggest enemy.`; break;
        case 'GODSTINY': for (const x of this.friends(f)) this.buff(x, 0, L); note = `${f.emote}: every friend +${L} health.`; break;
        case 'YEE': for (const x of this.friends(f)) if (x.team === 'yee') this.buff(x, L, L); note = `${f.emote}: Yee friends +${L}/+${L}.`; break;
        case 'YEEHAW': { const t = foes()[0]; if (t) this.damage(t, [2, 3, 4][L - 1]! * (t.team === 'pepe' ? 2 : 1), f); note = `${f.emote} shoots the enemy front.`; break; }
        case 'PARDNER': { const t = foes().at(-1); if (t) this.damage(t, L * (t.team === 'yee' ? 2 : 1), f); note = `${f.emote} shoots the last enemy.`; break; }
        case 'NAHH': for (const t of foes().slice(0, L)) this.setStatus(t, 'muted'); note = `${f.emote}: the enemy front is muted.`; break;
        case 'OBJECTION': { const t = this.most(foes(), 'atk'); if (t) t.atk = Math.max(0, t.atk - 3 * L); note = `${f.emote}! The strongest enemy −${3 * L} attack.`; break; }
        case 'SOY': {
          const n = this.friends(f).filter((x) => x.item).length;
          const k = GIGA(f);
          if (n) { this.buff(f, n * L * k, n * L * k); note = `${f.emote}: +${n * L * k}/+${n * L * k} for ${n} friend${n > 1 ? 's' : ''} with items.`; }
          break;
        }
        case 'GIGACHAD': this.buff(this.ahead(f), 2 * L, 2 * L); note = `${f.emote}: the friend ahead +${2 * L}/+${2 * L}.`; break;
        case 'MMMM': {
          const t = this.most(foes(), 'hp', true);
          if (t && t.hp <= 2 * L) { t.gone = true; note = `${f.emote} bans ${whose(t)}.`; }
          break;
        }
        case 'FeelsPeekMan': { const a = this.ahead(f); if (this.alive(a)) { f.atk = cap(Math.max(f.atk, a.atk + L)); f.hp = f.maxHp = cap(Math.max(f.hp, a.hp)); note = `${f.emote} copies ${a.emote}'s attack.`; } break; }
        case 'PEPE': for (const t of foes().slice(0, L)) this.setStatus(t, 'jaq'); note = `${f.emote} is just asking questions.`; break;
        case 'monkaGun': this.damage(this.most(foes(), 'hp', true), 2 * L, f); note = `${f.emote} fires at the weakest enemy.`; break;
        case 'CORNPOP': {
          const t = this.most(foes(), 'atk');
          if (t) { const l = this.line(t.side); l.splice(l.indexOf(t), 1); l.unshift(t); this.damage(t, 2 * L, f); note = `${f.emote} pulls ${whose(t)} to the front.`; }
          break;
        }
        case 'diNOWAY': {
          const yee = this.friends(f).filter((x) => x.team === 'yee').length;
          // Counts itself: never less than one.
          this.buff(f, (L + 1) * yee + 1, (L + 1) * yee + 1); note = `${f.emote}: no way.`;
          break;
        }
        case 'Susge': this.setStatus(this.most(foes(), 'hp'), 'sus', L === 3 ? 2 : 1); note = `${f.emote} finds the biggest enemy sus.`; break;
        case 'SCHIZO': for (let i = 0; i < L; i++) { const t = foes(); if (t.length) this.damage(pickOf(this.rng, t), Math.floor(f.atk / 3), f); } note = `${f.emote} lashes out.`; break;
        case 'SNIFFA': { const n = this.friends(f).filter((x) => x.look === 'halloween').length; if (n) { this.buff(f, n * (L + 1), n * L); note = `${f.emote} sniffs out ${n} Halloween friend${n > 1 ? 's' : ''}.`; } break; }
        case 'BLICKY': this.damage(foes().at(-1), [6, 9, 12][L - 1]!, f); note = `${f.emote} hits the last enemy.`; break;
        case 'Skip': { const t = foes()[0]; if (t) { t.skips += L; note = `${f.emote}: the enemy front skips ${L === 1 ? 'its first attack' : `${L} attacks`}.`; } break; }
        case 'GLIZZY': for (const x of this.friends(f)) this.buff(x, L, L); note = `${f.emote} shares snacks.`; break;
        case 'peepoHug': this.buff(this.ahead(f), 0, 2 * L); this.buff(this.behind(f), 0, 2 * L); note = `${f.emote} hugs its neighbours.`; break;
        default: return false;
      }
      return true;
    });
    return note;
  }

  /** Hurt triggers, then faints, until nothing more happens. */
  settle() {
    for (let guard = 0; guard < 200; guard++) {
      if (this.hurtQ.length) {
        const { f, source } = this.hurtQ.shift()!;
        this.onHurt(f, source);
        continue;
      }
      const dead = this.seats.flatMap((s) => this.lines[s].filter((f) => !f.gone && f.hp <= 0));
      if (!dead.length) break;
      for (const f of dead) this.onFaint(f);
      this.frame(upFirst(`${listOf(dead.map(whose))} fainted.`));
    }
    for (const s of [0, 1] as const) this.lines[s] = this.lines[s].filter((f) => !f.gone);
  }

  onHurt(f: Fighter, source: Fighter | null) {
    const L = f.level;
    // The emote behind f may be a DCOLON looking after it.
    const b = this.behind(f);
    if (b && this.has(b, 'DCOLON') && this.alive(f) && this.capped(b, 'DCOLON', 3)) this.fire(b, (lv) => { this.buff(f, 0, lv); });
    const can = (name: string) => this.hasDead(f, name);
    if (can('BOOMER') && this.capped(f, 'BOOMER', 3)) this.fire(f, (lv) => { this.buff(this.behindAlive(f), lv, 1); });
    if (can('REE') && this.capped(f, 'REE', Math.min(2, L))) {
      this.fire(f, (lv) => { for (const x of [...this.lines[0], ...this.lines[1]]) if (x !== f) this.damage(x, lv, f); });
      this.frame(`${f.emote}!`, f);
    }
    if (can('FeelsStrongMan') && this.alive(f) && this.capped(f, 'FeelsStrongMan', L)) this.fire(f, (lv) => { this.buff(f, 3 * lv, 0); });
    if (can('NAILS') && source && this.alive(source)) this.fire(f, (lv) => { this.damage(source, lv, f); });
    if (can('MALARKEY') && source && this.alive(source) && this.capped(f, 'MALARKEY', 3)) this.fire(f, (lv) => { source.atk = Math.max(0, source.atk - lv); });
    if (can('monkaGun') && this.alive(f) && this.capped(f, 'run', 1)) {
      const l = this.line(f.side);
      l.splice(l.indexOf(f), 1);
      l.push(f);
      this.frame(`${f.emote} runs to the back.`, f);
    }
    if (can('TeddYEE') && this.capped(f, 'TeddYEE', 2)) this.fire(f, (lv) => { for (const x of this.friends(f)) if (x.team === 'yee') this.buff(x, lv, lv); });
    if (can('omgBruh') && this.capped(f, 'omgBruh', 5)) this.fire(f, (lv) => { this.buff(this.behindAlive(f), lv + 1, 1); });
    if (can('wcat') && this.alive(f) && this.capped(f, 'wcat', 3)) this.fire(f, (lv) => { this.buff(f, [2, 3, 4][lv - 1]!, 0); });
  }

  onFaint(f: Fighter) {
    const side = f.side;
    const l = this.line(side);
    const at = l.indexOf(f);
    const behindOf = () => l.slice(at + 1).find((x) => this.alive(x));
    const can = (name: string) => this.hasDead(f, name);
    if (can('GRUG')) this.fire(f, (lv) => { this.buff(behindOf(), 2 * lv, 2 * lv); });
    if (can('BINGQILIN')) this.fire(f, (lv) => { this.buff(behindOf(), 0, 3 * lv); });
    if (can('temmieDank')) this.fire(f, (lv) => { const k = lv === 3 ? 2 / 3 : 1 / 3; this.buff(behindOf(), Math.floor(f.atk * k), Math.floor(f.maxHp * k)); });
    if (can('Cooked')) this.fire(f, (lv) => { for (const x of this.foes(f).slice(0, 2 * lv)) this.setStatus(x, 'cooked', 1); });
    if (f.look === 'halloween') {
      const n = l.filter((x) => x.look === 'halloween').length;
      if (n >= 2) this.damage(this.foes(f)[0], n >= 4 ? 2 : 1, null);
    }
    f.gone = true;
    // Comebacks and summons take the fainted one's place.
    const summon = (x: Fighter) => {
      if (l.filter((y) => !y.gone).length >= VOD_SLOTS) return;
      l.splice(l.indexOf(f) + 1, 0, x);
      for (const r of l) if (r !== x && this.has(r, 'RaveDoge') && this.capped(r, 'RaveDoge', 4)) this.fire(r, (lv) => { this.buff(x, lv, lv); });
    };
    if (can('guh')) this.fire(f, (lv) => { summon(this.token('smolguh', side, lv, lv, f)); });
    if (can('smolguh') && !f.used.back) { const t = this.token('smolguh', side, f.level, f.level, f); t.used.back = 1; summon(t); }
    else if (f.item === 'ApeHands') { const g = GIGA(f); const t = this.token(f.emote, side, g, g, f); t.ability = null; t.level = f.level; summon(t); }
    // Knockouts.
    const k = f.killer;
    if (k && k.side !== side) {
      const kl = k.level;
      if (this.hasDead(k, 'SMASHit') && this.capped(k, 'SMASHit', kl)) this.fire(k, () => { this.damage(this.foes(k).find((x) => x !== f), k.atk, k); });
      if (this.hasDead(k, 'BONK')) this.fire(k, (lv) => { const t = this.foes(k).find((x) => x !== f); if (t) t.atk = Math.max(0, t.atk - [2, 3, 4][lv - 1]!); });
      for (const c of this.lines[k.side]) {
        if (c !== k && this.has(c, 'OMEGALUL') && this.capped(c, 'OMEGALUL', 3)) this.fire(c, (lv) => { this.buff(c, lv + 1, lv + 1); });
        if (this.has(c, 'CINEMA') && this.capped(c, 'CINEMA', 3)) this.fire(c, (lv) => { for (const x of this.lines[k.side]) this.buff(x, 1, lv === 3 ? 1 : 0); });
      }
    }
    // Friends and enemies reacting.
    for (const x of l) {
      if (x === f) continue;
      if (this.has(x, 'GAGAGA') && this.capped(x, 'GAGAGA', 4)) this.fire(x, (lv) => { this.buff(x, [2, 3, 4][lv - 1]!, 0); });
      if (this.has(x, 'Smadge') && this.capped(x, 'Smadge', 3)) this.fire(x, (lv) => { this.buff(x, lv, lv); });
    }
    for (const x of this.lines[side === 0 ? 1 : 0]) {
      if (this.has(x, 'PepeLaugh') && this.capped(x, 'PepeLaugh', 3)) this.fire(x, (lv) => { this.buff(x, lv, 0); });
      if (this.has(x, 'KYEK') && this.capped(x, 'KYEK', 3)) this.fire(x, (lv) => { for (const y of this.lines[x.side]) this.buff(y, (lv === 3 ? 2 : 1) + (y.team === 'yee' ? 1 : 0), 0); });
      if (f.team === 'pepe' && this.has(x, 'YeeLaugh') && this.capped(x, 'YeeLaugh', 3)) this.fire(x, (lv) => { for (const y of this.lines[x.side]) if (y.team === 'yee') this.buff(y, lv, lv); });
    }
  }

  /** One turn: before-attack effects, the clash, shooters' chip, end of turn. */
  turnStep() {
    this.turn += 1;
    const fronts = [this.lines[0][0], this.lines[1][0]] as [Fighter, Fighter];
    for (const f of fronts) {
      if (this.has(f, 'SWEATSTINY') && this.capped(f, 'SWEATSTINY', 4)) this.fire(f, (lv) => { this.buff(f, lv === 1 ? 1 : 2, lv === 3 ? 2 : 1); });
      if (f.item === 'RapThis' && this.capped(f, 'RapThis', 3 * GIGA(f))) this.buff(f, 1, 1);
    }
    const attacks = fronts.map((f) => {
      if (f.skips > 0) { f.skips -= 1; return false; }
      return true;
    });
    // Friend ahead attacks.
    this.seats.forEach((s) => {
      const n = this.lines[s][1];
      if (attacks[s] && n && this.has(n, 'NODDERS')) this.fire(n, (lv) => { this.buff(n, lv, lv); });
    });
    const [a, b] = fronts;
    const dmg = [attacks[0] ? a.atk : 0, attacks[1] ? b.atk : 0];
    const pairs = this.seats.map((s) => (s === 0 ? [a, b, dmg[0]] : [b, a, dmg[1]])) as [Fighter, Fighter, number][];
    for (const [f, t, hit] of pairs) if (hit) this.damage(t, hit, f);
    // On-hit effects.
    for (const [f, t, hit] of pairs) {
      if (!hit) continue;
      if (this.hasDead(f, 'PepoPunch')) this.damage(this.lines[t.side].filter((x) => x !== t && this.alive(x))[0], f.level, f);
      if (this.hasDead(f, 'ChokeDank')) t.atk = Math.max(0, t.atk - (f.level + 2) * (t.team === 'yee' ? 2 : 1) * (f.grip ? 2 : 1));
    }
    // Shooters behind the front chip the enemy front.
    for (const s of this.seats) {
      for (const f of this.lines[s].slice(1)) if (f.shoots && this.alive(f)) this.damage(this.foes(f)[0], 1, f);
    }
    this.frame('', null, true);
    this.settle();
    // End of turn.
    let any = false;
    for (const s of this.seats) {
      for (const f of this.lines[s]) {
        if (f.status === 'cooked' && this.alive(f)) { this.damage(f, f.statusN, null); any = true; }
        if (f.item === 'TeaTime' && this.alive(f) && f.hp < f.maxHp) { f.hp = Math.min(f.maxHp, f.hp + 5 * GIGA(f)); any = true; }
      }
    }
    if (any) { this.frame('End of turn.'); this.settle(); }
  }

  run(): BattleResult {
    this.startOfBattle();
    while (this.lines[0].length && this.lines[1].length && this.turn < MAX_TURNS) this.turnStep();
    const hpLeft: [number, number] = [0, 1].map((s) => this.lines[s]!.reduce((n, f) => n + Math.max(0, f.hp), 0)) as [number, number];
    let winner: 0 | 1 | null;
    if (this.lines[0].length && !this.lines[1].length) winner = 0;
    else if (this.lines[1].length && !this.lines[0].length) winner = 1;
    else if (!this.lines[0].length) winner = null;
    else winner = hpLeft[0] > hpLeft[1] ? 0 : hpLeft[1] > hpLeft[0] ? 1 : null;
    this.frame(winner === 0 ? 'You win the round.' : winner === 1 ? 'They win the round.' : 'A draw.', null, false, true);
    return { winner, frames: this.frames, turns: this.turn, hpLeft, duos: this.duos };
  }
}

/** Fights a whole battle. Side 0 is `a`. Same teams and seed, same battle. `record` false skips the frames. */
export function runBattle(a: Team, b: Team, seed: number, record = true, mirror = false): BattleResult {
  return new Battle(structuredClone(a), structuredClone(b), seed, record, mirror).run();
}

/* ---------------------------------------------------------------- CPU lines */

/** Mixes the run's seed and round into the seed of that round's CPU opponent. */
export const opponentSeed = (run: VodRun) => (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.round * 7919) >>> 0;

/**
 * Who you fight. A real player's comes from their destiny.gg profile and links to it;
 * a CPU's is made up here, has no link, and its name can't be a destiny.gg name
 * (those have no spaces), so it never points at a real chatter.
 */
export type VodProfile = {
  name: string;
  /** destiny.gg/u/<name> for a real player, null for a CPU. */
  url: string | null;
  /** The emote shown as their picture. */
  photo: string;
  tier: string | null;
  since: string | null;
  bio: string | null;
  /** Sub team as destiny.gg shows it, e.g. "Team PEPE". */
  team: string | null;
  /** The hand-drawn signature: its box and stroke paths, nothing else. */
  signature: { viewBox: string; paths: string[] } | null;
  cpu: boolean;
  /** A CPU's line after the battle: when it won, and when it lost. Players have none. */
  taunt?: { win: string; lose: string };
  /** A CPU's way of playing, in a few words ("Yee stacker"). Players have none. */
  style?: string;
  /** The team name of the run this line came from (run-names.ts). */
  runName?: string;
  /** The background the player picked for their card (CARD_BGS in card.ts). */
  bg?: string;
  /** How their side of the battle looks (card.ts): arena, entrance, knockouts, ink, win mark, lineup taunt. */
  looks?: Looks;
};

/** How each CPU personality plays, shown on its card. */
const PLAN_STYLE: Record<PlanId, string> = {
  meta: 'plays the meta', yee: 'Yee stacker', pepe: 'Pepe stacker', holiday: 'holiday squads',
  items: 'item hoarder', merge: 'rolls for copies', economy: 'slow builder', tall: 'one big tank',
};

/** CPU opponents: each a made-up chatter with a way of playing (a plan the lab evolved, vod-plans.ts). */
const CPU_PROFILES: (Omit<VodProfile, 'url' | 'signature' | 'cpu' | 'team' | 'style'> & { plan: PlanId })[] = [
  { plan: 'items', name: 'Gifted sub', photo: 'POGGERS', tier: 'Tier 1', since: '2026', bio: 'Someone gifted me this. Still not sure what the game is.', taunt: { win: 'gg? is that how you say it', lose: 'wait, I was supposed to buy things?' } },
  { plan: 'tall', name: 'Day-one viewer', photo: 'GRUG', tier: 'Tier 4', since: '2014', bio: 'I was here when it was StarCraft. Things were better then.', taunt: { win: 'Back in my day squads were this simple.', lose: 'The game has changed. Not for the better.' } },
  { plan: 'merge', name: 'Backseat gamer', photo: 'Susge', tier: 'Tier 2', since: '2019', bio: 'You should have rolled. Trust me.', taunt: { win: 'Told you. Should have rolled.', lose: 'Lag. Obviously lag.' } },
  { plan: 'holiday', name: 'Clip farmer', photo: 'CINEMA', tier: 'Tier 1', since: '2021', bio: 'Already clipped your loss.', taunt: { win: 'Clipped. Posting it now.', lose: 'Nobody saw that, right?' } },
  { plan: 'meta', name: 'Reddit lurker', photo: 'Stare', tier: null, since: '2017', bio: 'Read about this game in a thread. Never posted.', taunt: { win: '...', lose: '...' } },
  { plan: 'meta', name: 'Mod in disguise', photo: 'BONK', tier: 'Tier 3', since: '2016', bio: 'Just a regular chatter. Nothing to see here.', taunt: { win: 'Totally normal chatter win.', lose: 'Careful, I could ban you for that.' } },
  { plan: 'tall', name: 'Debate bro', photo: 'OBJECTION', tier: 'Tier 2', since: '2020', bio: 'Source? Then we can talk about your front line.', taunt: { win: 'Debunked.', lose: 'You just got lucky on the sources.' } },
  { plan: 'merge', name: 'Emote spammer', photo: 'Clap', tier: 'Tier 1', since: '2022', bio: 'Clap Clap Clap', taunt: { win: 'Clap Clap Clap', lose: 'NOTMYTEMPO' } },
  { plan: 'economy', name: 'Copium dealer', photo: 'COPIUM', tier: 'Tier 2', since: '2018', bio: 'This is my comeback run. For real this time.', taunt: { win: 'Told you this was the comeback run.', lose: 'Next run is the comeback run. For real.' } },
  { plan: 'holiday', name: 'Late-night lurker', photo: 'Sippy', tier: null, since: '2023', bio: 'Only here for the 4 am streams.', taunt: { win: 'gn', lose: 'too tired for this' } },
  { plan: 'yee', name: 'Yee loyalist', photo: 'YEE', tier: 'Tier 2', since: '2015', bio: 'Yee or nothing. The frogs know what they did.', taunt: { win: 'YEE wins again. As foretold.', lose: 'This changes nothing. Still YEE.' } },
  { plan: 'pepe', name: 'Pepe loyalist', photo: 'PEPE', tier: 'Tier 3', since: '2016', bio: 'Every squad I make is a Pepe squad.', taunt: { win: 'The frogs remember.', lose: 'One day the Pepes will be stronger. One day.' } },
];

/** A shaky hand-written line, the same for the same seed. */
function cpuSignature(seed: number): VodProfile['signature'] {
  let r = seed >>> 0;
  const rnd = () => { r = (Math.imul(r ^ (r >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return r / 0x100000000; };
  let x = 12 + rnd() * 10;
  let d = `M${x.toFixed(1)} ${(30 + rnd() * 10).toFixed(1)}`;
  while (x < 180) {
    const nx = x + 12 + rnd() * 18;
    d += ` Q${((x + nx) / 2).toFixed(1)} ${(6 + rnd() * 48).toFixed(1)} ${nx.toFixed(1)} ${(22 + rnd() * 20).toFixed(1)}`;
    x = nx;
  }
  const under = `M${(20 + rnd() * 30).toFixed(1)} 50 L${(120 + rnd() * 50).toFixed(1)} ${(46 + rnd() * 6).toFixed(1)}`;
  return { viewBox: '0 0 200 60', paths: [d, under] };
}

/** The made-up profile of the CPU a seed gives. */
export function cpuProfile(seed: number): VodProfile {
  const { plan, ...p } = CPU_PROFILES[seed % CPU_PROFILES.length]!;
  const team = plan === 'yee' ? 'Team YEE' : plan === 'pepe' ? 'Team PEPE' : seed % 3 === 0 ? 'Team YEE' : seed % 3 === 1 ? 'Team PEPE' : null;
  // CPUs dress up too, from everything but the pieces only first places and tournaments give.
  const pick = <T extends string>(list: readonly T[], k: number) => {
    const open = list.filter((x) => x !== 'gold' && x !== 'podium' && x !== 'trophy');
    return open[(Math.imul(seed ^ (k * 0x9e3779b1), 0x85ebca6b) >>> 7) % open.length]!;
  };
  const bg = pick(CARD_BGS, 1);
  const looks: Looks = {
    arena: pick(ARENAS, 2), entrance: pick(ENTRANCES, 3), ko: pick(KOS, 4), ink: pick(INKS, 5), win: pick(WINS, 6),
    taunt: seed % 4 === 0 ? null : pick(TAUNTS, 7),
  };
  return { ...p, url: null, team, signature: cpuSignature(seed), cpu: true, style: PLAN_STYLE[plan], runName: nameText(seedName(seed)), bg, looks };
}

/** The genomes the lab evolved for each plan (`npm run lab -- --save-cpu`). */
const PLAN_GENOMES = cpuPlans as Partial<Record<PlanId, PGenome>>;

/**
 * A line a CPU shopper would have after `round` shops, for when no saved line of
 * someone else fits. Same seed, same line.
 */
/** Rounds whose CPU opponents shop with one emote's gold less. */
export const CPU_EASY_ROUNDS = 3;

export function cpuTeam(seed: number, round: number): { team: Team; name: string; profile: VodProfile } {
  const plan = CPU_PROFILES[seed % CPU_PROFILES.length]!.plan;
  // The first rounds' CPUs shop the plain way (plans freeze and pick sharper); a plan shows from round 4.
  const g = round > CPU_EASY_ROUNDS ? PLAN_GENOMES[plan] : undefined;
  const run = newRun(seed);
  for (let r = 1; r <= round; r++) {
    // The first rounds' CPUs are easier: one emote fewer in the round you meet them.
    if (r === round && round <= CPU_EASY_ROUNDS) run.gold -= BUY_COST;
    // Each CPU plays its personality's plan; without an evolved genome, the plain CPU shopper.
    if (g) { planShop(run, g, PLAN_RULES[plan]); planLineup(run, g, PLAN_RULES[plan]); } else cpuShop(run);
    if (r < round) { endTurn(run); run.round += 1; run.gold = VOD_GOLD; run.sold = false; restock(run); }
  }
  const profile = cpuProfile(seed);
  return { team: run.team, name: profile.name, profile };
}

/**
 * How a bot shops and lines up: how much it wants each emote and item, where it puts
 * each emote (lower is nearer the front), and when it merges, keeps, rolls. The CPU
 * plays the best genome the balance lab evolved (cpu-genome.json, `npm run lab -- --save-cpu`),
 * so CPU lines look like what players build.
 */
export type Genome = {
  val: Record<string, number>;
  pos: Record<string, number>;
  item: Record<string, number>;
  /** Extra want for a copy that merges. */
  merge: number;
  /** Extra want per level for keeping what it has, against selling. */
  keep: number;
  /** Extra want for giving an item to GIGACHAD. */
  giga: number;
  /** Below this it rolls instead of buying. */
  bar: number;
};
export const CPU_GENOME: Genome = cpuGenome;

const want = (g: Genome, e: string) => g.val[e] ?? vodDef(e).era * 1.5;
const unitWant = (g: Genome, u: VodUnit) => want(g, u.emote) + g.keep * (levelOf(u.copies) - 1) + (u.item ? 0.5 : 0);

/** Spend the turn's gold by a genome's wants: the best of buy, merge, swap or item, else roll. */
export function botShop(run: VodRun, g: Genome) {
  const itemWant = (id: ItemId) => g.item[id] ?? 1;
  for (let guard = 0; guard < 40 && run.gold > 0; guard++) {
    let best: { score: number; act: () => void } | null = null;
    const offer = (score: number, act: () => void) => { if (!best || score > best.score) best = { score, act }; };
    if (run.gold >= BUY_COST) {
      run.shop.forEach((o, i) => {
        const v = want(g, o.emote);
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
        const w = want(g, u.emote) + (u.emote === 'GIGACHAD' ? g.giga : 0) - (u.item ? itemWant(u.item) + 2 : 0);
        if (w > hw) { hw = w; holder = k; }
      });
      if (holder >= 0) {
        const held = run.team[holder]!.item;
        offer(itemWant(id) - (held ? itemWant(held) : 0), () => vodApply(run, { t: 'buyItem', slot: holder }));
      }
    }
    const pick = best as { score: number; act: () => void } | null;
    if (pick && pick.score > g.bar) { pick.act(); continue; }
    if (run.gold >= ROLL_COST) vodApply(run, { t: 'roll' });
    else break;
  }
}

/** Lines up by a genome's places, front first. */
export function arrangeBy(run: VodRun, g: Genome) {
  const units = run.team.filter((u): u is VodUnit => !!u).sort((a, b) => (g.pos[a.emote] ?? 1) - (g.pos[b.emote] ?? 1));
  run.team = [...units, ...Array(VOD_SLOTS - units.length).fill(null)];
}

/** The CPU's shop turn. */
export function cpuShop(run: VodRun) {
  botShop(run, CPU_GENOME);
  arrangeBy(run, CPU_GENOME);
}

/** "your YAM" or "their YAM", for the battle's notes. */
function whose(f: { side: 0 | 1; emote: string }) {
  return `${f.side === 0 ? 'your' : 'their'} ${f.emote}`;
}

/** "a", "a and b", "a, b and c". */
function listOf(xs: string[]) {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}

function upFirst(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
