import { CARD_BGS, CARD_BG_NAMES, type Card, type CardBg } from './card';
import { ITEMS, VOD_ROSTER } from './vod-roster';

/**
 * Everything a player can show off, and how it's earned. Nothing is sold: each piece comes
 * from playing (a goal), from luck after a run (a drop), or from placing first (a daily
 * win; tournaments later). The server works out what a signed-in player has from their
 * runs and battles (server/unlocks.ts); signed out, this browser keeps the same tally.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
export const RARITY_NAMES: Record<Rarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };

/** What a player has done, counted over all their runs. */
export type Progress = {
  battles: number;
  battleWins: number;
  /** Runs that reached the win target. */
  runWins: number;
  /** The most wins in one run. */
  bestWins: number;
  /** Finished daily challenges, and the longest run of days in a row with one. */
  dailies: number;
  dailyStreak: number;
  /** Days finished in first place on the daily board (finished days only). */
  dailyFirsts: number;
  /** Emotes and items that were in the line for a won battle. */
  wonWith: string[];
  /** Pieces given by a drop or a placing. */
  given: string[];
};

export const NO_PROGRESS: Progress = { battles: 0, battleWins: 0, runWins: 0, bestWins: 0, dailies: 0, dailyStreak: 0, dailyFirsts: 0, wonWith: [], given: [] };

/** How a piece is earned; `has` answers it for a player's progress. */
type Way = { how: string; has: (p: Progress) => boolean; drop?: true; exclusive?: true };

const start: Way = { how: 'Yours from the start.', has: () => true };
const goal = (how: string, has: (p: Progress) => boolean): Way => ({ how, has });
const drop = (id: string): Way => ({ how: 'A chance after any run with 3 or more wins.', has: (p) => p.given.includes(id), drop: true });

export type Cosmetic = { id: string; kind: 'bg' | 'photo'; name: string; rarity: Rarity } & Way;

/** Card backgrounds. */
const BG_WAYS: Record<CardBg, [Rarity, Way]> = {
  plain: ['common', start],
  lined: ['common', start],
  grid: ['common', goal('Play 5 battles.', (p) => p.battles >= 5)],
  dots: ['common', goal('Win 10 battles.', (p) => p.battleWins >= 10)],
  kraft: ['rare', goal('Reach 5 wins in one run.', (p) => p.bestWins >= 5)],
  sticky: ['rare', goal('Finish a daily challenge.', (p) => p.dailies >= 1)],
  mint: ['rare', drop('bg:mint')],
  rose: ['epic', drop('bg:rose')],
  night: ['epic', goal('Win a run.', (p) => p.runWins >= 1)],
  emote: ['legendary', goal('Win 5 runs.', (p) => p.runWins >= 5)],
  gold: ['legendary', { how: 'Finish first on a day\u2019s daily board.', has: (p) => p.dailyFirsts >= 1, exclusive: true }],
};

/** Pictures: an emote or item becomes one once it has won a battle in your line. Later eras are rarer. */
const ERA_RARITY: Rarity[] = ['common', 'common', 'rare', 'epic'];
const photoWay = (id: string, item: boolean): Way =>
  goal(item ? `Win a battle with ${id} held in your line.` : `Win a battle with ${id} in your line.`, (p) => p.wonWith.includes(id));

export const COSMETICS: Cosmetic[] = [
  ...CARD_BGS.map((bg): Cosmetic => {
    const [rarity, way] = BG_WAYS[bg];
    return { id: `bg:${bg}`, kind: 'bg', name: CARD_BG_NAMES[bg], rarity, ...way };
  }),
  ...VOD_ROSTER.map((d): Cosmetic => ({ id: `photo:${d.emote}`, kind: 'photo', name: d.emote, rarity: ERA_RARITY[d.era]!, ...photoWay(d.emote, false) })),
  ...ITEMS.map((i): Cosmetic => ({ id: `photo:${i.id}`, kind: 'photo', name: i.id, rarity: ERA_RARITY[Math.min(3, i.era + 1)]!, ...photoWay(i.id, true) })),
];
export const COSMETIC_BY_ID = new Map(COSMETICS.map((c) => [c.id, c]));

/** The ids a player has. */
export function owned(p: Progress): Set<string> {
  return new Set(COSMETICS.filter((c) => c.has(p)).map((c) => c.id));
}

/** Whether every pick on a card is owned (the team emote, no picture, always is). */
export function cardOwned(card: Card, p: Progress): boolean {
  const have = owned(p);
  return have.has(`bg:${card.bg}`) && (card.photo === null || have.has(`photo:${card.photo}`));
}

/** What `after` has that `before` didn't: shown as "new for your card" after a battle. */
export function newlyOwned(before: Progress, after: Progress): string[] {
  const had = owned(before);
  return [...owned(after)].filter((id) => !had.has(id));
}

/** How likely a drop is after a run with 3+ wins, and how the rarities weigh against each other. */
export const DROP_CHANCE = 0.5;
const DROP_WEIGHT: Record<Rarity, number> = { common: 60, rare: 30, epic: 9, legendary: 1 };

/** A drop for a finished run, or null: one piece not owned yet, rarer ones less often. `rand` gives [0, 1). */
export function rollDrop(p: Progress, wins: number, rand: () => number): string | null {
  if (wins < 3 || rand() >= DROP_CHANCE) return null;
  const pool = COSMETICS.filter((c) => c.drop && !p.given.includes(c.id));
  const total = pool.reduce((s, c) => s + DROP_WEIGHT[c.rarity], 0);
  let r = rand() * total;
  for (const c of pool) {
    r -= DROP_WEIGHT[c.rarity];
    if (r < 0) return c.id;
  }
  return null;
}

/** The emotes and items in a line that won (for `wonWith`). */
export function lineIds(team: readonly ({ emote: string; item: string | null } | null)[]): string[] {
  const out = new Set<string>();
  for (const u of team) {
    if (!u) continue;
    out.add(u.emote);
    if (u.item) out.add(u.item);
  }
  return [...out];
}
