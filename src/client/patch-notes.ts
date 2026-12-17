/**
 * What changed in each VOD rules version (VOD_RULES in src/sim/vod.ts). With a balance
 * patch: bump VOD_RULES and add its notes at the top. Players see new notes once, on
 * the menu; old online runs end, since lines only meet lines on the same rules.
 */
export const PATCHES: { rules: number; date: string; notes: string[] }[] = [
  {
    rules: 4,
    date: '17 December 2026',
    notes: [
      'Fairer battles: when both lines act at once, who goes first is now drawn for each battle. Before, your line always went first, which won it about 5 battles in 100 more than it should have.',
      'Stronger: Pepe classes (4 Pepes +2/+3, 6 Pepes +3/+5). BLICKY hits for 8/12/16. GLIZZY gives every friend +2/+2 (L2 +3/+3, L3 +4/+4). FISHIES grows with its level (L2 +2/+3, L3 +3/+4).',
      'Items: they cost 2 gold now.',
      'The CPU lines of rounds 1 to 3 have one emote less, so a new run starts a bit gentler.',
      'Runs started before this patch have ended.',
    ],
  },
  {
    rules: 3,
    date: '17 December 2026',
    notes: [
      'The first balance patch, tested by bots that taught themselves the game over thousands of runs.',
      'Weaker: SCHIZO hits for a third of its attack. temmieDank passes on a third (two thirds at level 3). NAILS hits back for 1/2/3. guh\u2019s smolguh is 1/1, 2/2, 3/3. Susge makes Sus +1/+2/+3. Smadge grows at most 3 times. REE goes off once at level 1.',
      'Stronger: Yee emotes no longer need a full Yee line. YAM always grows (twice as fast with another Yee), diNOWAY counts itself, TeddYEE gives Yee friends attack too, FeelsPeekMan copies health as well, KYEK cheers every friend.',
      'Stronger: GRUG, SWEATSTINY, Klappa, OBJECTION, LETHIMCOOK, CORNPOP (hits who it pulls), FISHIES (also when bought), SNIFFA, omgBruh, BLICKY, GLIZZY (now at the start of battle too) and ChokeDank. ChokeDank, PepoPunch, SMASHit and BONK work even if they fall in the same clash.',
      'Items: Clap +2/+2, RapThis +1/+1, TeaTime heals 3, BLADE +4 attack.',
      'CPU opponents now shop and line up like the best bot, so they play more like people do.',
      'Runs started before this patch have ended.',
    ],
  },
  {
    rules: 2,
    date: '17 December 2026',
    notes: [
      'Duos: some emotes stand stronger next to one particular other emote, the way they combine in chat. PARDNER and YEEHAW have company now. A card says when an emote has a duo; who with, you find out in a battle.',
      'Runs started before this patch have ended.',
    ],
  },
  {
    rules: 1,
    date: '17 December 2026',
    notes: [
      'The beta. Signed in, your line fights other players\u2019 lines from the same round, and theirs fight yours; signed out, you play CPU lines.',
      '57 emotes in four eras, nine held items, Yee, Pepe and holiday classes.',
      'Balance changes come every two weeks or so, from how the lines do. Send bugs and emote ideas with Feedback.',
    ],
  },
];
