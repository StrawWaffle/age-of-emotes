/**
 * Team names: two words from fixed lists, like Super Auto Pets. Nobody types one, so
 * nothing on another player's screen needs checking. A run starts with a name drawn
 * from its seed, and the player can change it in the shop (the `name` action).
 */
export const RUN_FIRST = [
  'Based', 'Cozy', 'Feral', 'Unhinged', 'Goated', 'Coping', 'Seething', 'Bonked', 'Baited', 'Sleepy',
  'Turbo', 'Ancient', 'Spicy', 'Lurking', 'Backseat', 'Certified', 'Unbanned', 'Mid', 'Sus', 'Wholesome',
  'Doomer', 'Bloomer', 'Gifted', 'Clipped', 'Late-night', 'Day-one', 'Pog', 'Silent', 'Chaotic', 'Glorious',
] as const;

export const RUN_SECOND = [
  'Debaters', 'Lurkers', 'Chatters', 'Frogs', 'Yees', 'Gremlins', 'Goblins', 'Enjoyers', 'Orbiters', 'Clippers',
  'Backseaters', 'Copers', 'Sippers', 'Grugs', 'Bonkers', 'Spammers', 'Andies', 'Lads', 'Regulars', 'Mods',
  'Subs', 'Farmers', 'Stackers', 'Rollers', 'Freezers', 'Merchants', 'Tryhards', 'Tanks', 'Snipers', 'Legends',
] as const;

/** The two word numbers of the name a seed gives. */
export function seedName(seed: number): [number, number] {
  const s = Math.imul((seed ^ 0x5bd1e995) >>> 0, 0x27d4eb2d) >>> 0;
  return [s % RUN_FIRST.length, (s >>> 12) % RUN_SECOND.length];
}

/** The name as words; numbers out of range (an older list) fall back to the first word. */
export function nameText([a, b]: [number, number]) {
  return `${RUN_FIRST[a] ?? RUN_FIRST[0]} ${RUN_SECOND[b] ?? RUN_SECOND[0]}`;
}

/** The word numbers of a name as nameText writes it, or null for any other text. */
export function nameIndex(text: string): [number, number] | null {
  const [a, b, ...rest] = text.split(' ');
  const i = RUN_FIRST.indexOf(a as (typeof RUN_FIRST)[number]);
  const j = RUN_SECOND.indexOf(b as (typeof RUN_SECOND)[number]);
  return i >= 0 && j >= 0 && !rest.length ? [i, j] : null;
}
