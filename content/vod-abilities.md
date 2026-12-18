# VOD mode, turn-based: roster, classes and abilities

Built 17 Dec (owner: "go ahead") from draft 2 below; changes made while building are
listed under "As built". Mark lines OK, change them, or cross them out.

Draft 2 (17 Dec) reworks the abilities after reading the Super Auto Pets wiki
(superautopets.wiki.gg: Glossary, Pets, Food Perks, Ailments, Toys, List of Strategies,
the pack pages), so they feed into each other the way pets do there, and ties each one
to what the emote means in destiny.gg chat (wiki/culture.md, emotes.md, people.md).

## As built (17 Dec)

- Balance pass with `scripts/vod-balance.ts` changed: GRUG's faint also gives +1/+2/+3
  health; OMEGALUL (a 1-attack tank, it could rarely knock anything out) now laughs when
  a friend knocks out an enemy: +2/+2 (L2 +3/+3, L3 +4/+4), at most 3 times; FeelsPeekMan
  copies the attack ahead, then +1/+2/+3; monkaGun 2/4/6 damage; Cooked makes the front
  2/4/6 enemies Cooked (1 damage after every turn) instead of all of them taking 1/2/3.
- At the same place in both lines, which side goes first is drawn by lot each battle.
- A level-up adds one emote from the next era to the shop (not a pick of two).
- In VOD a holiday variant changes the class and the picture, not the stats.
- The feud's +1 counts for all damage from a Yee or Pepe emote, abilities too.
- PepoTurtle only has a Halloween picture on destiny.gg (its Pride one is another
  emote), so that picture is its normal look and it has no variant.
- After the pass, lines holding any one emote win 35–69% of random battles; later
  rounds beat earlier ones; battles take 5–7 turns. More tuning once it's been played.

## The battle

- One line of up to 6 emotes per side. Each turn the two front emotes hit each other at
  the same time: each loses health equal to the other's attack. At 0 health it faints
  and the next one steps up. The side with emotes left wins; both gone is a draw.
- **Since rules 6 there are no roles.** Each emote has its own attack and health (in
  `src/sim/vod-roster.ts`). Only the six emotes that really shoot (Klappa, GameOfThrows,
  YEEHAW, PARDNER, monkaGun, BLICKY) have the **Shoots** keyword: from behind the front
  they chip the enemy front for 1 damage a turn. The role notes below are from before.
- Before rules 6: **Ranged** emotes that are not in front chip the enemy front each turn: 1 damage
  (2 at level 2, 3 at level 3). In front they hit normally.
- **Tanks** have the most health, **melee** the most attack for their size.
- Starting stats (attack/health) by era and role, then ±1 from chat use like Live (more
  uses: +1 health, more people using it: +1 attack):

  | Era (shop tier) | Melee | Ranged | Tank |
  |---|---|---|---|
  | Ancient | 3/2 | 2/2 | 1/4 |
  | Igor | 4/3 | 3/2 | 2/6 |
  | cyver | 5/4 | 4/3 | 3/8 |
  | PRSEK | 7/5 | 5/4 | 4/11 |

- Merging 3 copies makes level 2 and 6 make level 3, as now; each copy adds +1/+1 and
  the ability grows by level. Reaching a new level offers a pick of 2 emotes from the
  next era (Super Auto Pets does this; ours adds one now).
- The shop stays (10 gold, emotes 3, items 2 since rules 4, roll 1, freeze, sell for the level).
- One battle plays at about half a second per turn and can be skipped.

### Rules taken from Super Auto Pets

- **Shop buffs last, battle buffs don't.** "For good" means it stays on the emote; anything
  else lasts that battle. This keeps snowballing in the shop where you can see it.
- **Order you can see.** Super Auto Pets fires same-trigger abilities by attack, which
  players find fiddly. Here they go front to back; the same place on both sides fires at
  the same time, from the same picture of the board.
- **Every chain has a cap.** Anything that can trigger itself again says how often it may
  ("3 times per battle"). No stat goes over 50.
- **Causes and payoffs are different emotes.** REE and Cooked make everyone hurt; BOOMER,
  FeelsStrongMan, TeddYEE and wcat cash in on being hurt. guh and smolguh make summons;
  RaveDoge cashes in on them. That way a good line is found, not handed out.
- **Answers exist.** Snipers are beaten by health and dodges, hurt lines by mutes and
  JAQ, snowballers by OBJECTION and MMMM.

### Triggers

Buy · Sell · End of shop turn · Level-up · Start of battle · Before attack · Hurt ·
Faint · Friend faints · Knocks out · Friend ahead attacks · Friend summoned · Enemy faints

### Statuses (one per emote; a new one replaces the old)

| Status | From | Effect |
|---|---|---|
| **Muted** | NAHH | Its ability does nothing this battle. A mod's mute. |
| **JAQ'd** | PEPE | Its attack and ability deal 2 less. In chat "just asking questions" goes with PEPE (7,570 of 12,578 messages). |
| **Sus** | Susge | Takes +2 damage from every hit (more at higher levels). |
| **Cooked** | Cooked | Takes 1 damage after every turn. |
| **Banned** | MMMM | Gone for the battle. Only Bing (MMMM) bans. |

## Classes

Every emote has up to three tags: its **team** (Yee, Pepe or none), its **holiday**
(the variant you bought it as) and its **era**. Class bonuses count your line at the
start of each battle.

| Class | 2 in line | 4 in line | 6 in line |
|---|---|---|---|
| **Yee** (rare) | Yee emotes +1/+1 | Yee emotes +2/+2, and +1 more per Pepe on the other side | |
| **Pepe** (common) | Pepe emotes +1 health | Pepe emotes +2/+3 | Pepe emotes +3/+5 |
| **Christmas** | End of shop turn: a random Christmas emote +1 health for good | every Christmas emote | |
| **Halloween** | When a Halloween emote faints, 1 damage to the enemy front | 2 damage | |
| **Pride** (rare) | Start of battle: Pride emotes +2 attack | Pride emotes +2/+3 | |

**The feud.** Yee emotes deal +1 damage to Pepe emotes, and Pepe to Yee.

**Cross-team pair.** PARDNER next to YEEHAW: both +2/+2 (one of destiny.gg's own combos).

Yee has 10 emotes left on destiny.gg and none from the PRSEK era (fine, owner 17 Dec);
its bonuses are bigger and come sooner to make up for it.

## Roster

The 36 Live units, plus 9 Yee and 12 Pepe emotes: 57, and TRUMPED, SOY and MALARKEY since rules 5: 60. Live is unchanged.
Ability numbers read L1/L2/L3. The last column says what it works with.

### Ancient (from round 1)

| Emote | Role | Class | Ability | Works with |
|---|---|---|---|---|
| GRUG | melee | | Faint: the friend behind +2/+4/+6 attack and +2/+4/+6 health. | anything strong behind it |
| DuckerZ | melee | | Ducks the first 1/2/3 hits each battle. | answers snipers |
| SWEATSTINY | melee | | Before attack: +1/+1 (L2 +2/+1, L3 +2/+2), at most 4 times. | Chatting |
| Klappa | ranged | | Start of battle: throws your team's mascot (PEPE or YEE) for 1 damage at a random enemy, 2/3/4 times. | Sus |
| GameOfThrows | ranged | | Start of battle: 2/4/6 damage to the enemy with the most health. | Klappa, Susge |
| Abathur | ranged | | End of shop turn: the friend ahead +1/+1 for good (L2 the two ahead, L3 three). The evolution master. | anything at the front |
| BOOMER | tank | | Hurt: the friend behind +1/+2/+3 attack and +1 health, at most 3 times. | REE, NAILS |
| OMEGALUL | tank | | A friend knocks out an enemy: +2/+2 (L2 +3/+3, L3 +4/+4), at most 3 times. Chat's most used emote, laughing. | CINEMA, SMASHit |
| GODSTINY | tank | | Start of battle: every friend +1/+2/+3 health. | thin lines |
| YEE | melee | Yee | Start of battle: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3). The mascot. | Yee lines |
| YEEHAW | ranged | Yee | Start of battle: 2/3/4 damage to the enemy front, double to a Pepe. | PARDNER |
| PARDNER | ranged | Pepe | Start of battle: 1/2/3 damage to the last enemy, double to a Yee. | YEEHAW |
| PepeLaugh | ranged | Pepe | Enemy faints: +1/+2/+3 attack, at most 3 times. He knows something you don't. | snipers |
| REE | melee | Pepe | Hurt: 1/2/3 damage to every other emote, both sides, once (L2 and L3 twice). Rage hits everyone. | BOOMER, FeelsStrongMan, TeddYEE |

### Igor (from round 3)

| Emote | Role | Class | Ability | Works with |
|---|---|---|---|---|
| PepoPunch | melee | Pepe | Its hits also deal 1/2/3 to the enemy behind the front, even if it falls in that clash. | GIGACHAD |
| NAHH | melee | | Start of battle: mutes the enemy front (L2 the front two, L3 three). | answers start-of-battle lines |
| SMASHit | melee | | Knocks out: hits the next enemy right away, 1/2/3 times per battle, even if it fell in that clash. | Chatting (a real combo) |
| DCOLON | ranged | | Friend ahead is hurt: gives it +1/+2/+3 health, at most 3 times. | tanks in front |
| OBJECTION | ranged | | Start of battle: the enemy with the most attack −3/−6/−9 attack. | answers snowballers |
| RaveDoge | ranged | | Friend summoned: it gets +1/+1 (L2 +2/+2, L3 +3/+3), at most 4 times. | guh, smolguh, ApeHands |
| GIGACHAD | tank | | Start of battle: the friend ahead +2/+2 (L2 +4/+4, L3 +6/+6). An item he holds works twice: hands slide into his grip on destiny.gg. | every hand |
| MMMM | tank | | Start of battle: bans the enemy with the least health if it has 2/4/6 or less. Bing's signature. | Klappa, Sus |
| BINGQILIN | tank | | Faint: the friend behind +3/+6/+9 health. | GRUG in front of it |
| YeeLaugh | ranged | Yee | Enemy Pepe faints: every Yee friend +1/+1, at most 3 times. | the feud |
| YAM | tank | Yee | End of shop turn: +1/+2 for good (L2 +2/+3, L3 +3/+4), twice that with another Yee. | Yee lines |
| FeelsPeekMan | melee | Yee | Start of battle: copies the attack and health of the friend ahead if higher, then +1/+2/+3 attack. | GIGACHAD ahead |
| PEPE | tank | Pepe | Start of battle: just asking questions: JAQs the enemy front (L2 two, L3 three). | answers hurt lines |
| NODDERS | melee | Pepe | Friend ahead attacks: +1/+1 (L2 +2/+2, L3 +3/+3). | a tank ahead |
| FeelsStrongMan | melee | Pepe | Hurt: +3/+6/+9 attack, once (L2 twice, L3 3 times). | REE |

### cyver (from round 5)

| Emote | Role | Class | Ability | Works with |
|---|---|---|---|---|
| BONK | melee | | Knocks out: the next enemy −2/−3/−4 attack, even if it fell in that clash. | SMASHit |
| NAILS | melee | | Hurt: 1/2/3 damage back to whoever hit it. | BOOMER behind |
| GAGAGA | melee | | Friend faints: +2/+3/+4 attack, at most 4 times. | guh, smolguh |
| monkaGun | ranged | Pepe | Start of battle: 2/4/6 damage to the enemy with the least health. Hurt: runs to the back, once. | Klappa first |
| CINEMA | ranged | | A friend knocks out: every friend +1 attack (L3 +1/+1), at most 3 times. | OMEGALUL, SMASHit |
| FISHIES | ranged | | Buy, or any friend levels up: two random friends +1/+2 for good (L3 +2/+3). | merging |
| LETHIMCOOK | tank | | End of shop turn: +2/+1 for good (L2 +3/+2, L3 +4/+3), only if you sold nothing that turn. | patience |
| CORNPOP | tank | | Start of battle: pulls the enemy with the most attack to their front and hits it for 2/4/6. "Corn Pop was a bad dude." | snipers, OBJECTION |
| temmieDank | tank | | Faint: the friend behind gets a third of its attack and health (L3 two thirds). | big buffs |
| KYEK | ranged | Yee | Enemy faints: every friend +1 attack, Yee friends +2 (L3 +2 and +3), at most 3 times. | the feud |
| TeddYEE | tank | Yee | Hurt: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3), at most 2 times. | REE on the other side |
| diNOWAY | melee | Yee | Start of battle: +1/+1, and +2/+2 more per Yee friend (L2 +3/+3, L3 +4/+4). | Yee lines |
| Smadge | melee | Pepe | Friend faints: +1/+1 (L2 +2/+2, L3 +3/+3), at most 3 times. | guh |
| Susge | ranged | Pepe | Start of battle: makes the enemy with the most health Sus (+1 damage taken, L3 +2). | GameOfThrows, snipers |
| guh | tank | Pepe | Faint: summons a smolguh (1/1, 2/2, 3/3) in its place. | RaveDoge, Smadge |
| ChokeDank | melee | Pepe | Its hits also take 3/4/5 attack off whatever it hits (double on a Yee), even if it falls in that clash. | front line |

### PRSEK (from round 7)

| Emote | Role | Class | Ability | Works with |
|---|---|---|---|---|
| SCHIZO | melee | | Start of battle: hits 1/2/3 random enemies for a third of its attack. | buffs before battle |
| SNIFFA | melee | | Start of battle: +2/+1 for each Halloween friend (L2 +3/+2, L3 +4/+3). | Halloween lines |
| omgBruh | melee | | Hurt: the friend behind +2/+1 (L2 +3/+1, L3 +4/+1). | REE |
| BLICKY | ranged | | Start of battle: 10/15/20 damage to the last enemy. | answers back lines |
| GLIZZY | ranged | | Start of battle: every friend +2/+2 (L2 +3/+3, L3 +4/+4). Sell: every friend +1 health for good (L2 +1/+1, L3 +2/+2). A snack for the team. | rolling |
| Skip | ranged | | Start of battle: the enemy front skips its first 1/2/3 attacks. | ranged lines |
| JARVIS | tank | | End of shop turn: copies the ability of the friend ahead for the next battle, at its own level. Imported from 7TV, like PRSEK's first emotes. | anything strong ahead |
| Cooked | tank | | Faint: the front 2/4/6 enemies get Cooked. | long fights |
| wcat | tank | | Hurt: +2/+3/+4 attack, at most 3 times. | REE |
| peepoHug | tank | Pepe | Start of battle: both neighbours +2/+4/+6 health. | fragile neighbours |
| smolguh | melee | Pepe | Faint: comes back once as a 1/1 (L2 2/2, L3 3/3). | RaveDoge, GAGAGA |
| PepoTurtle | tank | Pepe | Takes 1/2/3 less damage from every hit (at least 1). | answers chip damage |

## Held items (the companion hands)

These replace the holiday items. One shop slot sells an item; drop it on an emote and
it's drawn beside it, turned toward it. One per emote; a new one replaces the old.

| Item | Era | Effect |
|---|---|---|
| Chatting | cyver | The friend ahead repeats its ability once, at the holder's level. On destiny.gg Chatting turns to whatever it's next to. |
| Clap | Igor | Start of battle: the friend ahead +2/+2. |
| TeaTime | PRSEK | After each turn in battle: the holder heals 5. |
| RapThis | Igor | Before attack: +1/+1, at most 3 times. |
| CheckEm | cyver | The first hit on the holder does nothing. |
| SoyPoint | cyver | Start of battle: 2 damage to the enemy front. |
| ZoomerSippy | PRSEK | +5 health. |
| BLADE | Ancient | +4 attack. |
| ApeHands | Igor | Faint: the holder comes back once as a 1/1 ape. |

GIGACHAD doubles any item. Named pairs: SOY holding Clap gets both effects twice; SMASHit
holding Chatting repeats its knockout hit.

**Rules 3** (17 Dec, owner: "yes" to balancing from the lab and to the CPU playing the
best bot): 27 emotes and 4 items changed until the lab's spread of emote worth went from
about 5.7 points to about 3.2, every emote within ±10 (`content/balance/lab-rules-3.md`).
The tables above have the new numbers; the patch notes list them.

**Rules 4** (17 Dec, owner: "any reason not to do all of them?" to the lab's five
suggestions): the side that acts first when both act at once (the clash, hurt and faint
triggers, ranged chip, end of turn, class bonuses) is drawn by lot each battle, as start
of battle already was; side 0 had won 4.8 points more with the same lines and seed, now
0.3. Pepe 4: +2/+3, Pepe 6: +3/+5. Items cost 2. BLICKY 10/15/20; GLIZZY every friend
+2/+2 to +4/+4. Second pass (owner: not shared yet, "if you think another pass is worth
it go ahead"): Susge's Sus +1 (L3 +2), was +L; Pride 4: +2/+3, was +3/+3. The lab now
credits FISHIES with the cheers it gives in the shop (one per copy bought and per
friend's level-up): with them it measures strong (+8), not a trap (−9), so its first-pass
buff was taken back. CPUs in rounds 1–3 shop with one emote's gold less (a CPU-level
player wins 64–69% of those rounds, was 44–55%). Lab (`content/balance/lab-rules-4.md`):
plan wins 5.5 (Yee) to 3.8 (items, economy), was 5.6 to 3.5; Susge +2.6, Skip +4.8,
GLIZZY −1.6, BLICKY −3.3. Which plan comes out on top moves by about a win between
evolutions, so further tuning waits for real runs. Then (owner: items "should" have eras):
items have eras by first upload in emotegate's `emotes_clean.json` (BLADE Ancient, 2019;
Clap, RapThis, ApeHands Igor; Chatting, SoyPoint, CheckEm cyver; TeaTime, ZoomerSippy
PRSEK) and the shop sells only open eras' items. PRSEK's two were the weakest, so
ZoomerSippy +5 health and TeaTime heals 5; items now measure +2.0 (RapThis) to +5.5
(TeaTime), plans 6.2 (tall front) to 4.0 (economy). CPU genome evolved again for rules 4.

**Duos** (rules 2, 17 Dec; owner: "do 5"): emotes that combine in destiny.gg's CSS get a
bonus standing side by side, either order. PARDNER and YEEHAW: both +2/+2. GIGACHAD and
ChokeDank: GIGACHAD holds it, +2/+2 and its hits take twice the attack (first tried
without the +2/+2: the lab put it at +1 to +2 points, so it got the stats; now +6, against
PARDNER and YEEHAW's +12). The card hides the partner until the player has seen the duo in
a battle. Of the CSS's other pairs, SOY + Clap and TRUMPED + MALARKEY need emotes not in VOD. Looking is not a hand and ChokeDank is a unit
(owner, 17 Dec).

**Rules 5** (18 Dec, owner: "yes" to the last two destiny.gg pairs): three new emotes so the
CSS's other two pairs can be built. Eras by first upload in emotegate's `emotes_clean.json`
(TRUMPED 2019 Ancient; SOY 2021 and MALARKEY 2020-11 Igor).

| Emote | Era | Role | Ability |
|---|---|---|---|
| TRUMPED | Ancient | melee | Won't concede: the first 1/2/3 hits that would knock it out leave it on 1 health. |
| SOY | Igor | ranged | Start of battle: +1/+1 for each friend holding an item (L2 +2/+2, L3 +3/+3). Holding Clap, both work twice. |
| MALARKEY | Igor | heavy | Hurt: whoever hit it −1/−2/−3 attack, at most 3 times. |

TRUMPED and MALARKEY are a duo: side by side they JAQ the enemy front (first tried with
+2/+2 for both as well: the lab put that at +17 points, so it's the JAQ alone, +7). SOY
first counted every item in the squad, its own included (+5.7, strong); now friends' items
(+5.0). The item-heavy plan went from 3.9 to 5.2 wins. The SOY Halloween picture is a
different character, so it's marked "own" in `content/emote-versions.json` (the other new
pictures "same"); the facing of SOY and TRUMPED isn't sorted yet (default right).
Lab: `content/balance/lab-rules-5.md`.

**Rules 6** (18 Dec, owner: "yes drop them" to dropping melee/ranged/tank, which came from
Live and didn't fit what many emotes do, e.g. Abathur, a shop buffer, was ranged). Every
emote kept the stats its role gave it, then four lab rounds: the chip went to the six real
shooters only and down to 1 damage at every level (shooters measured about +8 points);
stats moved for 26 emotes; BLICKY 6/9/12, GLIZZY +1/+1 to +3/+3, FISHIES +1/+1 (L3 +2/+2),
YAM +1/+1 to +3/+3 a turn, PARDNER and YEEHAW duo +1/+1. Emote worth is now measured
against the whole era, stats included: every emote within about ±5 points (only DCOLON
marked weak, −5.6), against ±10 within role in rules 4. Plans 4.5 (items) to 7.0 (Yee).
The bots sort emotes by kind instead (`kindOf`: shooter, tough = health at least twice
attack, hitter) for item fit and placing; tough emotes are drawn bigger and the tall-front
plan's tank is the tough emote with the most stats. Lab: `content/balance/lab-rules-6.md`.

**Rules 7** (18 Dec): holiday looks that are the normal picture (destiny.gg re-tags it, e.g.
Klappa in June) are dropped: Klappa and SCHIZO Pride, BLICKY Christmas and Halloween.

**Rules 8** (18 Dec, owner: "for launch yee vs pepe strategies have to be balanced"). Under
rules 6 Yee stack took 63% of points against Pepe stack and beat every plan. The Yee 4 bonus
added +1 attack per enemy Pepe; gone, and Yee 4 is +2/+1. Pepe 2 is +1/+1 (was +0/+1).
PARDNER 1/3/4 (was 1/2/3; 2/3/4 tipped it to Pepe 54%). YeeLaugh at most 2 times, and its
text now says the level scaling the code always had. Lab: Yee vs Pepe 51%/49%, Pepe 5.9 and
Yee 5.8 wins a run, no dominant plan (`content/balance/lab-rules-8.md`, run while
VOD_RULES was 7; the bump only renamed it).

## Plan after the UI pass (owner, 17 Dec)

- Live is on ice; VOD is the game.
- **Beta**: VOD online first (players' saved lines, matchmaking, the server replays
  battles; it keeps lines and results, which is where the balance numbers come from).
  Done 17 Dec: see Online runs in the README.
  Errors go to PostHog's EU cloud, errors only (privacy page in the same change). The
  owner takes emote suggestions.
- After the beta, a **balance patch every 2 weeks**. Saved lines carry the rules version,
  so you only meet lines from the current patch; patch notes show in the game.
- **Packs over time**: new emote selections come out as packs. Each pack is a smaller
  set, which keeps balance and per-emote tweaks simple. In a match everyone plays the
  same pack, as in Super Auto Pets.
- **Tournaments**: 6-hour, daily and weekly ones, with rewards to match. You enter a
  line, the server plays the bracket; tiers by rating keep new players apart from the
  top. Rewards are **tokens for cosmetics** (Super Auto Pets style backgrounds on your
  side of the board, variant pictures), not power.

## Open questions

None open. Done: PARDNER's Christmas picture sorted; facing picked for the added emotes.

Settled (owner, 17 Dec): no poll; the statuses (Muted, JAQ'd, Banned, Sus, Cooked) are
OK; JARVIS copying, Chatting repeating, GIGACHAD doubling items and Klappa throwing the
mascot are OK; no Yee in the PRSEK era is fine; one lane only, at least for
now; the owner sorted the added emotes' holiday pictures ("own", not variants: ChokeDank,
FeelsPeekMan, guh, peepoHug and YEE Halloween, PepoTurtle Pride, REE Christmas);
YeeLaugh's holiday pictures face the other way (handled in facing.ts).
