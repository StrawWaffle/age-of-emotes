# VOD mode, turn-based: roster, classes and abilities (draft for the owner)

Nothing here is built yet. Mark lines OK, change them, or cross them out.

## The battle

- One line of up to 6 emotes per side. Each turn the two front emotes hit each other at
  the same time: each loses health equal to the other's attack. At 0 health it faints
  and the next one steps up. The side with emotes left wins; both gone is a draw.
- **Ranged** emotes that are not in front still chip the enemy front each turn: 1 damage
  (2 at level 2, 3 at level 3). In front they hit normally.
- **Tanks** have the most health, **melee** the most attack for their size.
- Numbers are small. Starting stats (attack/health) by era and role, then ±1 from chat use
  like Live (more uses: +1 health, more people using it: +1 attack):

  | Era (shop tier) | Melee | Ranged | Tank |
  |---|---|---|---|
  | Ancient | 3/2 | 2/2 | 1/4 |
  | Igor | 4/3 | 3/2 | 2/6 |
  | cyver | 5/4 | 4/3 | 3/8 |
  | PRSEK | 7/5 | 5/4 | 4/11 |

- Merging 3 copies makes level 2 and 6 make level 3, as now. Each copy adds +1/+1 and
  the ability gets stronger by level.
- The shop and its gold stay as they are (10 gold, buy 3, roll 1, freeze, sell).
  Buffs from abilities in the shop stay for good; buffs in battle last that battle.
- One battle plays at about half a second per turn and can be skipped.

## Classes

Every emote has up to three tags: its **team** (Yee, Pepe or none), its **holiday**
(the variant you bought it as, or none) and its **era**. Class bonuses count the emotes
in your line at the start of each battle.

| Class | 2 in line | 4 in line | 6 in line |
|---|---|---|---|
| **Yee** (rare) | Yee emotes +1/+1 | Yee emotes +2/+2, and +1 more for each Pepe on the other side | |
| **Pepe** (common) | Pepe emotes +1 health | Pepe emotes +1/+2 | Pepe emotes +2/+3 |
| **Christmas** | End of each shop turn: a random Christmas emote +1 health (for good) | the same for every Christmas emote | |
| **Halloween** | When a Halloween emote faints, it deals 1 damage to the enemy front | 2 damage | |
| **Pride** (rare) | Start of battle: Pride emotes +2 attack | Pride emotes +3/+3 | |

**The feud:** Yee emotes deal +1 damage to Pepe emotes and Pepe emotes deal +1 to Yee.
It matters only when a Yee line meets a Pepe line, so the matchup itself becomes the story.

**Cross-team pairs** (destiny.gg's named combos): PARDNER next to YEEHAW gives both +2/+2.
More pairs come with the companion items below.

Yee has only 10 emotes left on destiny.gg and none from the PRSEK era, which is why its
bonuses come at fewer emotes and are bigger.

## Roster

The 36 Live units stay. Added for the classes: 8 Yee and 12 Pepe emotes (all still on
destiny.gg, ordered by chat use). That makes 56. Live itself is unchanged.

Ability levels read L1/L2/L3.

### Ancient (from round 1)

| Emote | Role | Class | Ability |
|---|---|---|---|
| GRUG | melee | | Faint: the friend behind gets +1/+2/+3 attack. |
| DuckerZ | melee | | The first 1/2/3 hits each battle deal it 0 damage. |
| SWEATSTINY | melee | | Before each attack: +1 attack this battle (L2 +1 health too, L3 +2/+2). |
| Klappa | ranged | | Start of battle: 1 damage to a random enemy, 1/2/3 times. |
| GameOfThrows | ranged | | Start of battle: 2/4/6 damage to the enemy with the most health. |
| Abathur | ranged | | End of shop turn: the friend ahead gets +1/+1 for good (L3: both neighbours). |
| BOOMER | tank | | Hurt: +1/+2/+3 attack. |
| OMEGALUL | tank | | Knocks out an enemy: +2/+4/+6 health. |
| GODSTINY | tank | | Start of battle: every friend +1/+2/+3 health. |
| YEE | melee | Yee | Start of battle: every Yee friend +1/+1 (L2 +2/+2, L3 +3/+3). |
| YEEHAW | ranged | Yee | Start of battle: 2/3/4 damage to the enemy front, double to a Pepe. |
| PepeLaugh | ranged | Pepe | An enemy faints: +1/+2/+3 attack. |
| REE | melee | Pepe | Hurt: 1/2/3 damage to every enemy. |

### Igor (from round 3)

| Emote | Role | Class | Ability |
|---|---|---|---|
| PepoPunch | melee | Pepe | Its hits also deal 1/2/3 to the enemy behind the front. |
| NAHH | melee | | Start of battle: the enemy front −1/−2/−3 attack. |
| SMASHit | melee | | Knocks out an enemy: hits the next one right away (L3: twice). |
| DCOLON | ranged | | End of shop turn: a random friend +1/+2/+3 health for good (Cabge). |
| OBJECTION | ranged | | Start of battle: the enemy with the most attack −2/−4/−6 attack. |
| RaveDoge | ranged | | Start of battle: both neighbours +1/+2/+3 attack. |
| GIGACHAD | tank | | Start of battle: the friend ahead +2/+2 (L2 +4/+4, L3 +6/+6). Doubles a held item's effect. |
| MMMM | tank | | You buy an item: +1/+1 for good (L2 +2/+2, L3 +3/+3). |
| BINGQILIN | tank | | Faint: the friend behind +3/+6/+9 health. |
| YeeLaugh | ranged | Yee | An enemy Pepe faints: every Yee friend +1/+1 (L2 +2/+1, L3 +2/+2). |
| YAM | tank | Yee | End of shop turn with 2+ other Yee: +1/+1/+2 health and +0/+1/+1 attack for good. |
| FeelsPeekMan | melee | Yee | Start of battle: copies the attack of the friend ahead (L2 +1 more, L3 +2 more). |
| PEPE | tank | Pepe | Start of battle: every Pepe friend +1/+2/+3 health. The Pepe mascot. |
| NODDERS | melee | Pepe | The friend ahead attacks: +1/+2/+3 attack this battle. |
| FeelsStrongMan | melee | Pepe | Hurt and survives: +2/+3/+4 attack. |

### cyver (from round 5)

| Emote | Role | Class | Ability |
|---|---|---|---|
| BONK | melee | | Knocks out an enemy: the next enemy −2/−3/−4 attack. |
| NAILS | melee | | Hurt: 2/3/4 damage back to whoever hit it. |
| GAGAGA | melee | | A friend faints: +2/+3/+4 attack. |
| monkaGun | ranged | Pepe | Start of battle: 3/5/7 damage to the enemy front. Hurt: runs to the back of the line. |
| CINEMA | ranged | | A friend knocks out an enemy: every friend +1 attack (L3 +1/+1). |
| FISHIES | ranged | | Start of battle: the two friends behind +1/+2/+3 attack. |
| LETHIMCOOK | tank | | End of shop turn: +1/+2/+3 attack for good, but only if you sold nothing that turn. |
| CORNPOP | tank | | Knocks out an enemy: +3/+5/+7 health. |
| temmieDank | tank | | Faint: the friend behind gets half its attack and health (L3: all of it). |
| KYEK | ranged | Yee | An enemy faints: every Yee friend +1/+1/+2 attack. |
| TeddYEE | tank | Yee | Hurt: every Yee friend +1/+2/+3 health. |
| diNOWAY | melee | Yee | Start of battle: +2/+2 for each Yee friend (L2 +3/+3, L3 +4/+4) when you have more Yee than they have Pepe. |
| Smadge | melee | Pepe | A friend faints: +1/+1 (L2 +2/+2, L3 +3/+3). |
| Susge | ranged | Pepe | Start of battle: 2/4/6 damage to the enemy with the most attack. |
| guh | tank | Pepe | Faint: every Pepe friend +1/+2/+3 health. |
| ChokeDank | melee | Pepe | Its hits also take 1/2/3 attack off whatever it hits, for the battle (double on a Yee). |

### PRSEK (from round 7)

| Emote | Role | Class | Ability |
|---|---|---|---|
| SCHIZO | melee | | Start of battle: hits a random enemy with its attack (L3: two). |
| SNIFFA | melee | | Start of battle: +1/+2/+3 attack for each Halloween friend. |
| omgBruh | melee | | Hurt: the friend behind +1/+2/+3 attack. |
| BLICKY | ranged | | Start of battle: 4/7/10 damage to the last enemy in line. |
| GLIZZY | ranged | | Sold: every friend +1/+1 for good (L2 +2/+2, L3 +3/+3). |
| Skip | ranged | | Start of battle: the enemy front skips its first 1/2/3 attacks. |
| JARVIS | tank | | Start of battle: copies the ability of the friend ahead (L3: and behind). |
| Cooked | tank | | Faint: deals its attack to every enemy (L1 half, L2 three quarters, L3 all). |
| wcat | tank | | Hurt: +2/+3/+4 attack. |
| peepoHug | tank | Pepe | Start of battle: both neighbours +2/+4/+6 health. |
| smolguh | melee | Pepe | Faint: comes back once as a 1/1 (L2 2/2, L3 3/3). |
| PepoTurtle | tank | Pepe | Takes 1/2/3 less damage from every hit (at least 1). |

## Held items (the companion hands)

These replace the holiday items. You buy one from its own shop slot and drop it on an
emote; it's drawn beside that emote, turned toward it. One per emote, and buying a new
one replaces the old.

| Item | Effect |
|---|---|
| Clap | Start of battle: the friend ahead +2 attack. |
| Chatting | The holder's ability triggers twice the first time. |
| TeaTime | End of each turn in battle: the holder heals 1. |
| RapThis | Before attacking: +1 attack this battle. |
| CheckEm | The first hit on the holder deals 0. |
| SoyPoint | Start of battle: 2 damage to the enemy front. |
| ZoomerSippy | +2 health. |
| BLADE | +2 attack. |
| ApeHands | Faint: the holder's attack goes to the friend behind. |

Named pairs with items: SOY holding Clap gets both effects twice; SMASHit holding
Chatting attacks first in every clash. GIGACHAD doubles any item.

ChokeDank is its own emote, not an item, and Looking is not a hand (owner, 17 Dec).

## Open questions

1. Done 17 Dec: the owner sorted the added emotes' holiday pictures. "Own" (not a
   variant): ChokeDank, FeelsPeekMan, guh, peepoHug and YEE Halloween, PepoTurtle Pride,
   REE Christmas. YeeLaugh's holiday pictures face the other way (handled in facing.ts).
2. The added emotes still need their facing picked in the facing tool once they're in.

Settled (owner, 17 Dec): Yee having nothing in the PRSEK era is fine. One lane only, at
least for now.
