import data from './emote-anims.generated.json';

/**
 * destiny.gg's CSS-only emote motion (shakes, swings, bobs) for the battle canvas, sampled by
 * scripts/build-emote-anims.ts: per step one 2D matrix in units of the emote's height,
 * relative to the top left of its box, and its opacity. `loop` is the hover version, played
 * while an emote fights; `play` is the one-off version, kept only for CSS_IDLE emotes.
 */
type Track = { ms: number; m: number[]; o?: number[] };
const TRACKS = data as Record<string, { play?: Track; loop?: Track }>;

export type Motion = { m: [number, number, number, number, number, number]; o: number };

/** The motion at a time (looping the track, blending neighbouring samples), or null if the emote has none. */
export function cssMotion(emote: string, which: 'play' | 'loop', timeMs: number): Motion | null {
  const t = TRACKS[emote]?.[which];
  if (!t) return null;
  const n = t.m.length / 6;
  const x = (((timeMs / t.ms) % n) + n) % n;
  const i = Math.floor(x);
  const j = (i + 1) % n;
  const u = x - i;
  const at = (arr: number[], k: number, w: number) => arr[i * w + k]! + (arr[j * w + k]! - arr[i * w + k]!) * u;
  return {
    m: [at(t.m, 0, 6), at(t.m, 1, 6), at(t.m, 2, 6), at(t.m, 3, 6), at(t.m, 4, 6), at(t.m, 5, 6)],
    o: t.o ? at(t.o, 0, 1) : 1,
  };
}
