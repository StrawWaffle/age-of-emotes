import { describe, expect, it } from 'vitest';
import { AGES } from './roster';
import {
  cpuTeam, finishRound, levelOf, newRun, runBattle, topEra, vodApply, VOD_GOLD, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type Team, type VodUnit,
} from './vod';

const unit = (emote: string, era = 0, copies = 1): VodUnit => ({ emote, era, copies, item: null });
const team = (...us: (VodUnit | null)[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)];
const empty = team();

describe('VOD shop', () => {
  it('opens with gold and an Ancient shop', () => {
    const run = newRun(1);
    expect(run.gold).toBe(VOD_GOLD);
    expect(run.shop).toHaveLength(3);
    expect(run.shop.every((o) => o.era === 0)).toBe(true);
    expect(run.item).not.toBeNull();
    expect(topEra(3)).toBe(1);
    expect(topEra(7)).toBe(3);
  });

  it('buys, merges copies and rewards a level-up with a later era', () => {
    const run = newRun(2);
    const emote = run.shop[0]!.emote;
    run.shop = [0, 1, 2].map(() => ({ emote, era: 0, frozen: false }));
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBeNull();
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBeNull();
    expect(run.team[0]!.copies).toBe(2);
    expect(run.gold).toBe(VOD_GOLD - 6);
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBeNull();
    expect(levelOf(run.team[0]!.copies)).toBe(2);
    // The reward is from the era after the shop's highest.
    expect(run.shop.at(-1)!.era).toBe(1);
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBe('Emotes cost 3 gold.');
  });

  it('refuses a different emote on a taken slot, merges by moving', () => {
    const run = newRun(3);
    run.shop = [{ emote: 'GRUG', era: 0, frozen: false }, { emote: 'BOOMER', era: 0, frozen: false }, { emote: 'GRUG', era: 0, frozen: false }];
    vodApply(run, { t: 'buy', offer: 0, slot: 0 });
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBe('That slot is taken.');
    vodApply(run, { t: 'buy', offer: 1, slot: 1 });
    expect(run.team[1]!.emote).toBe('GRUG');
    expect(vodApply(run, { t: 'move', from: 1, to: 0 })).toBeNull();
    expect(run.team[0]!.copies).toBe(2);
    expect(run.team[1]).toBeNull();
  });

  it('sells for its level and keeps frozen offers through a roll', () => {
    const run = newRun(4);
    vodApply(run, { t: 'buy', offer: 0, slot: 0 });
    const kept = run.shop[0]!.emote;
    vodApply(run, { t: 'freeze', offer: 0 });
    vodApply(run, { t: 'roll' });
    expect(run.shop[0]!.emote).toBe(kept);
    expect(run.shop[0]!.frozen).toBe(true);
    const gold = run.gold;
    vodApply(run, { t: 'sell', slot: 0 });
    expect(run.gold).toBe(gold + 1);
  });

  it('puts a holiday on an emote', () => {
    const run = newRun(5);
    vodApply(run, { t: 'buy', offer: 0, slot: 2 });
    const id = run.item!.id;
    expect(vodApply(run, { t: 'buyItem', slot: 0 })).toBe('Put it on an emote.');
    expect(vodApply(run, { t: 'buyItem', slot: 2 })).toBeNull();
    expect(run.team[2]!.item).toBe(id);
  });

  it('replays the same from a seed', () => {
    expect(cpuTeam(77, 8, 3)).toEqual(cpuTeam(77, 8, 3));
    expect(newRun(9).shop).toEqual(newRun(9).shop);
  });
});

describe('VOD battle', () => {
  const a = team(unit('BOOMER'), unit('GRUG'), unit('Klappa'));
  const b = team(unit('GODSTINY'), unit('DuckerZ'), unit('Abathur'));

  it('is the same from either side', () => {
    for (const lanes of [1, 3] as const) {
      const ab = runBattle(a, b, lanes);
      const ba = runBattle(b, a, lanes);
      expect(ab.ticks).toBe(ba.ticks);
      expect(ab.winner === null ? null : 1 - ab.winner).toBe(ba.winner);
      expect([...ab.hpLeft].reverse()).toEqual(ba.hpLeft);
    }
  });

  it('beats an empty team at once, and two empty teams draw', () => {
    expect(runBattle(a, empty, 1).winner).toBe(0);
    expect(runBattle(empty, empty, 1).winner).toBeNull();
    expect(runBattle(a, a, 1).winner).toBeNull();
  });

  it('with three lanes, more lanes won wins', () => {
    // Top and middle lanes against nobody; the bottom lane loses to a merged heavy.
    const mine = team(unit('GRUG'), null, unit('GRUG'), null, unit('Klappa'), null);
    const theirs = team(null, null, null, null, unit('GODSTINY', 0, 6), null);
    const r = runBattle(mine, theirs, 3);
    expect(r.laneWinners).toEqual([0, 0, 1]);
    expect(r.winner).toBe(0);
  });

  it('order in the lane matters', () => {
    const tankFirst = team(unit('BOOMER'), unit('Klappa'), unit('Klappa'));
    const tankLast = team(unit('Klappa'), unit('Klappa'), unit('BOOMER'));
    const r = runBattle(tankFirst, tankLast, 1);
    expect(r.winner).not.toBeNull();
  });
});

describe('VOD run', () => {
  it('ends at ten wins or no lives', () => {
    const win = newRun(10);
    win.team[0] = unit(AGES[3]!.pool.heavy[0]!, 3, 6);
    for (let i = 0; i < VOD_WINS; i++) finishRound(win, empty, 'nobody');
    expect(win.over).toBe('won');
    expect(win.round).toBe(VOD_WINS + 1);

    const lose = newRun(11);
    for (let i = 0; i < VOD_LIVES; i++) finishRound(lose, team(unit('GRUG')), 'somebody');
    expect(lose.over).toBe('lost');
    expect(lose.history.every((h) => h.outcome === 'loss')).toBe(true);
    expect(vodApply(lose, { t: 'roll' })).toBe('The run is over.');
  });

  it('a new round brings fresh gold and a bigger shop later', () => {
    const run = newRun(12);
    vodApply(run, { t: 'roll' });
    finishRound(run, empty, 'x');
    finishRound(run, empty, 'x');
    expect(run.round).toBe(3);
    expect(run.gold).toBe(VOD_GOLD);
    expect(run.shop).toHaveLength(4);
    expect(run.shop.some((o) => o.era <= 1)).toBe(true);
  });
});
