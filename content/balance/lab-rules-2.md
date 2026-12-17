# Balance lab, rules 2

Made by `npm run lab` on 2026-12-17: 48 bots, 30 generations, 6 runs each per generation, 2000 paired battles per test, seed 1. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before; the share of runs that reached 10 wins.

| Generation | Average wins | Runs won |
|---|---|---|
| 0 | 2.31 | 0% |
| 3 | 5.56 | 17% |
| 6 | 5.94 | 23% |
| 9 | 5.17 | 15% |
| 12 | 5.70 | 15% |
| 15 | 5.72 | 21% |
| 18 | 6.11 | 27% |
| 21 | 5.75 | 23% |
| 24 | 5.38 | 18% |
| 27 | 6.09 | 24% |
| 29 | 5.81 | 23% |

Against the last generation's lines, **the game's CPU shopper averages 3.73 wins** (4% of runs won), and **the best evolved bot 7.49** (43%).

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| REE | melee | +12.1 | 1.8 | 21% | strong |
| GameOfThrows | ranged | +5.5 | 1.1 | 61% | strong |
| GODSTINY | tank | +4.6 | 1.2 | 2% |  |
| DuckerZ | melee | +4.0 | 1.6 | 0% |  |
| YEEHAW | ranged | +2.3 | 1.4 | 0% |  |
| PepeLaugh | ranged | +1.9 | 1.0 | 18% |  |
| PARDNER | ranged | +0.8 | 1.1 | 0% |  |
| OMEGALUL | tank | −0.4 | 1.4 | 2% |  |
| Klappa | ranged | −3.1 | 1.0 | 2% |  |
| YEE | melee | −3.8 | 1.6 | 3% |  |
| BOOMER | tank | −4.2 | 1.3 | 2% |  |
| GRUG | melee | −5.5 | 1.6 | 1% |  |
| SWEATSTINY | melee | −6.9 | 1.7 | 8% | weak |
| Abathur | ranged | −7.4 | 1.0 | 69% | weak |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| PEPE | tank | +7.5 | 1.3 | 11% | strong |
| NODDERS | melee | +7.4 | 1.2 | 11% | strong |
| GIGACHAD | tank | +3.4 | 1.3 | 11% |  |
| FeelsStrongMan | melee | +3.3 | 1.0 | 5% |  |
| NAHH | melee | +3.0 | 1.3 | 8% |  |
| RaveDoge | ranged | +2.9 | 1.1 | 5% |  |
| BINGQILIN | tank | +2.7 | 1.3 | 13% |  |
| YeeLaugh | ranged | +2.5 | 1.2 | 5% |  |
| MMMM | tank | −0.0 | 1.3 | 1% |  |
| DCOLON | ranged | −0.5 | 1.1 | 8% |  |
| PepoPunch | melee | −0.8 | 1.2 | 15% |  |
| SMASHit | melee | −4.8 | 1.1 | 2% |  |
| OBJECTION | ranged | −4.9 | 1.0 | 3% |  |
| FeelsPeekMan | melee | −8.1 | 1.3 | 9% | weak |
| YAM | tank | −13.6 | 1.5 | 9% | weak |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Susge | ranged | +11.0 | 1.4 | 35% | strong |
| guh | tank | +10.7 | 1.5 | 29% | strong |
| NAILS | melee | +10.6 | 1.3 | 8% | strong |
| temmieDank | tank | +10.3 | 1.4 | 28% | strong |
| Smadge | melee | +7.7 | 1.2 | 14% | strong |
| monkaGun | ranged | +0.8 | 1.4 | 16% |  |
| CINEMA | ranged | −2.2 | 1.3 | 31% |  |
| GAGAGA | melee | −3.1 | 1.1 | 8% |  |
| KYEK | ranged | −3.6 | 1.3 | 20% |  |
| ChokeDank | melee | −4.1 | 1.2 | 0% |  |
| BONK | melee | −4.4 | 1.2 | 1% |  |
| CORNPOP | tank | −5.5 | 1.6 | 13% |  |
| FISHIES | ranged | −6.1 | 1.2 | 2% | weak |
| diNOWAY | melee | −6.8 | 1.3 | 3% | weak |
| LETHIMCOOK | tank | −6.9 | 1.4 | 6% | weak |
| TeddYEE | tank | −8.4 | 1.5 | 6% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| SCHIZO | melee | +12.2 | 1.2 | 27% | strong |
| Skip | ranged | +8.2 | 1.5 | 6% | strong |
| peepoHug | tank | +2.1 | 1.2 | 22% |  |
| PepoTurtle | tank | +1.6 | 1.1 | 13% |  |
| Cooked | tank | +1.3 | 1.2 | 19% |  |
| BLICKY | ranged | −0.6 | 1.5 | 27% |  |
| smolguh | melee | −0.8 | 1.2 | 6% |  |
| JARVIS | tank | −2.0 | 1.2 | 15% |  |
| wcat | tank | −2.9 | 1.1 | 1% |  |
| omgBruh | melee | −5.4 | 1.1 | 14% | weak |
| SNIFFA | melee | −5.9 | 1.1 | 10% | weak |
| GLIZZY | ranged | −7.6 | 1.3 | 4% | weak |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| CheckEm | The first hit on the holder does nothing. | +6.8 | 1.0 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +6.8 | 1.0 |
| ZoomerSippy | +2 health. | +5.9 | 0.9 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +4.5 | 0.9 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +3.4 | 0.7 |
| TeaTime | After each turn in battle: the holder heals 1. | +2.2 | 0.5 |
| BLADE | +2 attack. | +1.7 | 0.6 |
| Clap | Start of battle: the friend ahead +2 attack. | +1.4 | 0.5 |
| RapThis | Before attack: +1 attack, at most 3 times. | +1.1 | 0.4 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 200 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +12.2 | 1.4 | 0 |
| GIGACHAD and ChokeDank | +6.2 | 1.2 | 0 |

## Limits

- The bots never freeze shop offers and judge items by a single want each, so freeze-heavy and item-heavy plans are under-explored.
- Worth is measured in the lines these bots build. An emote that only shines in a plan they never found looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
