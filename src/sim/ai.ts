import { BASE_FRONT, HOLIDAYS, SLOT_COST, TURRETS, UNITS } from './roster';
import type { Command, GameState, PlayerIndex } from './schema';
import { refusal } from './sim';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** Small seeded PRNG (mulberry32) so CPU games replay the same from a seed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PROFILE: Record<Difficulty, { every: number; queue: number; reserve: number; upgrades: boolean; specialAt: number }> = {
  easy: { every: 45, queue: 1, reserve: 0.6, upgrades: false, specialAt: 5 },
  normal: { every: 20, queue: 2, reserve: 0.35, upgrades: true, specialAt: 4 },
  hard: { every: 8, queue: 3, reserve: 0.15, upgrades: true, specialAt: 3 },
};

/**
 * A CPU player. It only sends the same commands a person can, so it can sit on
 * either side, play the server's practice rooms, or fight itself in the balance script.
 */
export function createCpu(who: PlayerIndex, difficulty: Difficulty, seed = 1) {
  const r = rng(seed);
  const prof = PROFILE[difficulty];
  const offset = Math.floor(r() * prof.every);

  return function think(state: GameState): Command[] {
    if ((state.tick + offset) % prof.every !== 0) return [];
    const me = state.players[who];
    const out: Command[] = [];
    const ok = (c: Command) => {
      if (!refusal(state, who, c)) { out.push(c); return true; }
      return false;
    };
    const near = (owner: PlayerIndex, dist: number) =>
      state.units.filter((u) => u.owner === owner && Math.abs(u.x - BASE_FRONT[who]) <= dist).length;
    const threat = near(who === 0 ? 1 : 0, 3500);
    const mine = state.units.filter((u) => u.owner === who).length;

    if (ok({ t: 'ageUp' })) return out;

    if (threat >= prof.specialAt && me.specialCd === 0) ok({ t: 'special' });

    // Keep the queue topped up. Under pressure: anything affordable. Otherwise a mix.
    // Rich CPUs queue more rather than sit on gold.
    const queueGoal = me.gold > UNITS[me.age]![2]!.cost * 3 ? 5 : prof.queue;
    if (me.queue.length < queueGoal) {
      const units = UNITS[me.age]!;
      const front = state.units.filter((u) => u.owner === who && u.kind !== 1).length;
      const ranged = state.units.filter((u) => u.owner === who && u.kind === 1).length;
      let pick = 0;
      const roll = r();
      if (me.gold >= units[2]!.cost * 1.4 && roll < 0.35) pick = 2;
      else if (ranged < front && roll < 0.75) pick = 1;
      const affordable = me.gold >= units[pick]!.cost;
      if (!affordable && threat > mine) pick = 0;
      ok({ t: 'train', unit: pick });
    }

    // Spare gold beyond a reserve goes into turrets, slots and holiday upgrades.
    const reserve = UNITS[me.age]![2]!.cost * prof.reserve * 4;
    const spare = me.gold - reserve;
    const turret = TURRETS[me.age]!;
    for (let s = 0; s < me.slots; s++) {
      const t = me.turrets[s];
      if (t && t.age < me.age && spare > turret.cost * 1.5) { ok({ t: 'sellTurret', slot: s }); break; }
      if (!t && spare > turret.cost && (threat > 0 || r() < 0.3)) { ok({ t: 'turret', slot: s }); break; }
    }
    if (me.slots < 3 && me.age >= 1 && spare > SLOT_COST[me.slots]! * 1.5) ok({ t: 'slot' });
    if (prof.upgrades && me.age >= 1) {
      const h = HOLIDAYS[Math.floor(r() * HOLIDAYS.length)]!;
      const lvl = me.upgrades[h.id];
      if (lvl < h.costs.length && spare > h.costs[lvl]! * 2) ok({ t: 'upgrade', holiday: h.id });
    }
    return out;
  };
}
