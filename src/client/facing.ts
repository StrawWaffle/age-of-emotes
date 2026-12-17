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

/**
 * Pictures that face the other way from the emote's normal one, by file name (the
 * owner's notes, 17 Dec: YeeLaugh's Halloween and Christmas versions).
 */
const FLIPPED_PICTURES = new Set(['615dfd3a0082b', '61a7a32086ac7']);

/**
 * Whether to mirror an emote so it looks the way it should: left when `towardLeft`.
 * Pass the picture being drawn when it may be a holiday version.
 */
export function mirrorFor(emote: string, towardLeft: boolean, picture?: { file: string } | null): boolean {
  let f = FACING[emote] ?? 'right';
  if (f === 'none') return false;
  if (picture && FLIPPED_PICTURES.has(picture.file.slice(0, 13))) f = f === 'left' ? 'right' : 'left';
  return f === 'left' ? !towardLeft : towardLeft;
}
