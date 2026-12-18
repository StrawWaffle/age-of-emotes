// Stored lines, shared battles and replays all assume the sim plays the same within one
// rules number. This pins it: seeded runs are played through and every outcome hashed. When
// the hash changes, battles changed, so VOD_RULES must go up (and the hash with it).
// Plus a fuzz over random lines: no throws, battles end, stats stay in range, and the
// frame-recording and mirrored versions of a battle agree with the plain one.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  cpuShop, cpuTeam, finishRound, MAX_TURNS, newRun, opponentSeed, runBattle, STAT_CAP, VOD_RULES, VOD_SLOTS,
  type Team, type VodUnit,
} from './vod';
import { ITEM_IDS, VOD_ROSTER } from './vod-roster';

/** The hash of 40 CPU-played runs on these rules. Change it only together with VOD_RULES. */
const PINNED = { rules: 6, hash: '25f0606efc7eb7e7' };

function playedRuns() {
  const h = createHash('sha256');
  for (let seed = 1; seed <= 40; seed++) {
    const run = newRun(seed * 7919);
    while (!run.over && run.round <= 30) {
      cpuShop(run);
      const foe = cpuTeam(opponentSeed(run), run.round);
      const { result, battle } = finishRound(run, foe.team, foe.name, false);
      h.update(JSON.stringify([seed, run.round, result.outcome, battle.turns, battle.hpLeft, run.team, run.gold]));
    }
  }
  return h.digest('hex').slice(0, 16);
}

describe('VOD sim is pinned to its rules number', () => {
  it('plays the same as when VOD_RULES was last bumped', () => {
    const hash = playedRuns();
    expect(`rules ${VOD_RULES}: ${hash}`, 'Battles came out differently: bump VOD_RULES (src/sim/vod.ts) and set PINNED here to the new rules and hash')
      .toBe(`rules ${PINNED.rules}: ${PINNED.hash}`);
  });
});

/** mulberry32, for the fuzz only. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomTeam(r: () => number): Team {
  const looks = [null, null, null, 'christmas', 'halloween', 'pride'] as const;
  const n = 1 + Math.floor(r() * VOD_SLOTS);
  const units: (VodUnit | null)[] = Array.from({ length: n }, () => ({
    emote: VOD_ROSTER[Math.floor(r() * VOD_ROSTER.length)]!.emote,
    copies: 1 + Math.floor(r() * 7),
    look: looks[Math.floor(r() * looks.length)]!,
    item: r() < 0.3 ? ITEM_IDS[Math.floor(r() * ITEM_IDS.length)]! : null,
    atk: Math.floor(r() * 6), hp: Math.floor(r() * 6), copy: null,
  }));
  return [...units, ...Array(VOD_SLOTS - n).fill(null)] as Team;
}

describe('VOD battle fuzz', () => {
  it('every emote in random lines: no throws, an end, stats in range, recording and mirroring agree', () => {
    const r = rng(12345);
    const seen = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const a = randomTeam(r);
      const b = randomTeam(r);
      for (const u of [...a, ...b]) if (u) seen.add(u.emote);
      const seed = Math.floor(r() * 2 ** 31);
      const plain = runBattle(a, b, seed, false);
      const rec = runBattle(a, b, seed, true);
      expect(plain.turns).toBeLessThanOrEqual(MAX_TURNS);
      expect([rec.winner, rec.turns, rec.hpLeft]).toEqual([plain.winner, plain.turns, plain.hpLeft]);
      // The same battle from the other side: sides swapped, the result swapped.
      const flip = runBattle(b, a, seed, false, true);
      expect(flip.winner).toBe(plain.winner === null ? null : plain.winner === 0 ? 1 : 0);
      expect(flip.hpLeft).toEqual([plain.hpLeft[1], plain.hpLeft[0]]);
      for (const f of rec.frames) for (const side of f.lines) for (const u of side) {
        expect(u.atk).toBeGreaterThanOrEqual(0);
        expect(u.atk).toBeLessThanOrEqual(STAT_CAP);
        expect(u.hp).toBeLessThanOrEqual(STAT_CAP);
      }
    }
    expect(seen.size).toBe(VOD_ROSTER.length);
  });
});
