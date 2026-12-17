import {
  AGES, BASE_FRONT, DRAFT_TICKS_LOCAL, LOADOUT_SIZE, defaultLoadout, CRUMBLE_AT, CRUMBLE_EVERY, HOLIDAYS, LANE, MAX_QUEUE, OVERTIME_AT, OVERTIME_STEP_PCT, TICK_HZ, SLOT_COST, SPECIALS, START_GOLD, TRICKLE_EVERY, TURRETS, UNITS,
  type UnitDef,
} from './roster';
import type { Command, GameState, Player, PlayerIndex, Unit } from './schema';

/**
 * The whole game is this pure step function over plain JSON state, so the browser
 * (vs CPU), the server (online) and the balance script run the same rules.
 */

function newPlayer(): Player {
  return {
    gold: START_GOLD,
    xp: 0,
    age: 0,
    baseHp: AGES[0]!.baseHp,
    baseMaxHp: AGES[0]!.baseHp,
    loadout: defaultLoadout(0),
    queue: [],
    trainLeft: 0,
    turrets: [null, null, null],
    slots: 1,
    upgrades: { christmas: 0, halloween: 0, pride: 0 },
    look: null,
    specialCd: 0,
    specialPulses: 0,
    specialNext: 0,
    stats: { kills: 0, spent: 0, damage: 0 },
  };
}

/** A new game, opening on the pause to pick the first era's loadouts. */
export function newGame(opts: { draftTicks?: number } = {}): GameState {
  const draftTicks = opts.draftTicks ?? DRAFT_TICKS_LOCAL;
  return {
    tick: 0, nextId: 1, players: [newPlayer(), newPlayer()], units: [], winner: null, fx: [],
    draft: { left: draftTicks, waiting: [0, 1], cause: null }, draftTicks,
  };
}

export const dirOf = (p: PlayerIndex) => (p === 0 ? 1 : -1);
export const other = (p: PlayerIndex): PlayerIndex => (p === 0 ? 1 : 0);
export const unitDef = (u: { age: number; kind: number }): UnitDef => UNITS[u.age]![u.kind]!;

export function maxHpOf(p: Player, def: UnitDef) {
  return Math.round(def.hp * (100 + 12 * p.upgrades.christmas) / 100);
}
/** Extra damage in percent once overtime starts: +OVERTIME_STEP_PCT for every minute past it. */
export function overtimePct(tick: number) {
  return tick < OVERTIME_AT ? 0 : OVERTIME_STEP_PCT * (1 + Math.floor((tick - OVERTIME_AT) / (TICK_HZ * 60)));
}
const dmgOf = (p: Player, def: UnitDef, tick: number) =>
  Math.round(def.dmg * (100 + 12 * p.upgrades.halloween) / 100 * (100 + overtimePct(tick)) / 100);
const speedOf = (p: Player, def: UnitDef) => Math.round(def.speed * (100 + 8 * p.upgrades.pride) / 100);
const cdOf = (p: Player, def: UnitDef) => Math.max(6, Math.round(def.cd * 100 / (100 + 8 * p.upgrades.pride)));

export function trainTicks(item: { age: number; kind: number }) {
  return unitDef(item).train;
}

export type Refusal = string;

/** Checks a command without applying it: returns why it can't be done, or null. */
export function refusal(state: GameState, who: PlayerIndex, cmd: Command): Refusal | null {
  const p = state.players[who];
  if (state.winner !== null) return 'The game is over.';
  const pausable = cmd.t === 'loadout' || cmd.t === 'ready';
  if (state.draft && !pausable) return 'Paused between eras.';
  if (!state.draft && pausable) return 'Loadouts are picked between eras.';
  switch (cmd.t) {
    case 'loadout': {
      const n = UNITS[p.age]!.length;
      if (cmd.kinds.length !== LOADOUT_SIZE || cmd.kinds.some((k) => k < 0 || k >= n)) return 'Not emotes of this era.';
      if (new Set(cmd.kinds).size !== cmd.kinds.length) return 'Pick different emotes.';
      return state.draft!.waiting.includes(who) ? null : 'Already ready.';
    }
    case 'ready':
      return state.draft!.waiting.includes(who) ? null : 'Already ready.';
    case 'train': {
      const def = UNITS[p.age]![p.loadout[cmd.unit]!]!;
      if (p.queue.length >= MAX_QUEUE) return 'The queue is full.';
      if (p.gold < def.cost) return `${def.emote} costs ${def.cost} gold.`;
      return null;
    }
    case 'cancel':
      return p.queue.length ? null : 'Nothing is training.';
    case 'ageUp': {
      const need = AGES[p.age]!.xpToNext;
      if (need === null) return 'Already in the last age.';
      if (p.xp < need) return `Needs ${need} XP.`;
      return null;
    }
    case 'turret': {
      if (cmd.slot >= p.slots) return 'Buy that slot first.';
      if (p.turrets[cmd.slot]) return 'That slot has a turret.';
      const t = TURRETS[p.age]!;
      if (p.gold < t.cost) return `${t.emote} costs ${t.cost} gold.`;
      return null;
    }
    case 'sellTurret':
      return p.turrets[cmd.slot] ? null : 'No turret there.';
    case 'slot': {
      if (p.slots >= 3) return 'All slots bought.';
      const cost = SLOT_COST[p.slots]!;
      if (p.gold < cost) return `The slot costs ${cost} gold.`;
      return null;
    }
    case 'upgrade': {
      const h = HOLIDAYS.find((x) => x.id === cmd.holiday)!;
      const level = p.upgrades[cmd.holiday];
      if (level >= h.costs.length) return `${h.name} is maxed.`;
      if (p.gold < h.costs[level]!) return `${h.name} ${level + 1} costs ${h.costs[level]} gold.`;
      return null;
    }
    case 'special':
      return p.specialCd > 0 ? 'Not ready yet.' : null;
  }
}

export function apply(state: GameState, who: PlayerIndex, cmd: Command): Refusal | null {
  const why = refusal(state, who, cmd);
  if (why) return why;
  const p = state.players[who];
  const spend = (n: number) => { p.gold -= n; p.stats.spent += n; };
  switch (cmd.t) {
    case 'loadout':
      p.loadout = [...cmd.kinds];
      break;
    case 'ready':
      state.draft!.waiting = state.draft!.waiting.filter((w) => w !== who);
      break;
    case 'train': {
      const kind = p.loadout[cmd.unit]!;
      const def = UNITS[p.age]![kind]!;
      spend(def.cost);
      if (p.queue.length === 0) p.trainLeft = def.train;
      p.queue.push({ age: p.age, kind });
      break;
    }
    case 'cancel': {
      const last = p.queue.pop()!;
      p.gold += unitDef(last).cost;
      p.stats.spent -= unitDef(last).cost;
      if (p.queue.length === 0) p.trainLeft = 0;
      break;
    }
    case 'ageUp': {
      p.age += 1;
      const max = AGES[p.age]!.baseHp;
      p.baseHp += max - p.baseMaxHp;
      p.baseMaxHp = max;
      p.loadout = defaultLoadout(p.age);
      // step() opens the pause between eras once the tick's commands are all in.
      state.fx.push({ k: 'ageUp', owner: who, age: p.age });
      break;
    }
    case 'turret': {
      const t = TURRETS[p.age]!;
      spend(t.cost);
      p.turrets[cmd.slot] = { age: p.age, cd: 0 };
      break;
    }
    case 'sellTurret': {
      const t = p.turrets[cmd.slot]!;
      p.gold += Math.floor(TURRETS[t.age]!.cost / 2);
      p.turrets[cmd.slot] = null;
      break;
    }
    case 'slot':
      spend(SLOT_COST[p.slots]!);
      p.slots += 1;
      break;
    case 'upgrade': {
      const h = HOLIDAYS.find((x) => x.id === cmd.holiday)!;
      spend(h.costs[p.upgrades[cmd.holiday]]!);
      p.upgrades[cmd.holiday] += 1;
      p.look = cmd.holiday;
      if (cmd.holiday === 'christmas') {
        for (const u of state.units) {
          if (u.owner !== who) continue;
          const max = maxHpOf(p, unitDef(u));
          u.hp += max - u.maxHp;
          u.maxHp = max;
        }
      }
      break;
    }
    case 'special': {
      const s = SPECIALS[p.age]!;
      p.specialCd = s.cooldown;
      p.specialPulses = s.pulses;
      p.specialNext = 20;
      state.fx.push({ k: 'special', owner: who, age: p.age });
      break;
    }
  }
  return null;
}

function hurtBase(state: GameState, victim: PlayerIndex, dmg: number) {
  const v = state.players[victim];
  const attacker = state.players[other(victim)];
  v.baseHp = Math.max(0, v.baseHp - dmg);
  attacker.xp += Math.ceil(dmg / 2);
  attacker.stats.damage += dmg;
  state.fx.push({ k: 'baseHit', owner: victim, dmg });
}

function hurtUnit(state: GameState, u: Unit, dmg: number) {
  if (u.hp <= 0) return;
  u.hp -= dmg;
  const attacker = state.players[other(u.owner)];
  attacker.stats.damage += dmg;
  if (u.hp <= 0) {
    const def = unitDef(u);
    attacker.gold += def.bounty;
    attacker.xp += def.xp;
    attacker.stats.kills += 1;
    state.fx.push({ k: 'death', owner: u.owner, x: u.x, age: u.age, kind: u.kind, gold: def.bounty });
  }
}

/** Space a newly trained unit needs in front of its base before it can walk out. */
function spawnClear(state: GameState, who: PlayerIndex, def: UnitDef) {
  const front = BASE_FRONT[who];
  const d = dirOf(who);
  return state.units.every((u) => u.owner !== who || (u.x - front) * d >= def.width);
}

/** Advance one tick (1/30 s). Commands are applied first, in the order given. */
export function step(state: GameState, inputs: { who: PlayerIndex; cmd: Command }[] = []): GameState {
  state.fx = [];
  if (state.winner !== null) return state;
  if (state.draft) {
    // Between eras only loadout commands count, and the game clock stands still.
    for (const { who, cmd } of inputs) apply(state, who, cmd);
    if (state.draft) {
      state.draft.left -= 1;
      if (state.draft.left <= 0 || state.draft.waiting.length === 0) state.draft = null;
    }
    return state;
  }
  for (const { who, cmd } of inputs) apply(state, who, cmd);
  // An age-up pauses for both: that player picks the new era's emotes, the other may
  // rework theirs. Opened after all of the tick's commands, so two age-ups on the same
  // tick both count, whichever came first.
  const agers = state.fx.filter((f) => f.k === 'ageUp').map((f) => f.owner);
  if (agers.length) state.draft = { left: state.draftTicks, waiting: [0, 1], cause: agers.length === 1 ? agers[0]! : null };
  state.tick += 1;

  for (const who of [0, 1] as const) {
    const p = state.players[who];
    if (state.tick % TRICKLE_EVERY === 0) p.gold += 1 + p.age;
    if (p.specialCd > 0) p.specialCd -= 1;

    // Training: the front of the queue counts down, then waits for room outside the base.
    if (p.queue.length) {
      if (p.trainLeft > 0) p.trainLeft -= 1;
      const item = p.queue[0]!;
      const def = unitDef(item);
      if (p.trainLeft === 0 && spawnClear(state, who, def)) {
        p.queue.shift();
        const maxHp = maxHpOf(p, def);
        state.units.push({ id: state.nextId++, owner: who, age: item.age, kind: item.kind, x: BASE_FRONT[who], hp: maxHp, maxHp, cd: 0, swing: 99 });
        if (p.queue.length) p.trainLeft = trainTicks(p.queue[0]!);
      }
    }

    // Christmas heals 0.5% of max HP per second per level.
    if (p.upgrades.christmas > 0 && state.tick % TICK_HEAL === 0) {
      for (const u of state.units) {
        if (u.owner === who && u.hp > 0) u.hp = Math.min(u.maxHp, u.hp + Math.max(1, Math.round(u.maxHp * p.upgrades.christmas / 200)));
      }
    }
  }

  // Combat is simultaneous: everyone picks targets from the same picture of the field,
  // then all the damage lands, then the survivors walk. Neither side strikes first.
  const hits: { target: Unit | PlayerIndex; dmg: number }[] = [];
  for (const u of state.units) {
    const p = state.players[u.owner];
    const def = unitDef(u);
    if (u.cd > 0) u.cd -= 1;
    u.swing += 1;
    const { target, gap } = nearestEnemy(state, u);
    if (gap <= def.range && u.cd === 0) {
      u.cd = cdOf(p, def);
      u.swing = 0;
      if (def.role === 'ranged') state.fx.push({ k: 'shot', owner: u.owner, from: u.x, to: target ? target.x : BASE_FRONT[other(u.owner)], age: u.age, kind: u.kind });
      hits.push({ target: target ?? other(u.owner), dmg: dmgOf(p, def, state.tick) });
    }
  }

  for (const who of [0, 1] as const) {
    const p = state.players[who];
    const d = dirOf(who);
    // Turrets shoot the nearest enemy in range of their base.
    p.turrets.forEach((t, slot) => {
      if (!t) return;
      if (t.cd > 0) { t.cd -= 1; return; }
      const def = TURRETS[t.age]!;
      let best: Unit | null = null;
      let bestGap = def.range;
      for (const e of state.units) {
        if (e.owner === who) continue;
        const g = (e.x - BASE_FRONT[who]) * d;
        if (g <= bestGap) { bestGap = g; best = e; }
      }
      if (!best) return;
      t.cd = def.cd;
      state.fx.push({ k: 'turretShot', owner: who, slot, to: best.x, age: t.age });
      hits.push({ target: best, dmg: def.dmg });
    });

    // The special hits every enemy unit on the field in pulses.
    if (p.specialPulses > 0) {
      p.specialNext -= 1;
      if (p.specialNext <= 0) {
        const sp = SPECIALS[p.age]!;
        p.specialPulses -= 1;
        p.specialNext = sp.gap;
        for (const e of state.units) {
          if (e.owner === who) continue;
          state.fx.push({ k: 'specialHit', owner: who, x: e.x, age: p.age });
          hits.push({ target: e, dmg: sp.dmg });
        }
      }
    }
  }

  if (state.tick >= CRUMBLE_AT && state.tick % CRUMBLE_EVERY === 0) {
    for (const who of [0, 1] as const) {
      const p = state.players[who];
      p.baseHp = Math.max(0, p.baseHp - Math.ceil(p.baseMaxHp / 100));
    }
  }

  for (const h of hits) {
    if (typeof h.target === 'number') hurtBase(state, h.target, h.dmg);
    else hurtUnit(state, h.target, h.dmg);
  }
  state.units = state.units.filter((u) => u.hp > 0);
  const [b0, b1] = [state.players[0].baseHp, state.players[1].baseHp];
  if (b0 === 0 || b1 === 0) {
    // Both falling on the same tick goes to whoever dealt more damage overall.
    state.winner = b0 === 0 && b1 === 0
      ? (state.players[0].stats.damage >= state.players[1].stats.damage ? 0 : 1)
      : b0 === 0 ? 1 : 0;
    return state;
  }

  // Movement. Gaps to the enemy come from one picture taken before anyone moves, and a
  // unit closes at most half the gap per tick (the enemy may be closing the other half),
  // so the order between sides doesn't matter. Within a side, front-most moves first so
  // the ones behind see where the front stopped.
  const gaps = new Map(state.units.map((u) => [u, nearestEnemy(state, u).gap]));
  const order = [...state.units].sort((a, b) => a.owner - b.owner || (b.x - a.x) * dirOf(a.owner) || a.id - b.id);
  for (const u of order) {
    const p = state.players[u.owner];
    const def = unitDef(u);
    const d = dirOf(u.owner);
    const gap = gaps.get(u)!;
    // Ranged units keep walking too and shoot over their own front line.
    const melee = Math.min(def.range, 220);
    if (gap <= melee) continue;
    let move = Math.min(speedOf(p, def), Math.ceil((gap - melee) / 2));
    for (const f of state.units) {
      if (f === u || f.owner !== u.owner) continue;
      const g = (f.x - u.x) * d;
      if (g > 0) move = Math.min(move, g - spacing(def, unitDef(f)));
    }
    if (move > 0) u.x += move * d;
  }
  return state;
}

/** Nearest living enemy ahead of a unit (or just behind it), else the enemy base front. */
function nearestEnemy(state: GameState, u: Unit): { target: Unit | null; gap: number } {
  const d = dirOf(u.owner);
  let target: Unit | null = null;
  let gap = (BASE_FRONT[other(u.owner)] - u.x) * d;
  for (const e of state.units) {
    if (e.owner === u.owner || e.hp <= 0) continue;
    const g = (e.x - u.x) * d;
    if (g >= -100 && g < gap) { gap = g; target = e; }
  }
  return { target, gap };
}

const TICK_HEAL = TICK_HZ;

function spacing(a: UnitDef, b: UnitDef) {
  return Math.round((a.width + b.width) / 2);
}

export const laneLength = LANE;
