/**
 * What changed in each VOD rules version (VOD_RULES in src/sim/vod.ts). With a balance
 * patch: bump VOD_RULES and add its notes at the top. Players see new notes once, on
 * the menu; old online runs end, since lines only meet lines on the same rules.
 *
 * Each change is one row in the dialog, in this order: `who` is the emote (or item) whose
 * picture leads the row, `label` what the row is about (default `who`), `kind` its mark,
 * `text` the change in a few words.
 */
export type ChangeKind = 'up' | 'down' | 'new' | 'fix' | 'note';
export type Change = { kind: ChangeKind; who?: string; label?: string; text: string };
export type Patch = { rules: number; date: string; title: string; changes: Change[] };

const ENDED: Change = { kind: 'note', text: 'Runs started before this patch have ended.' };

export const PATCHES: Patch[] = [
  {
    rules: 4,
    date: '17 December 2026',
    title: 'Fair seats, Pepe lines and cheaper items',
    changes: [
      { kind: 'fix', text: 'When both lines act at once, who goes first is drawn for each battle. Your line always went first before, which won it about 5 battles in 100 more than it should have.' },
      { kind: 'up', who: 'PEPE', label: 'Pepe class', text: '4 Pepes +2/+3, 6 Pepes +3/+5.' },
      { kind: 'up', who: 'BLICKY', text: '10/15/20 damage to the last enemy.' },
      { kind: 'up', who: 'GLIZZY', text: 'Every friend +2/+2 at the start of battle (L2 +3/+3, L3 +4/+4).' },
      { kind: 'down', who: 'Susge', text: 'Sus is +1 damage taken (L3 +2).' },
      { kind: 'down', label: 'Pride class', text: '4 Pride emotes +2/+3.' },
      { kind: 'new', who: 'BLADE', label: 'Items', text: 'Have eras like emotes, by when they came to destiny.gg: BLADE from the start, Clap, RapThis and ApeHands from Igor, Chatting, SoyPoint and CheckEm from cyver, TeaTime and ZoomerSippy from PRSEK. They cost 2 gold.' },
      { kind: 'up', who: 'ZoomerSippy', text: '+5 health.' },
      { kind: 'up', who: 'TeaTime', text: 'Heals 5 after each turn.' },
      { kind: 'new', text: 'CPU lines in rounds 1 to 3 have one emote less, so a run starts gentler. CPUs relearned how to shop for these rules.' },
      { kind: 'new', text: 'CPUs from round 4 on each have a way of playing: Yee or Pepe stackers, holiday lines, item hoarders, one big tank and more. Their card says which.' },
      { kind: 'new', who: 'YEE', text: 'Two new CPU players, a Yee loyalist and a Pepe loyalist.' },
      { kind: 'fix', text: 'The Shop label no longer hides under a holiday tape on wide screens.' },
      { kind: 'new', label: 'Daily challenge', text: 'Everyone gets the same shop and meets the same CPU lines, one go a day, ranked on the daily board.' },
      { kind: 'new', label: 'Boards', text: "Today's daily, and this season's best runs with a YEE vs PEPE tally. Tick Hide me from boards to stay off them." },
      { kind: 'new', who: 'REE', text: 'Emotes move like they do on destiny.gg: cards play when they arrive or merge and loop when you hover or pick them, and fighters idle in battle.' },
      { kind: 'new', label: 'Battles', text: '1× is slower, so you can follow each blow. Bigger hits wind up longer, land harder and shake more. Tap the line under the battle (or press L) for the whole log.' },
      { kind: 'new', label: 'Battles', text: 'The log says whose emote did what: "Their PARDNER shoots the last enemy."' },
      { kind: 'new', label: 'Shop', text: 'cyver and PRSEK emotes make an entrance when you buy them: lifted, slammed into place, dust and a thud.' },
      { kind: 'new', label: 'Losses', text: 'The enemies left standing throw themselves at the life you lose.' },
      { kind: 'new', label: 'Shop', text: 'End turn glows when there is no gold left to spend. Cards lean the way you drag them and lift under the mouse.' },
      { kind: 'new', label: 'Compendium', text: 'On the menu: every emote, item, class and duo you have seen, with the keywords explained.' },
      { kind: 'new', label: 'Credits', text: 'On the menu: who destiny.gg credits for each emote picture (also in the compendium), and the music, voices and fonts. Music and voice lines are AI-generated.' },
      { kind: 'new', label: 'Shop', text: 'Drop an emote onto another, or between two, and it goes in there: the rest shift over. The same emote still merges.' },
      { kind: 'new', label: 'Sound', text: 'New sounds, still all made in code: harder hits, a heavy thud for big blows, and the shop has its own (buy, move, roll, sell and coin, merge, level up).' },
      { kind: 'new', label: 'Sound', text: 'Sounds follow the game: a hit sounds as big as its damage and from where it lands, knockout streaks climb, later eras ring brighter, merges rise with each copy, level 3 gets a bigger fanfare, and a sale rings once per gold.' },
      { kind: 'new', label: 'Sound', text: 'Hits sound like their era: wood and stone in Ancient, metal in Igor, digital in cyver, electric in PRSEK.' },
      { kind: 'new', label: 'Your card', text: 'Pick a picture emote and a background for your card from the menu. Signed in, it shows your destiny.gg profile with them, and the players who meet your line see it. Name your team when you end your first turn; it stays for the run.' },
      { kind: 'new', label: 'Lineup', text: 'Before each battle both cards show in full with the team names called out. Tap a name tag in battle to open its card.' },
      { kind: 'new', label: 'Share', text: 'Share on the result copies a link that plays the battle for anyone.' },
      { kind: 'new', label: 'Compendium', text: 'Also in the shop, at the top (or press C).' },
      { kind: 'new', label: 'Tournament', text: 'On the menu: 12 players at once, starting when the lobby is full. A shop clock each round, everyone left meets someone else left, last one standing wins. The winner gets a Trophy win mark, the top three a Podium ribbon card. Copy the link to fill it faster.' },
      { kind: 'new', label: 'Lobby', text: 'The tournament lobby has its own page and link. Once you join you see who else is in.' },
      { kind: 'new', label: 'Your card', text: 'Try any piece on before you have it: it shows on your card, the desk and in a test battle, and only what you have earned is kept.' },
      { kind: 'fix', label: 'Keys', text: 'Enter on a focused button (Roll, an emote) no longer ends the turn too, and an empty spot on your line takes Enter, so a run can be played from the keyboard.' },
      { kind: 'fix', label: 'New run', text: 'Asks before giving up the run you\u2019re in.' },
      { kind: 'fix', label: 'Phones', text: 'The menu scrolls on small phones held sideways (the Tournament card was out of reach), and the turn-your-phone screen has a way back to the menu.' },
      { kind: 'new', label: 'Ready check', text: 'When the tournament lobby fills, anyone who joined more than 2 minutes before has 30 seconds to press Ready, or loses their seat. Rounds don\u2019t wait for a player whose page has closed, and two rounds in a row without moves is out, in last place.' },
      { kind: 'new', label: 'Lobby alert', text: 'Waiting in the tournament lobby, you hear when it starts even with the tab in the background, and can ask for a notification.' },
      { kind: 'note', label: 'Beta', text: 'Card pieces and how they\u2019re earned may still change while the game is in beta, including ones already earned.' },
      { kind: 'new', label: 'History', text: 'Signed in, History on the menu lists who you met and who met your lines while you were away, and either battle can be watched again.' },
      { kind: 'note', label: 'Daily', text: 'The daily now turns over at midnight US Eastern time, by the server\u2019s clock, with a countdown on the menu.' },
      { kind: 'new', label: 'Your side', text: 'Earn how your side of the battle looks: the page under your line, how your emotes arrive and leave, your ink, your win mark and a lineup taunt. Your desk gets a toy and tape too. See the Battle and Desk tabs on your card.' },
      { kind: 'new', label: 'Earned cards', text: 'Card backgrounds and pictures are earned now, never sold: goals, drops after good runs, and the rarest for placing first. Your card shows what is locked and how to get it. Cards start over at plain.' },
      { kind: 'new', label: 'Sound', text: 'A Sound button in the shop and in battle, and the announcer has its own volume.' },
      { kind: 'note', label: 'Team name', text: 'Three words offered for each half, like Super Auto Pets, not the whole list.' },
      { kind: 'fix', label: 'Enter', text: 'Enter on the first End turn opens the team name and a second Enter fights, even after clicking a word.' },
      { kind: 'fix', label: 'Daily', text: 'A finished daily no longer offers New run, which started an ordinary run in its place.' },
      { kind: 'new', label: 'Polish', text: 'Abilities go off with an ink burst and a chime, holiday cards catch the light, gold counts into your purse, and the shop page has a die and a pen to fiddle with.' },
      ENDED,
    ],
  },
  {
    rules: 3,
    date: '17 December 2026',
    title: 'The first balance patch',
    changes: [
      { kind: 'note', text: 'Tested by bots that taught themselves the game over thousands of runs.' },
      { kind: 'up', who: 'YEE', label: 'Yee class', text: 'Yee emotes no longer need a full Yee line.' },
      { kind: 'up', who: 'YAM', text: 'Always grows, twice as fast with another Yee.' },
      { kind: 'up', who: 'diNOWAY', text: 'Counts itself.' },
      { kind: 'up', who: 'TeddYEE', text: 'Gives Yee friends attack too.' },
      { kind: 'up', who: 'FeelsPeekMan', text: 'Copies health as well.' },
      { kind: 'up', who: 'KYEK', text: 'Cheers every friend.' },
      { kind: 'up', who: 'CORNPOP', text: 'Also hits the enemy it pulls.' },
      { kind: 'up', who: 'FISHIES', text: 'Also cheers when bought.' },
      { kind: 'up', who: 'GLIZZY', text: 'Now at the start of battle too.' },
      { kind: 'up', who: 'ChokeDank', text: 'Works even if it falls in the same clash, as do PepoPunch, SMASHit and BONK.' },
      { kind: 'up', who: 'GRUG', text: 'Stronger, as are SWEATSTINY, Klappa, OBJECTION, LETHIMCOOK, SNIFFA, omgBruh and BLICKY.' },
      { kind: 'down', who: 'SCHIZO', text: 'Hits for a third of its attack.' },
      { kind: 'down', who: 'temmieDank', text: 'Passes on a third (two thirds at L3).' },
      { kind: 'down', who: 'NAILS', text: 'Hits back for 1/2/3.' },
      { kind: 'down', who: 'guh', text: 'smolguh is 1/1, 2/2, 3/3.' },
      { kind: 'down', who: 'Smadge', text: 'Grows at most 3 times.' },
      { kind: 'down', who: 'REE', text: 'Goes off once at level 1.' },
      { kind: 'up', who: 'Clap', label: 'Items', text: 'Clap +2/+2, RapThis +1/+1, TeaTime heals 3, BLADE +4 attack.' },
      { kind: 'new', text: 'CPU opponents shop and line up like the best bot, so they play more like people do.' },
      ENDED,
    ],
  },
  {
    rules: 2,
    date: '17 December 2026',
    title: 'Duos',
    changes: [
      { kind: 'new', who: 'PARDNER', label: 'Duos', text: 'Some emotes stand stronger next to one particular other emote, the way they combine in chat. A card says when an emote has a duo; who with, you find out in a battle.' },
      ENDED,
    ],
  },
  {
    rules: 1,
    date: '17 December 2026',
    title: 'The beta',
    changes: [
      { kind: 'new', text: 'Signed in, your line fights other players\u2019 lines from the same round, and theirs fight yours; signed out, you play CPU lines.' },
      { kind: 'new', text: '57 emotes in four eras, nine held items, Yee, Pepe and holiday classes.' },
      { kind: 'note', text: 'Balance changes come every two weeks or so, from how the lines do. Send bugs and emote ideas with Feedback.' },
    ],
  },
];
