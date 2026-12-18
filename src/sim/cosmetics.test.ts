import { describe, expect, test } from 'vitest';
import { DEFAULT_CARD } from './card';
import { cardOwned, COSMETICS, newlyOwned, NO_PROGRESS, owned, rollDrop } from './cosmetics';

describe('earned card picks', () => {
  test('a new player has the starters only', () => {
    const have = owned(NO_PROGRESS);
    expect([...have].sort()).toEqual(['arena:page', 'bg:lined', 'bg:plain', 'entrance:walk', 'ink:black', 'ko:fly', 'tape:none', 'toy:die', 'win:stars']);
    expect(cardOwned(DEFAULT_CARD, NO_PROGRESS)).toBe(true);
    expect(cardOwned({ ...DEFAULT_CARD, photo: 'YEE' }, NO_PROGRESS)).toBe(false);
    expect(cardOwned({ ...DEFAULT_CARD, taunt: 'YEE' }, NO_PROGRESS)).toBe(false);
    expect(cardOwned({ ...DEFAULT_CARD, arena: 'desk' }, NO_PROGRESS)).toBe(false);
  });

  test('goals unlock as progress grows, and a picture once it has won', () => {
    const p = { ...NO_PROGRESS, battles: 5, battleWins: 1, wonWith: ['YEE', 'BLADE'] };
    expect(newlyOwned(NO_PROGRESS, p).sort()).toEqual(['bg:grid', 'entrance:drop', 'ink:blue', 'photo:BLADE', 'photo:YEE', 'tape:masking', 'taunt:YEE', 'win:sticker']);
  });

  test('the daily first place is exclusive and never drops', () => {
    const gold = COSMETICS.find((c) => c.id === 'bg:gold')!;
    expect(gold.exclusive).toBe(true);
    expect(gold.drop).toBeUndefined();
    expect(owned({ ...NO_PROGRESS, dailyFirsts: 1 }).has('bg:gold')).toBe(true);
  });

  test('drops: none under 3 wins, only unowned drop pieces, nothing when all are owned', () => {
    expect(rollDrop(NO_PROGRESS, 2, () => 0)).toBeNull();
    const got = rollDrop(NO_PROGRESS, 5, () => 0)!;
    expect(COSMETICS.find((c) => c.id === got)?.drop).toBe(true);
    const all = COSMETICS.filter((c) => c.drop).map((c) => c.id);
    expect(rollDrop({ ...NO_PROGRESS, given: all }, 10, () => 0)).toBeNull();
  });
});
