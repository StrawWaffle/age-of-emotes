import { z } from 'zod';
import { ITEM_IDS, VOD_BY_NAME } from './vod-roster';

/**
 * The player card: the destiny.gg profile as it is (name, sub tier, team, member since,
 * bio, signature), with two things the player picks on top: an emote from the game as
 * the picture, and a background from this list. There are no uploads; each pick is earned
 * (src/sim/cosmetics.ts).
 */
export const CARD_BGS = ['plain', 'lined', 'grid', 'dots', 'sticky', 'kraft', 'mint', 'rose', 'night', 'emote', 'gold', 'podium'] as const;
export type CardBg = (typeof CARD_BGS)[number];

export const CARD_BG_NAMES: Record<CardBg, string> = {
  plain: 'Plain', lined: 'Lined', grid: 'Squared', dots: 'Dotted', sticky: 'Sticky note', kraft: 'Brown paper',
  mint: 'Mint', rose: 'Rose', night: 'Night', emote: 'Your emote, over and over', gold: 'Gold leaf', podium: 'Podium ribbon',
};

/** Any emote or item in the game can be the picture. */
export const isCardPhoto = (id: string) => VOD_BY_NAME.has(id) || (ITEM_IDS as readonly string[]).includes(id);

/**
 * The rest of what a player shows, in battle and on their desk. Each list's first entry is
 * the one everybody starts with. Opponents see the battle ones on their side of the page.
 */
export const ARENAS = ['page', 'graph', 'napkin', 'receipt', 'whiteboard', 'desk', 'chat', 'gold'] as const;
export const ENTRANCES = ['walk', 'drop', 'stamp', 'drawn', 'print', 'chat'] as const;
export const KOS = ['fly', 'cross', 'crumple', 'erase', 'deleted', 'banned'] as const;
export const INKS = ['black', 'blue', 'red', 'pencil', 'highlighter', 'gold'] as const;
export const WINS = ['stars', 'sticker', 'aplus', 'stamp', 'confetti', 'trophy'] as const;
export const TOYS = ['die', 'duck', 'mug', 'stapler'] as const;
export const TAPES = ['none', 'masking', 'stripes', 'dots', 'checker', 'gold'] as const;
/** Emotes that can pop up in a speech bubble on your card in the lineup. A fixed list, so nobody types anything. */
export const TAUNTS = ['PepeLaugh', 'OMEGALUL', 'Klappa', 'YEE', 'REE', 'GIGACHAD', 'NODDERS', 'Susge', 'Smadge', 'BONK', 'CINEMA', 'Cooked'] as const;

export const LOOK_NAMES: Record<string, Record<string, string>> = {
  arena: { page: 'Notebook page', graph: 'Graph paper', napkin: 'Napkin', receipt: 'Receipt', whiteboard: 'Whiteboard', desk: 'Wooden desk', chat: 'Chat window', gold: 'Gold leaf' },
  entrance: { walk: 'Walk in', drop: 'Dropped in', stamp: 'Rubber stamp', drawn: 'Drawn in', print: 'Printed out', chat: 'Sent in chat' },
  ko: { fly: 'Thrown off the page', cross: 'Crossed out', crumple: 'Crumpled up', erase: 'Rubbed out', deleted: 'Message deleted', banned: 'Banned' },
  ink: { black: 'Black pen', blue: 'Blue ballpoint', red: 'Red marker', pencil: 'Pencil', highlighter: 'Highlighter', gold: 'Gold pen' },
  win: { stars: 'Ink stars', sticker: 'Star sticker', aplus: 'A+', stamp: 'Approved stamp', confetti: 'Hole-punch confetti', trophy: 'Trophy' },
  toy: { die: 'Die', duck: 'Rubber duck', mug: 'Coffee mug', stapler: 'Stapler' },
  tape: { none: 'No tape', masking: 'Masking tape', stripes: 'Striped tape', dots: 'Dotted tape', checker: 'Checked tape', gold: 'Gold tape' },
};

export const CardSchema = z.object({
  photo: z.string().max(40).refine(isCardPhoto).nullable(),
  bg: z.enum(CARD_BGS),
  arena: z.enum(ARENAS).default('page'),
  entrance: z.enum(ENTRANCES).default('walk'),
  ko: z.enum(KOS).default('fly'),
  ink: z.enum(INKS).default('black'),
  win: z.enum(WINS).default('stars'),
  taunt: z.enum(TAUNTS).nullable().default(null),
  toy: z.enum(TOYS).default('die'),
  tape: z.enum(TAPES).default('none'),
});
export type Card = z.infer<typeof CardSchema>;
/** What shows in battle, on a player's side of the page (and on their card in the lineup). */
export type Looks = Pick<Card, 'arena' | 'entrance' | 'ko' | 'ink' | 'win' | 'taunt'>;

export const DEFAULT_CARD: Card = { photo: null, bg: 'plain', arena: 'page', entrance: 'walk', ko: 'fly', ink: 'black', win: 'stars', taunt: null, toy: 'die', tape: 'none' };
export const looksOf = (c: Card): Looks => ({ arena: c.arena, entrance: c.entrance, ko: c.ko, ink: c.ink, win: c.win, taunt: c.taunt });
