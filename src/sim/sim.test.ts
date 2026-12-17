import { describe, expect, it } from 'vitest';
import { createCpu } from './ai';
import { LANE, UNITS, defaultLoadout, variantsOf } from './roster';
import { CommandSchema, type GameState } from './schema';
import { newGame, refusal, step } from './sim';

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
    step(s, [{ who: 0, cmd: { t: 'ready' } }, { who: 1, cmd: { t: 'ready' } }]);
    step(s, [{ who: 0, cmd: { t: 'train', unit: 0 } }]);
    expect(s.players[0].gold).toBe(175 - UNITS[0]![0]!.cost);
  });
});

describe('the pause between eras', () => {
  const readyBoth = (s: GameState) => step(s, [{ who: 0, cmd: { t: 'ready' } }, { who: 1, cmd: { t: 'ready' } }]);

  it('opens the game, holds the clock, and ends when both are ready', () => {
    const s = newGame();
    expect(s.draft?.waiting).toEqual([0, 1]);
    expect(refusal(s, 0, { t: 'train', unit: 0 })).toBe('Paused between eras.');
    step(s, [{ who: 0, cmd: { t: 'ready' } }]);
    step(s);
    expect(s.tick).toBe(0);
    expect(s.draft?.waiting).toEqual([1]);
    step(s, [{ who: 1, cmd: { t: 'ready' } }]);
    expect(s.draft).toBeNull();
    expect(refusal(s, 0, { t: 'loadout', kinds: [0, 1, 2] })).toBe('Loadouts are picked between eras.');
  });

  it('ends on its own when time runs out', () => {
    const s = newGame({ draftTicks: 10 });
    for (let i = 0; i < 10; i++) step(s);
    expect(s.draft).toBeNull();
  });

  it('trains from the loadout', () => {
    const s = newGame();
    const heavy = UNITS[0]!.findIndex((u, k) => u.role === 'heavy' && k !== defaultLoadout(0)[2]);
    step(s, [{ who: 0, cmd: { t: 'loadout', kinds: [heavy, 0, 3] } }]);
    readyBoth(s);
    s.players[0].gold = 1000;
    step(s, [{ who: 0, cmd: { t: 'train', unit: 0 } }]);
    expect(s.players[0].queue[0]).toEqual({ age: 0, kind: heavy, look: null });
  });

  it('checks loadouts', () => {
    const s = newGame();
    expect(refusal(s, 0, { t: 'loadout', kinds: [0, 0, 1] })).toBe('Pick different emotes.');
    expect(refusal(s, 0, { t: 'loadout', kinds: [0, 1, 30] })).toBe('Not emotes of this era.');
    step(s, [{ who: 0, cmd: { t: 'ready' } }]);
    expect(refusal(s, 0, { t: 'loadout', kinds: [0, 1, 2] })).toBe('Already ready.');
  });

  it('trains holiday variants as sidegrades', () => {
    const s = newGame();
    const kind = UNITS[0]!.findIndex((u) => variantsOf(u.emote).length > 0);
    const def = UNITS[0]![kind]!;
    const look = variantsOf(def.emote)[0]!;
    const others = [0, 1, 2, 3].filter((k) => k !== kind).slice(0, 2);
    step(s, [{ who: 0, cmd: { t: 'loadout', kinds: [kind, ...others], looks: [look, null, null] } }]);
    readyBoth(s);
    s.players[0].gold = 1000;
    step(s, [{ who: 0, cmd: { t: 'train', unit: 0 } }]);
    expect(s.players[0].queue[0]).toEqual({ age: 0, kind, look });
    for (let i = 0; i < 200 && !s.units.length; i++) step(s);
    const u = s.units[0]!;
    expect(u.look).toBe(look);
    expect(u.maxHp).not.toBe(def.hp);
    // Ageing up resets the looks with the loadout.
    s.players[0].xp = 999999;
    step(s, [{ who: 0, cmd: { t: 'ageUp' } }]);
    expect(s.players[0].looks).toEqual([null, null, null]);
  });

  it('refuses a variant an emote does not have', () => {
    const s = newGame();
    const kind = UNITS[0]!.findIndex((u) => variantsOf(u.emote).length < 3);
    const missing = (['christmas', 'halloween', 'pride'] as const).find((l) => !variantsOf(UNITS[0]![kind]!.emote).includes(l))!;
    const others = [0, 1, 2, 3].filter((k) => k !== kind).slice(0, 2);
    expect(refusal(s, 0, { t: 'loadout', kinds: [kind, ...others], looks: [missing, null, null] })).toBe('That emote has no such variant.');
  });

  it('opens again for both when either ages up', () => {
    const s = newGame();
    readyBoth(s);
    s.players[1].xp = 999999;
    step(s, [{ who: 1, cmd: { t: 'ageUp' } }]);
    expect(s.draft).toEqual({ left: s.draftTicks, waiting: [0, 1], cause: 1 });
    expect(s.players[1].loadout).toEqual(defaultLoadout(1));
    expect(s.players[0].age).toBe(0);
  });
});
