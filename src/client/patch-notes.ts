/**
 * What changed in each VOD rules version (VOD_RULES in src/sim/vod.ts). With a balance
 * patch: bump VOD_RULES and add its notes at the top. Players see new notes once, on
 * the menu; old online runs end, since lines only meet lines on the same rules.
 */
export const PATCHES: { rules: number; date: string; notes: string[] }[] = [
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
