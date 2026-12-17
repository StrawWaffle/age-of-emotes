import { z } from 'zod';
import { ITEM_IDS, VOD_BY_NAME } from './vod-roster';

/**
 * The player card: the destiny.gg profile as it is (name, sub tier, team, member since,
 * bio, signature), with two things the player picks on top: an emote from the game as
 * the picture, and a background from this list. There are no uploads; each pick is earned
 * (src/sim/cosmetics.ts).
 */
export const CARD_BGS = ['plain', 'lined', 'grid', 'dots', 'sticky', 'kraft', 'mint', 'rose', 'night', 'emote', 'gold'] as const;
export type CardBg = (typeof CARD_BGS)[number];

export const CARD_BG_NAMES: Record<CardBg, string> = {
  plain: 'Plain', lined: 'Lined', grid: 'Squared', dots: 'Dotted', sticky: 'Sticky note', kraft: 'Brown paper',
  mint: 'Mint', rose: 'Rose', night: 'Night', emote: 'Your emote, over and over', gold: 'Gold leaf',
};

/** Any emote or item in the game can be the picture. */
export const isCardPhoto = (id: string) => VOD_BY_NAME.has(id) || (ITEM_IDS as readonly string[]).includes(id);

export const CardSchema = z.object({
  photo: z.string().max(40).refine(isCardPhoto).nullable(),
  bg: z.enum(CARD_BGS),
});
export type Card = z.infer<typeof CardSchema>;

export const DEFAULT_CARD: Card = { photo: null, bg: 'plain' };
