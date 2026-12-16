import type { Holiday } from './schema';
import usage from './usage.generated.json';

/**
 * The four ages are destiny.gg's emote eras, dated by each emote's first upload:
 * before the emote history starts (Oct 2020), Igor's era (to Apr 2023), cybervegan's
 * (to Jun 2025) and PRSEK's. Every emote named here exists today.
 */
export type Role = 'melee' | 'ranged' | 'heavy';

type AgeDef = {
  name: string;
  era: string;
  units: [string, string, string];
  turret: string;
  special: string;
  /** XP needed to reach the next age; null for the last. */
  xpToNext: number | null;
  baseHp: number;
};

export const AGES: AgeDef[] = [
  { name: 'Ancient', era: 'before 2020', units: ['GRUG', 'Klappa', 'BOOMER'], turret: 'OverRustle', special: 'AngelThump', xpToNext: 4000, baseHp: 1500 },
  { name: 'Igor', era: '2020 to 2023', units: ['ApeHands', 'DCOLON', 'GIGACHAD'], turret: 'COPIUM', special: 'MALARKEY', xpToNext: 20000, baseHp: 3000 },
  { name: 'cyver', era: '2023 to 2025', units: ['BONK', 'monkaGun', 'LETHIMCOOK'], turret: 'Stare', special: 'RIPBOZO', xpToNext: 80000, baseHp: 6000 },
  { name: 'PRSEK', era: '2025 on', units: ['SCHIZO', 'BLICKY', 'JARVIS'], turret: 'glorp', special: 'ALARMA', xpToNext: null, baseHp: 12000 },
];

export const ROLES: Role[] = ['melee', 'ranged', 'heavy'];

/** Power of each age relative to the first, in percent (HP, damage and cost all scale by it). */
export const AGE_POWER = [100, 270, 700, 1800];

type RoleBase = { cost: number; hp: number; dmg: number; cd: number; range: number; speed: number; train: number; width: number };

/** Age-1 numbers. Ticks are 1/30 s; distances are lane units (the lane is 12000 long). */
const ROLE_BASE: Record<Role, RoleBase> = {
  melee: { cost: 15, hp: 60, dmg: 14, cd: 30, range: 220, speed: 14, train: 30, width: 320 },
  ranged: { cost: 25, hp: 42, dmg: 9, cd: 36, range: 1800, speed: 14, train: 42, width: 320 },
  heavy: { cost: 100, hp: 300, dmg: 42, cd: 48, range: 260, speed: 10, train: 90, width: 460 },
};

type Usage = { uses: number; users: number; days: number };
const USAGE = (usage as { emotes: Record<string, Usage> }).emotes;

function percentile(values: number[], v: number): number {
  if (values.length === 0) return 0.5;
  const below = values.filter((x) => x < v).length;
  return below / Math.max(1, values.length - 1);
}

const all = Object.values(USAGE);
const usesAll = all.map((u) => u.uses);
const usersAll = all.map((u) => u.users);
const spamAll = all.map((u) => u.uses / Math.max(1, u.users));

/**
 * How chat's use of an emote shapes it (2025-26 chat, every emote ranked against the rest):
 * - uses: how much chat spams it. Popular emotes are tankier.
 * - users: how many different people use it. Widely loved emotes hit harder.
 * - uses per user: a few people spamming it a lot. Spammed emotes attack faster.
 * Each moves a stat at most 12% either way, and the cost moves with the gain so a
 * famous emote is stronger but not a better deal.
 */
export type EmoteStats = { hp: number; dmg: number; cdMul: number; costMul: number; usage: Usage | null };

export function emoteStats(name: string): EmoteStats {
  const u = USAGE[name];
  if (!u) return { hp: 1, dmg: 1, cdMul: 1, costMul: 1, usage: null };
  const hp = 0.88 + 0.24 * percentile(usesAll, u.uses);
  const dmg = 0.88 + 0.24 * percentile(usersAll, u.users);
  const cdMul = 1.12 - 0.24 * percentile(spamAll, u.uses / Math.max(1, u.users));
  const power = hp * dmg / cdMul;
  const costMul = 0.5 + 0.5 * power;
  return { hp, dmg, cdMul, costMul, usage: u };
}

export type UnitDef = {
  emote: string;
  role: Role;
  age: number;
  cost: number;
  hp: number;
  dmg: number;
  cd: number;
  range: number;
  speed: number;
  train: number;
  width: number;
  xp: number;
  bounty: number;
};

function makeUnit(age: number, kind: number): UnitDef {
  const role = ROLES[kind]!;
  const base = ROLE_BASE[role];
  const emote = AGES[age]!.units[kind]!;
  const s = emoteStats(emote);
  const p = AGE_POWER[age]! / 100;
  const cost = Math.round(base.cost * p * s.costMul);
  return {
    emote,
    role,
    age,
    cost,
    hp: Math.round(base.hp * p * s.hp),
    dmg: Math.round(base.dmg * p * s.dmg),
    cd: Math.max(8, Math.round(base.cd * s.cdMul)),
    range: base.range,
    speed: base.speed + age,
    train: base.train + age * 6,
    width: base.width,
    xp: cost * 2,
    bounty: Math.round(cost * 1.3),
  };
}

export const UNITS: UnitDef[][] = AGES.map((_, age) => [0, 1, 2].map((k) => makeUnit(age, k)));

export type TurretDef = { emote: string; age: number; cost: number; dmg: number; cd: number; range: number };

export const TURRETS: TurretDef[] = AGES.map((a, age) => {
  const s = emoteStats(a.turret);
  const p = AGE_POWER[age]! / 100;
  return {
    emote: a.turret,
    age,
    cost: Math.round(110 * p * s.costMul),
    dmg: Math.round(11 * p * s.dmg),
    cd: Math.round(32 * s.cdMul),
    range: 3200,
  };
});

export type SpecialDef = { emote: string; dmg: number; pulses: number; gap: number; cooldown: number };

export const SPECIALS: SpecialDef[] = AGES.map((a, age) => ({
  emote: a.special,
  dmg: Math.round(45 * (AGE_POWER[age]! / 100) * emoteStats(a.special).dmg),
  pulses: 3,
  gap: 15,
  cooldown: 30 * 50,
}));

/** Gold for the 2nd and 3rd turret slot. */
export const SLOT_COST = [0, 600, 2200];

export const HOLIDAYS: { id: Holiday; name: string; effect: string; costs: number[] }[] = [
  { id: 'christmas', name: 'Christmas', effect: '+12% unit HP and slow healing per level', costs: [250, 900, 2800] },
  { id: 'halloween', name: 'Halloween', effect: '+12% unit damage per level', costs: [250, 900, 2800] },
  { id: 'pride', name: 'Pride', effect: '+8% move and attack speed per level', costs: [250, 900, 2800] },
];

export const LANE = 12000;
export const BASE_FRONT: [number, number] = [700, LANE - 700];
export const START_GOLD = 175;
export const MAX_QUEUE = 5;
/** Free gold every this many ticks, so a stalled game still moves. */
export const TRICKLE_EVERY = 15;
export const TICK_HZ = 30;
/**
 * Overtime: from this tick on, every unit hits a bit harder each minute, so two equal
 * sides can't hold a line forever.
 */
export const OVERTIME_AT = TICK_HZ * 60 * 12;
export const OVERTIME_STEP_PCT = 20;
/** From this tick both bases lose 1% of their max HP every 3 seconds; the weaker falls first. */
export const CRUMBLE_AT = TICK_HZ * 60 * 18;
export const CRUMBLE_EVERY = TICK_HZ * 3;
