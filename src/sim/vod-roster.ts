/**
 * VOD mode's own roster. An emote is its era, its starting attack and health, its team and
 * its ability, like a Super Auto Pets pet. (Until rules 6 the stats came from Live's
 * melee/ranged/heavy roles; each emote kept the numbers it had.) The design, with the
 * owner's notes, is content/vod-abilities.md; the rules that make these texts true are in
 * vod.ts. Eras are shop tiers.
 */
export type VodTeam = 'yee' | 'pepe' | null;
export type VodDef = {
  emote: string; era: number; atk: number; hp: number; team: VodTeam; text: string;
  /** Shooters chip the enemy front from behind every turn (the "Shoots" keyword). */
  shoots: boolean;
};

const d = (emote: string, era: number, atk: number, hp: number, team: VodTeam, text: string, shoots = false): VodDef =>
  ({ emote, era, atk, hp, team, text: shoots ? `Shoots. ${text}` : text, shoots });

export const VOD_ROSTER: VodDef[] = [
  // Ancient
  d('GRUG', 0, 5, 3, null, 'Faint: the friend behind +2/+4/+6 attack and +2/+4/+6 health.'),
  d('DuckerZ', 0, 4, 3, null, 'Ducks the first 1/2/3 hits each battle.'),
  d('SWEATSTINY', 0, 4, 4, null, 'Before attack: +1/+1 (L2 +2/+1, L3 +2/+2), at most 4 times.'),
  d('Klappa', 0, 3, 2, null, "Start of battle: throws your team's mascot for 1 damage at a random enemy, 2/3/4 times.", true),
  d('GameOfThrows', 0, 3, 2, null, 'Start of battle: 2/4/6 damage to the enemy with the most health.', true),
  d('Abathur', 0, 4, 5, null, 'End of shop turn: the friend ahead +1/+1 for good (L2 the two ahead, L3 three).'),
  d('BOOMER', 0, 2, 5, null, 'Hurt: the friend behind +1/+2/+3 attack and +1 health, at most 3 times.'),
  d('OMEGALUL', 0, 2, 4, null, 'A friend knocks out an enemy: +2/+2 (L2 +3/+3, L3 +4/+4), at most 3 times. Laughing at it.'),
  d('GODSTINY', 0, 2, 5, null, 'Start of battle: every friend +1/+2/+3 health.'),
  d('YEE', 0, 4, 3, 'yee', 'Start of battle: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3).'),
  d('YEEHAW', 0, 2, 2, 'yee', 'Start of battle: 2/3/4 damage to the enemy front, double to a Pepe.', true),
  d('PARDNER', 0, 1, 2, 'pepe', 'Start of battle: 1/3/4 damage to the last enemy, double to a Yee.', true),
  d('PepeLaugh', 0, 4, 4, 'pepe', 'Enemy faints: +1/+2/+3 attack, at most 3 times.'),
  d('TRUMPED', 0, 3, 3, null, "Won't concede: the first 1/2/3 hits that would knock it out leave it on 1 health."),
  d('REE', 0, 4, 3, 'pepe', 'Hurt: 1/2/3 damage to every other emote, both sides, once (L2 and L3 twice).'),
  // Igor
  d('PepoPunch', 1, 4, 3, 'pepe', 'Its hits also deal 1/2/3 damage to the enemy behind the front, even if it falls in that clash.'),
  d('NAHH', 1, 5, 4, null, 'Start of battle: mutes the enemy front (L2 the front two, L3 three).'),
  d('SMASHit', 1, 4, 3, null, 'Knocks out: hits the next enemy right away, 1/2/3 times per battle, even if it fell in that clash.'),
  d('DCOLON', 1, 3, 4, null, 'Friend ahead is hurt: gives it +1/+2/+3 health, at most 3 times.'),
  d('OBJECTION', 1, 3, 3, null, 'Start of battle: the enemy with the most attack −3/−6/−9 attack.'),
  d('RaveDoge', 1, 4, 5, null, 'Friend summoned: it gets +1/+1 (L2 +2/+2, L3 +3/+3), at most 4 times.'),
  d('GIGACHAD', 1, 3, 6, null, 'Start of battle: the friend ahead +2/+2 (L2 +4/+4, L3 +6/+6). An item he holds works twice.'),
  d('MMMM', 1, 3, 7, null, 'Start of battle: bans the enemy with the least health if it has 2/4/6 or less.'),
  d('BINGQILIN', 1, 3, 7, null, 'Faint: the friend behind +3/+6/+9 health.'),
  d('YeeLaugh', 1, 3, 3, 'yee', 'Enemy Pepe faints: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3), at most 2 times.'),
  d('YAM', 1, 1, 6, 'yee', 'End of shop turn: +1/+1 for good (L2 +2/+2, L3 +3/+3), twice that with another Yee.'),
  d('FeelsPeekMan', 1, 3, 2, 'yee', 'Start of battle: copies the attack and health of the friend ahead if higher, then +1/+2/+3 attack.'),
  d('PEPE', 1, 3, 7, 'pepe', 'Start of battle: JAQs the enemy front, just asking questions (L2 the front two, L3 three).'),
  d('NODDERS', 1, 5, 4, 'pepe', 'Friend ahead attacks: +1/+1 (L2 +2/+2, L3 +3/+3).'),
  d('FeelsStrongMan', 1, 5, 4, 'pepe', 'Hurt: +3/+6/+9 attack, once (L2 twice, L3 3 times).'),
  d('SOY', 1, 3, 3, null, 'Start of battle: +1/+1 for each friend holding an item (L2 +2/+2, L3 +3/+3). Holding Clap, both work twice.'),
  d('MALARKEY', 1, 2, 6, null, 'Hurt: whoever hit it −1/−2/−3 attack, at most 3 times. Calls malarkey.'),
  // cyver
  d('BONK', 2, 6, 5, null, 'Knocks out: the next enemy −2/−3/−4 attack, even if it fell in that clash.'),
  d('NAILS', 2, 6, 5, null, 'Hurt: 1/2/3 damage back to whoever hit it.'),
  d('GAGAGA', 2, 6, 6, null, 'Friend faints: +2/+3/+4 attack, at most 4 times.'),
  d('monkaGun', 2, 3, 1, 'pepe', 'Start of battle: 2/4/6 damage to the enemy with the least health. Hurt: runs to the back, once.', true),
  d('CINEMA', 2, 5, 4, null, 'A friend knocks out: every friend +1 attack (L3 +1/+1), at most 3 times.'),
  d('FISHIES', 2, 4, 3, null, 'Buy, or any friend levels up: two random friends +1/+1 for good (L3 +2/+2).'),
  d('LETHIMCOOK', 2, 3, 10, null, 'End of shop turn: +2/+1 for good (L2 +3/+2, L3 +4/+3), only if you sold nothing that turn.'),
  d('CORNPOP', 2, 4, 9, null, 'Start of battle: pulls the enemy with the most attack to their front and hits it for 2/4/6.'),
  d('temmieDank', 2, 4, 9, null, 'Faint: the friend behind gets a third of its attack and health (L3 two thirds).'),
  d('KYEK', 2, 3, 4, 'yee', 'Enemy faints: every friend +1 attack, Yee friends +2 (L3 +2 and +3), at most 3 times.'),
  d('TeddYEE', 2, 2, 7, 'yee', 'Hurt: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3), at most 2 times.'),
  d('diNOWAY', 2, 4, 3, 'yee', 'Start of battle: +1/+1, and +2/+2 more per Yee friend (L2 +3/+3, L3 +4/+4).'),
  d('Smadge', 2, 6, 5, 'pepe', 'Friend faints: +1/+1 (L2 +2/+2, L3 +3/+3), at most 3 times.'),
  d('Susge', 2, 5, 4, 'pepe', 'Start of battle: makes the enemy with the most health Sus. It takes 1 more damage from every hit (L3 2 more).'),
  d('guh', 2, 4, 7, 'pepe', 'Faint: summons a smolguh (1/1, 2/2, 3/3) in its place.'),
  d('ChokeDank', 2, 5, 5, 'pepe', 'Its hits also take 3/4/5 attack off whatever it hits (double on a Yee), even if it falls in that clash.'),
  // PRSEK
  d('SCHIZO', 3, 8, 6, null, 'Start of battle: hits 1/2/3 random enemies for a third of its attack.'),
  d('SNIFFA', 3, 8, 9, null, 'Start of battle: +2/+1 for each Halloween friend (L2 +3/+2, L3 +4/+3).'),
  d('omgBruh', 3, 8, 6, null, 'Hurt: the friend behind +2/+1 (L2 +3/+1, L3 +4/+1).'),
  d('BLICKY', 3, 4, 3, null, 'Start of battle: 6/9/12 damage to the last enemy.', true),
  d('GLIZZY', 3, 4, 4, null, 'Start of battle: every friend +1/+1 (L2 +2/+2, L3 +3/+3). Sell: every friend +1 health for good (L2 +1/+1, L3 +2/+2).'),
  d('Skip', 3, 4, 3, null, 'Start of battle: the enemy front skips its first 1/2/3 attacks.'),
  d('JARVIS', 3, 5, 12, null, 'End of shop turn: copies the ability of the friend ahead for the next battle, at its own level.'),
  d('Cooked', 3, 5, 12, null, 'Faint: the front 2/4/6 enemies get Cooked and take 1 damage after every turn.'),
  d('wcat', 3, 5, 12, null, 'Hurt: +2/+3/+4 attack, at most 3 times.'),
  d('peepoHug', 3, 4, 12, 'pepe', 'Start of battle: both neighbours +2/+4/+6 health.'),
  d('smolguh', 3, 6, 8, 'pepe', 'Faint: comes back once as a 1/1 (L2 2/2, L3 3/3).'),
  d('PepoTurtle', 3, 4, 11, 'pepe', 'Takes 1/2/3 less damage from every hit (at least 1).'),
];

export const VOD_BY_NAME = new Map(VOD_ROSTER.map((x) => [x.emote, x]));
export const vodDef = (emote: string) => VOD_BY_NAME.get(emote)!;

/** An emote's level-1 attack and health. */
export function baseStats(emote: string): { atk: number; hp: number } {
  const def = vodDef(emote);
  return { atk: def.atk, hp: def.hp };
}

/** Built to take hits: at least twice the health of its attack (drawn bigger, the tall-front plan's tank). */
export const isTough = (emote: string) => { const s = baseStats(emote); return s.hp >= 2 * s.atk; };

/** What the bots sort emotes by: shooters, tough ones and the rest. */
export type Kind = 'shooter' | 'tough' | 'hitter';
export const KINDS: Kind[] = ['shooter', 'tough', 'hitter'];
export const kindOf = (emote: string): Kind => (vodDef(emote).shoots ? 'shooter' : isTough(emote) ? 'tough' : 'hitter');

/** The companion hands: held items. */
export type ItemId = 'Chatting' | 'Clap' | 'TeaTime' | 'RapThis' | 'CheckEm' | 'SoyPoint' | 'ZoomerSippy' | 'BLADE' | 'ApeHands';
/**
 * Held items. Like emotes, each has an era (when the emote was first uploaded to
 * destiny.gg, from emotegate's emotes_clean.json), and the shop only sells items of
 * eras that are open.
 */
export const ITEMS: { id: ItemId; era: number; text: string }[] = [
  { id: 'BLADE', era: 0, text: '+4 attack.' },
  { id: 'Clap', era: 1, text: 'Start of battle: the friend ahead +2/+2.' },
  { id: 'RapThis', era: 1, text: 'Before attack: +1/+1, at most 3 times.' },
  { id: 'ApeHands', era: 1, text: 'Faint: the holder comes back once as a 1/1.' },
  { id: 'Chatting', era: 2, text: 'The friend ahead repeats its ability once, at the holder’s level.' },
  { id: 'SoyPoint', era: 2, text: 'Start of battle: 2 damage to the enemy front.' },
  { id: 'CheckEm', era: 2, text: 'The first hit on the holder does nothing.' },
  { id: 'TeaTime', era: 3, text: 'After each turn in battle: the holder heals 5.' },
  { id: 'ZoomerSippy', era: 3, text: '+5 health.' },
];
export const ITEM_IDS = ITEMS.map((i) => i.id) as [ItemId, ...ItemId[]];
