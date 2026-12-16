import { HOLIDAY_THEME, type Holiday } from '../sim/schema';
import data from './sprites.generated.json';

type SpriteInfo = { file: string; w: number; h: number; frameW: number; frames: number };
const INFO = data as Record<string, Partial<Record<'1' | '2' | '3' | '4', SpriteInfo>>>;

export type Sprite = SpriteInfo & { img: HTMLImageElement; ready: boolean };

const cache = new Map<string, Sprite>();

export function spriteUrl(file: string) {
  return `${import.meta.env.BASE_URL}emotes/${file}`;
}

/** The picture for an emote in a holiday look, falling back to its normal one. */
export function sprite(emote: string, look: Holiday | null = null): Sprite | null {
  const themes = INFO[emote];
  if (!themes) return null;
  const info = (look && themes[String(HOLIDAY_THEME[look]) as '2' | '3' | '4']) || themes['1'];
  if (!info) return null;
  let s = cache.get(info.file);
  if (!s) {
    const img = new Image();
    img.decoding = 'async';
    s = { ...info, img, ready: false };
    const made = s;
    img.onload = () => { made.ready = true; };
    img.src = spriteUrl(info.file);
    cache.set(info.file, s);
  }
  return s;
}

/** The first frame's position in the strip at a given time (animated emotes play at ~15 fps). */
export function frameX(s: Sprite, timeMs: number, offset = 0) {
  if (s.frames <= 1) return 0;
  return (Math.floor(timeMs / 66 + offset) % s.frames) * s.frameW;
}

export function preload(emotes: string[]) {
  for (const e of emotes) sprite(e);
}

/** A still of the first frame as a data URL, for buttons. */
export function iconUrl(emote: string, look: Holiday | null = null) {
  const s = sprite(emote, look);
  return s ? spriteUrl(s.file) : '';
}
