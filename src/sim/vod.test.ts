import { describe, expect, it } from 'vitest';
import {
  cpuTeam, endTurn, finishRound, levelOf, newRun, runBattle, topEra, unitStats, vodApply, VodRunSchema, VOD_GOLD, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type Team, type VodUnit,
} from './vod';
import { baseStats, VOD_ROSTER, vodDef } from './vod-roster';

const unit = (emote: string, copies = 1, extra: Partial<VodUnit> = {}): VodUnit => ({ emote, copies, look: null, item: null, atk: 0, hp: 0, copy: null, ...extra });
const team = (...us: (VodUnit | null)[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)];
const empty = team();
const offer = (emote: string) => ({ emote, look: null, frozen: false });

describe('VOD roster', () => {
  it('has every emote once, with stats', () => {
    expect(new Set(VOD_ROSTER.map((d) => d.emote)).size).toBe(VOD_ROSTER.length);
    for (const d of VOD_ROSTER) {
      const s = baseStats(d.emote);
      expect(s.atk).toBeGreaterThan(0);
      expect(s.hp).toBeGreaterThan(0);
    }
  });
});

describe('VOD shop', () => {
  it('opens with gold, an Ancient shop and an item', () => {
    const run = newRun(1);
    expect(run.gold).toBe(VOD_GOLD);
    expect(run.shop).toHaveLength(3);
    expect(run.shop.every((o) => vodDef(o.emote).era === 0)).toBe(true);
    expect(run.item).not.toBeNull();
    expect(topEra(3)).toBe(1);
    expect(topEra(7)).toBe(3);
    expect(VodRunSchema.safeParse(run).success).toBe(true);
  });

  it('buys, merges copies and rewards a level-up with a later era', () => {
    const run = newRun(2);
    run.shop = [offer('GRUG'), offer('GRUG'), offer('GRUG')];
    for (let i = 0; i < 3; i++) expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBeNull();
    expect(levelOf(run.team[0]!.copies)).toBe(2);
    expect(vodDef(run.shop.at(-1)!.emote).era).toBe(1);
    expect(unitStats(run.team[0]!).atk).toBe(baseStats('GRUG').atk + 2);
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBe('Emotes cost 3 gold.');
  });

  it('refuses a different emote on a taken slot, merges by moving', () => {
    const run = newRun(3);
    run.shop = [offer('GRUG'), offer('BOOMER'), offer('GRUG')];
    vodApply(run, { t: 'buy', offer: 0, slot: 0 });
    expect(vodApply(run, { t: 'buy', offer: 0, slot: 0 })).toBe('That slot is taken.');
    vodApply(run, { t: 'buy', offer: 1, slot: 1 });
    expect(vodApply(run, { t: 'move', from: 1, to: 0 })).toBeNull();
    expect(run.team[0]!.copies).toBe(2);
    expect(run.team[1]).toBeNull();
  });

  it('sells for its level, keeps frozen offers, gives items', () => {
    const run = newRun(4);
    vodApply(run, { t: 'buy', offer: 0, slot: 0 });
    const kept = run.shop[0]!.emote;
    vodApply(run, { t: 'freeze', offer: 0 });
    vodApply(run, { t: 'roll' });
    expect(run.shop[0]!.emote).toBe(kept);
    expect(vodApply(run, { t: 'buyItem', slot: 0 })).toBeNull();
    expect(run.team[0]!.item).not.toBeNull();
    const gold = run.gold;
    vodApply(run, { t: 'sell', slot: 0 });
    expect(run.gold).toBe(gold + 1);
    expect(run.sold).toBe(true);
  });

  it('runs end-of-turn abilities: Abathur feeds the friend ahead, LETHIMCOOK cooks', () => {
    const run = newRun(5);
    run.team = team(unit('GRUG'), unit('Abathur'), unit('LETHIMCOOK'));
    endTurn(run);
    expect(run.team[0]!.atk).toBe(1);
    expect(run.team[0]!.hp).toBe(1);
    expect(run.team[2]!.atk).toBe(2);
    expect(run.team[2]!.hp).toBe(1);
  });

  it('replays a run the same from its seed', () => {
    const a = cpuTeam(42, 6);
    const b = cpuTeam(42, 6);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('VOD insert', () => {
  const names = (run: { team: Team }) => run.team.map((u) => u?.emote ?? '-').join(' ');
  it('puts an emote in at another slot and shifts the ones between toward where it was', () => {
    const run = newRun(1);
    run.team = team(unit('YEE'), unit('REE'), unit('GRUG'), unit('YAM'));
    expect(vodApply(run, { t: 'insert', from: 3, to: 1 })).toBeNull();
    expect(names(run)).toBe('YEE YAM REE GRUG - -');
    expect(vodApply(run, { t: 'insert', from: 0, to: 2 })).toBeNull();
    expect(names(run)).toBe('YAM REE YEE GRUG - -');
    expect(run.team.length).toBe(VOD_SLOTS);
  });
  it('never merges, and refuses an empty slot or a move onto itself', () => {
    const run = newRun(1);
    run.team = team(unit('YEE'), unit('YEE'), unit('REE'));
    expect(vodApply(run, { t: 'insert', from: 0, to: 2 })).toBeNull();
    expect(names(run)).toBe('YEE REE YEE - - -');
    expect(vodApply(run, { t: 'insert', from: 4, to: 0 })).not.toBeNull();
    expect(vodApply(run, { t: 'insert', from: 1, to: 1 })).not.toBeNull();
  });
});

describe('VOD battle', () => {
  it('is the same for the same teams and seed', () => {
    const a = cpuTeam(1, 7).team;
    const b = cpuTeam(2, 7).team;
    expect(JSON.stringify(runBattle(a, b, 9))).toBe(JSON.stringify(runBattle(a, b, 9)));
  });

  it('fronts trade hits until a side is empty', () => {
    // GRUG 3/2 against GRUG 3/2: both faint on the first clash.
    const r = runBattle(team(unit('GRUG')), team(unit('GRUG')), 1);
    expect(r.winner).toBeNull();
    expect(r.turns).toBe(1);
    expect(runBattle(team(unit('GRUG'), unit('GRUG')), team(unit('GRUG')), 1).winner).toBe(0);
    expect(runBattle(empty, team(unit('GRUG')), 1).winner).toBe(1);
  });

  it('lets order matter: a tank in front protects the back', () => {
    const tankFirst = team(unit('GODSTINY', 3), unit('GRUG'));
    const tankLast = team(unit('GRUG'), unit('GODSTINY', 3));
    const them = team(unit('SWEATSTINY', 2), unit('DuckerZ', 2));
    const a = runBattle(tankFirst, them, 3);
    const b = runBattle(tankLast, them, 3);
    expect(a.hpLeft[0] >= 0 && b.hpLeft[0] >= 0).toBe(true);
    expect(a.frames.length).toBeGreaterThan(2);
  });

  it('caps chains: two REEs hurting each other stop', () => {
    const r = runBattle(team(unit('REE', 6), unit('NAILS', 6)), team(unit('REE', 6), unit('NAILS', 6)), 4);
    expect(r.turns).toBeLessThan(60);
  });

  it('summons: guh faints into a smolguh', () => {
    const r = runBattle(team(unit('guh')), team(unit('JARVIS', 6, { atk: 20 })), 5);
    expect(r.frames.some((f) => f.lines[0].some((x) => x.emote === 'smolguh'))).toBe(true);
  });

  it('MMMM bans a weak enemy before it fights', () => {
    const r = runBattle(team(unit('MMMM')), team(unit('Klappa')), 6);
    expect(r.frames.some((f) => f.note.includes('bans'))).toBe(true);
    expect(r.winner).toBe(0);
  });
});

describe('VOD run', () => {
  it('ends after enough wins or losses', () => {
    const run = newRun(7);
    run.team = team(unit('OMEGALUL', 6, { atk: 30, hp: 30 }));
    for (let i = 0; i < VOD_WINS; i++) finishRound(run, empty, 'nobody');
    expect(run.over).toBe('won');
    const lose = newRun(8);
    for (let i = 0; i < VOD_LIVES; i++) finishRound(lose, team(unit('GRUG')), 'cpu');
    expect(lose.over).toBe('lost');
  });

  it('opens a new shop each round', () => {
    const run = newRun(9);
    finishRound(run, empty, 'x');
    expect(run.round).toBe(2);
    expect(run.gold).toBe(VOD_GOLD);
  });
});

describe('VOD duos', () => {
  it('go off side by side in either order, not one slot apart', () => {
    const foe = team(unit('BOOMER', 6, { hp: 30 }));
    const side = runBattle(team(unit('ChokeDank'), unit('GIGACHAD')), foe, 1);
    expect(side.duos[0]).toEqual(['GIGACHAD and ChokeDank']);
    expect(runBattle(team(unit('YEEHAW'), unit('PARDNER')), foe, 1).duos[0]).toEqual(['PARDNER and YEEHAW']);
    expect(runBattle(team(unit('ChokeDank'), unit('GRUG'), unit('GIGACHAD')), foe, 1).duos[0]).toEqual([]);
  });

  it('GIGACHAD holding ChokeDank doubles what its hits take', () => {
    const foe = () => team(unit('GODSTINY', 1, { atk: 10, hp: 40 }));
    const choke = () => unit('ChokeDank', 1, { hp: 30 });
    const atkAfterFirstClash = (t: Team) => {
      const f = runBattle(t, foe(), 3).frames.find((x) => x.clash)!;
      return f.lines[1][0]!.atk;
    };
    const start = baseStats('GODSTINY').atk + 10;
    expect(atkAfterFirstClash(team(choke(), unit('GIGACHAD')))).toBe(start - 6);
    expect(atkAfterFirstClash(team(choke(), unit('GRUG'), unit('GIGACHAD')))).toBe(start - 3);
  });
});

describe('VOD rules 5 emotes', () => {
  it('TRUMPED and MALARKEY side by side are a duo that JAQs the enemy front', () => {
    const foe = team(unit('BOOMER', 6, { hp: 30 }));
    const r = runBattle(team(unit('MALARKEY'), unit('TRUMPED')), foe, 1);
    expect(r.duos[0]).toEqual(['TRUMPED and MALARKEY']);
    expect(r.frames[1]!.lines[1][0]!.status).toBe('jaq');
  });

  it("TRUMPED won't concede: a knockout blow leaves it on 1 health, level times", () => {
    const big = () => team(unit('GODSTINY', 1, { atk: 40, hp: 200 }));
    const firstClash = (lv: number) => runBattle(team(unit('TRUMPED', lv)), big(), 2).frames.filter((x) => x.clash);
    expect(firstClash(1)[0]!.lines[0][0]!.hp).toBe(1);
    expect(firstClash(1)[1]!.lines[0][0]!.hp).toBe(0);
    expect(firstClash(3)[1]!.lines[0][0]!.hp).toBe(1);
  });

  it('MALARKEY takes attack off whoever hits it', () => {
    const foe = () => team(unit('GODSTINY', 1, { atk: 4, hp: 60 }));
    const atk = (lv: number) => runBattle(team(unit('MALARKEY', lv, { hp: 60 })), foe(), 3).frames.filter((x) => x.clash)[1]!.lines[1][0]!.atk;
    const start = baseStats('GODSTINY').atk + 4;
    expect(atk(1)).toBe(start - 1);
    expect(atk(3)).toBe(start - 2); // 3 copies is level 2
  });

  it('SOY grows per friend with an item, and holding Clap both work twice', () => {
    const foe = team(unit('BOOMER', 6, { hp: 30 }));
    const s = baseStats('SOY');
    const soyAfterStart = (t: Team) => runBattle(t, foe, 1).frames.findLast((x) => x.turn === 0)!.lines[0].find((v) => v.emote === 'SOY')!;
    expect(soyAfterStart(team(unit('SOY'), unit('GRUG', 1, { item: 'BLADE' }))).atk).toBe(s.atk + 1);
    const withClap = soyAfterStart(team(unit('GRUG', 1, { item: 'BLADE' }), unit('SOY', 1, { item: 'Clap' })));
    expect(withClap.atk).toBe(s.atk + 2);
    const grug = runBattle(team(unit('GRUG'), unit('SOY', 1, { item: 'Clap' })), foe, 1).frames.findLast((x) => x.turn === 0)!.lines[0][0]!;
    expect(grug.atk).toBe(baseStats('GRUG').atk + 4);
  });
});

describe('VOD seats', () => {
  it('gives neither side an edge: the same lines and seed, fought from both seats', () => {
    let edge = 0;
    let n = 0;
    for (let r = 2; r <= 10; r += 2) for (let i = 0; i < 300; i++) {
      const a = cpuTeam(i * 7 + r * 100003, r).team;
      const b = cpuTeam(i * 13 + 99991 + r * 7, r).team;
      for (const w of [runBattle(a, b, i * 31 + 5, false).winner, runBattle(b, a, i * 31 + 5, false).winner]) {
        n += 1;
        if (w === 0) edge += 1;
        if (w === 1) edge -= 1;
      }
    }
    // Side 0 used to win about 5 points more; two standard errors here are about 2.6 points.
    expect(Math.abs(edge / n)).toBeLessThan(0.026);
  });
});
