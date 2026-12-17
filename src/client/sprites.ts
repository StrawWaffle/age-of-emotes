import { HOLIDAY_THEME, type Holiday } from '../sim/schema';
import data from './sprites.generated.json';
import { STRIP_FIX } from './visuals';

/**
 * ms: time per frame from destiny.gg's own animation or the GIF, when known.
 * still: the frame to show standing still, when not the first (some strips start blank).
 */
type SpriteInfo = { file: string; w: number; h: number; frameW: number; frames: number; ms?: number; still?: number; credit?: string };
const INFO = data as Record<string, Partial<Record<'1' | '2' | '3' | '4', SpriteInfo>>>;

export type Sprite = SpriteInfo & { img: HTMLImageElement; ready: boolean };

/**
 * Who destiny.gg credits for each of an emote's pictures (normal, then holiday looks), as
 * its right-click menu shows it. Free text; pictures without one are left out.
 */
export function creditsOf(emote: string): { look: 'normal' | 'christmas' | 'halloween' | 'pride'; credit: string }[] {
  const looks = { 1: 'normal', 2: 'christmas', 3: 'halloween', 4: 'pride' } as const;
  return ([1, 2, 3, 4] as const).flatMap((t) => {
    const c = INFO[emote]?.[t]?.credit;
    return c ? [{ look: looks[t], credit: c }] : [];
  });
}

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
    const fix = STRIP_FIX[info.file] ?? STRIP_FIX[emote];
    const frameW = fix?.frameW ?? info.frameW;
    const frames = Math.min(Math.max(1, Math.round(info.w / frameW)), fix?.frames ?? Infinity);
    s = { ...info, frameW, frames, still: Math.min(info.still ?? 0, frames - 1), img, ready: false };
    const made = s;
    img.onload = () => { made.ready = true; };
    img.src = spriteUrl(info.file);
    cache.set(info.file, s);
  }
  return s;
}

/** Time per frame: the emote's own pace when known, else about 15 fps. */
export const frameMs = (s: Sprite) => s.ms ?? 66;

/** The frame at a given time, for emotes that loop. */
export function loopFrame(s: Sprite, timeMs: number, offset = 0) {
  return s.frames <= 1 ? 0 : Math.floor(timeMs / frameMs(s) + offset) % s.frames;
}

/** That frame's position in the strip. */
export function frameX(s: Sprite, timeMs: number, offset = 0) {
  return loopFrame(s, timeMs, offset) * s.frameW;
}

/** Standing still, a strip loops this many times slower than it plays. */
const IDLE_SLOW = 2;

/**
 * The frame to show standing in battle: the strip looped slowly from its still frame (some
 * strips start blank), or over `range` for strips that hold more than one action, each
 * fighter (`seed`) at its own place in it.
 */
export function idleFrameX(s: Sprite, timeMs: number, seed: number, range?: [number, number]) {
  const [a, b] = range ?? [s.still ?? 0, s.frames];
  const m = b - a;
  if (m <= 1) return (s.still ?? 0) * s.frameW;
  return (a + (Math.floor(timeMs / (frameMs(s) * IDLE_SLOW) + seed * 7.3) % m)) * s.frameW;
}

export function preload(emotes: string[]) {
  for (const e of emotes) sprite(e);
}

/** A still of the first frame as a data URL, for buttons. */
export function iconUrl(emote: string, look: Holiday | null = null) {
  const s = sprite(emote, look);
  return s ? spriteUrl(s.file) : '';
}
