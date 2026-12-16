import { describe, expect, it } from 'vitest';
import { createCpu } from './ai';
import { LANE, UNITS } from './roster';
import { CommandSchema } from './schema';
import { newGame, step } from './sim';

function play(seed: number, maxTicks = 30 * 60 * 25) {
  const s = newGame();
  const a = createCpu(0, 'normal', seed);
  const b = createCpu(1, 'normal', seed + 1000);
  while (s.winner === null && s.tick < maxTicks) {
    step(s, [...a(s).map((cmd) => ({ who: 0 as const, cmd })), ...b(s).map((cmd) => ({ who: 1 as const, cmd }))]);
  }
  return s;
}

describe('sim', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(play(7, 9000))).toBe(JSON.stringify(play(7, 9000)));
  });

  it('CPU games end', () => {
    const s = play(3);
    expect(s.winner).not.toBeNull();
  });

  it('treats both sides the same', () => {
    // Same CPU and seed on both sides: the board must stay a mirror image.
    const s = newGame();
    const a = createCpu(0, 'normal', 5);
    const b = createCpu(1, 'normal', 5);
    for (let t = 0; t < 30 * 60 * 6; t++) {
      step(s, [...a(s).map((cmd) => ({ who: 0 as const, cmd })), ...b(s).map((cmd) => ({ who: 1 as const, cmd }))]);
      const left = s.units.filter((u) => u.owner === 0).map((u) => `${u.age}${u.kind}:${u.x}:${u.hp}`).sort();
      const right = s.units.filter((u) => u.owner === 1).map((u) => `${u.age}${u.kind}:${LANE - u.x}:${u.hp}`).sort();
      expect(right).toEqual(left);
    }
    expect(s.players[0]).toEqual(s.players[1]);
  });

  it('rejects malformed commands', () => {
    expect(CommandSchema.safeParse({ t: 'train', unit: 7 }).success).toBe(false);
    expect(CommandSchema.safeParse({ t: 'upgrade', holiday: 'easter' }).success).toBe(false);
    expect(CommandSchema.safeParse({ t: 'train', unit: 1 }).success).toBe(true);
  });

  it('charges for units', () => {
    const s = newGame();
    step(s, [{ who: 0, cmd: { t: 'train', unit: 0 } }]);
    expect(s.players[0].gold).toBe(175 - UNITS[0]![0]!.cost);
  });
});
