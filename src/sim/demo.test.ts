import { expect, test } from 'vitest';
import { DEMO_MINE, DEMO_SEED, DEMO_THEIRS } from './demo';
import { runBattle } from './vod';

test('the card editor\u2019s test battle is short, won, and costs your side an emote', () => {
  const r = runBattle(DEMO_MINE, DEMO_THEIRS, DEMO_SEED);
  expect(r.winner).toBe(0);
  const first = r.frames[0]!.lines[0].length;
  const last = r.frames[r.frames.length - 1]!.lines[0].length;
  expect(last).toBeGreaterThan(0);
  expect(last).toBeLessThan(first);
  expect(r.frames.length).toBeLessThan(15);
});
