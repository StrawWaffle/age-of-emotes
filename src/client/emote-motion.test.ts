import { describe, expect, it } from 'vitest';
import { cssMotion } from './emote-motion';

/** The largest of f over one second of a track, sampled every 5 ms. */
function most(emote: string, which: 'play' | 'loop', f: (m: number[]) => number) {
  let best = 0;
  for (let t = 0; t < 1000; t += 5) best = Math.max(best, f(cssMotion(emote, which, t)!.m));
  return best;
}

describe('destiny.gg emote motion for the canvas', () => {
  it('shakes REE sideways by its 3px on a 30px picture', () => {
    expect(most('REE', 'loop', (m) => Math.abs(m[4]!))).toBeCloseTo(3 / 30, 1);
    expect(most('REE', 'loop', (m) => Math.abs(m[5]!))).toBeLessThan(0.01);
  });
  it('swings BLADE by about 20 degrees', () => {
    const deg = most('BLADE', 'loop', (m) => Math.abs(Math.atan2(m[1]!, m[0]!))) * 180 / Math.PI;
    expect(deg).toBeGreaterThan(15);
    expect(deg).toBeLessThan(21);
  });
  it('keeps monkaGun trembling while standing, a little', () => {
    const d = most('monkaGun', 'play', (m) => Math.hypot(m[4]!, m[5]!));
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(0.1);
  });
  it('has nothing for emotes without a CSS animation', () => {
    expect(cssMotion('GODSTINY', 'loop', 0)).toBeNull();
    expect(cssMotion('REE', 'play', 0)).toBeNull(); // play tables are only for CSS_IDLE emotes
  });
});
