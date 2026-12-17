import data from './facing.json';

/**
 * Which way each emote's picture faces, sorted by hand with the facing tool
 * (/facing.html in dev). Unsorted emotes count as facing right.
 * - right: drawn as is for the left side, mirrored for the right side.
 * - left: the other way round.
 * - none: never mirrored (text, symmetric faces, anything that reads wrong mirrored).
 */
export type Facing = 'right' | 'left' | 'none';
export const FACING = data as Record<string, Facing>;

/** Whether to mirror an emote so it looks the way it should: left when `towardLeft`. */
export function mirrorFor(emote: string, towardLeft: boolean): boolean {
  const f = FACING[emote] ?? 'right';
  if (f === 'none') return false;
  return f === 'left' ? !towardLeft : towardLeft;
}
