import { describe, expect, it } from 'vitest';
import { lookupTeam, teamFromCounts } from './team';

describe('teamFromCounts', () => {
  it('needs three out of four to pick a side', () => {
    expect(teamFromCounts(3, 1)).toBe('yee');
    expect(teamFromCounts(1, 3)).toBe('pepe');
    expect(teamFromCounts(2, 1)).toBe(null);
    expect(teamFromCounts(0, 0)).toBe(null);
  });
});

describe('lookupTeam', () => {
  const answer = (body: unknown, ok = true) =>
    (async () => new Response(JSON.stringify(body), { status: ok ? 200 : 503 })) as unknown as typeof fetch;

  it('reads the last 12 months', async () => {
    const body = { windows: { all: { yee: 900, pepe: 10 }, '12m': { yee: 5, pepe: 40 } } };
    expect(await lookupTeam('http://archive', 'Someone', answer(body))).toBe('pepe');
  });

  it('says nothing (undefined) when the archive fails, so the stored team stays', async () => {
    expect(await lookupTeam('http://archive', 'Someone', answer({}, false))).toBeUndefined();
    expect(await lookupTeam('http://archive', 'Someone', answer({ windows: {} }))).toBeUndefined();
  });

  it('gives no team for a name destiny.gg would not allow', async () => {
    expect(await lookupTeam('http://archive', 'dev:x', answer({}))).toBe(null);
  });
});
