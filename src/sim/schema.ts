import { z } from 'zod';

/** Holiday versions of emotes (destiny.gg `theme`: 2 Christmas, 3 Halloween, 4 Pride). */
export const HolidaySchema = z.enum(['christmas', 'halloween', 'pride']);
export type Holiday = z.infer<typeof HolidaySchema>;

export const HOLIDAY_THEME: Record<Holiday, 2 | 3 | 4> = { christmas: 2, halloween: 3, pride: 4 };

/** Everything a player (human, CPU or remote) can do. The server parses these from the wire. */
export const CommandSchema = z.discriminatedUnion('t', [
  /** Train the emote in loadout slot `unit`. */
  z.object({ t: z.literal('train'), unit: z.number().int().min(0).max(2) }),
  /** During the pause between eras: the era's emotes to bring, by kind, in slot order. */
  z.object({
    t: z.literal('loadout'),
    kinds: z.array(z.number().int().min(0).max(31)).length(3),
    /** Each slot's holiday variant, or null for the normal emote. Left out: all normal. */
    looks: z.array(HolidaySchema.nullable()).length(3).optional(),
  }),
  /** During the pause between eras: done picking. */
  z.object({ t: z.literal('ready') }),
  z.object({ t: z.literal('cancel') }),
  z.object({ t: z.literal('ageUp') }),
  z.object({ t: z.literal('turret'), slot: z.number().int().min(0).max(2) }),
  z.object({ t: z.literal('sellTurret'), slot: z.number().int().min(0).max(2) }),
  z.object({ t: z.literal('slot') }),
  z.object({ t: z.literal('special') }),
]);
export type Command = z.infer<typeof CommandSchema>;

export type PlayerIndex = 0 | 1;

export type Unit = {
  id: number;
  owner: PlayerIndex;
  age: number;
  /** Index into the age's units (roster poolList order). */
  kind: number;
  /** Its holiday variant, or null. */
  look: Holiday | null;
  x: number;
  hp: number;
  maxHp: number;
  cd: number;
  /** Ticks since the unit last attacked, for the attack animation. */
  swing: number;
};

export type Turret = { age: number; cd: number } | null;

export type Player = {
  gold: number;
  xp: number;
  age: number;
  baseHp: number;
  baseMaxHp: number;
  /** The current age's emotes this player trains, as kinds, by slot (keys 1 2 3). */
  loadout: number[];
  /** Each loadout slot's holiday variant, or null. */
  looks: (Holiday | null)[];
  /** Queued units, front first, with ages so an age-up mid-queue is fine. */
  queue: { age: number; kind: number; look: Holiday | null }[];
  trainLeft: number;
  turrets: Turret[];
  slots: number;
  specialCd: number;
  specialPulses: number;
  specialNext: number;
  stats: { kills: number; spent: number; damage: number };
};

export type Fx =
  | { k: 'shot'; owner: PlayerIndex; from: number; to: number; age: number; kind: number }
  | { k: 'turretShot'; owner: PlayerIndex; slot: number; to: number; age: number }
  | { k: 'death'; owner: PlayerIndex; x: number; age: number; kind: number; look: Holiday | null; gold: number }
  | { k: 'special'; owner: PlayerIndex; age: number }
  | { k: 'specialHit'; owner: PlayerIndex; x: number; age: number }
  | { k: 'ageUp'; owner: PlayerIndex; age: number }
  | { k: 'baseHit'; owner: PlayerIndex; dmg: number };

export type GameState = {
  tick: number;
  nextId: number;
  players: [Player, Player];
  units: Unit[];
  winner: PlayerIndex | null;
  fx: Fx[];
  /**
   * The pause between eras, or null while the game runs. It opens at the start and at
   * every age-up, for both players: the one who aged up picks the new era's loadout,
   * the other may rework theirs. It ends when both are ready or time runs out. The
   * game clock (tick) stands still meanwhile.
   */
  draft: { left: number; waiting: PlayerIndex[]; cause: PlayerIndex | null } | null;
  /** How long a pause between eras may last, in ticks. */
  draftTicks: number;
};

// Wire protocol between the browser and the game server.

/** Numbered taunts, keys T then 1–8 (shown to both players; the picture and text are the client's). */
export const TAUNT_COUNT = 8;

export const ClientMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('queue') }),
  z.object({ t: z.literal('leaveQueue') }),
  z.object({ t: z.literal('host') }),
  z.object({ t: z.literal('join'), code: z.string().regex(/^[A-Z0-9]{5}$/) }),
  z.object({ t: z.literal('cmd'), cmd: CommandSchema }),
  z.object({ t: z.literal('surrender') }),
  z.object({ t: z.literal('taunt'), n: z.number().int().min(1).max(TAUNT_COUNT) }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** A destiny.gg chatter's side in the YEE vs PEPE feud, or none. */
export type DggTeam = 'yee' | 'pepe' | null;
export type PublicUser = { id: string; name: string; team: DggTeam };

export type ServerMessage =
  | { t: 'hello'; user: PublicUser }
  | { t: 'queued' }
  | { t: 'hosted'; code: string }
  | { t: 'error'; message: string }
  | { t: 'start'; you: PlayerIndex; names: [string, string]; teams: [DggTeam, DggTeam] }
  | { t: 'state'; state: GameState }
  | { t: 'taunt'; who: PlayerIndex; n: number }
  | { t: 'end'; winner: PlayerIndex; reason: 'base' | 'surrender' | 'disconnect' };
