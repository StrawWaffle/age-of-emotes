# Balance lab, rules 3

Made by `npm run lab` on 2026-12-17: 48 bots, 30 generations, 6 runs each per generation, 2000 paired battles per test, seed 1. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before; the share of runs that reached 10 wins.

| Generation | Average wins | Runs won |
|---|---|---|
| 0 | 1.91 | 0% |
| 3 | 5.62 | 19% |
| 6 | 6.01 | 25% |
| 9 | 6.27 | 25% |
| 12 | 6.62 | 31% |
| 15 | 6.09 | 21% |
| 18 | 5.78 | 26% |
| 21 | 5.86 | 21% |
| 24 | 6.10 | 21% |
| 27 | 5.59 | 16% |
| 29 | 5.38 | 16% |

Against the last generation's lines, **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 8.58 wins** (76% of runs won), and **the best evolved bot 5.93** (16%).

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| GODSTINY | tank | +4.9 | 1.3 | 56% |  |
| REE | melee | +4.3 | 1.7 | 5% |  |
| DuckerZ | melee | +2.6 | 1.4 | 0% |  |
| YEEHAW | ranged | +2.2 | 1.4 | 34% |  |
| PARDNER | ranged | +1.7 | 1.3 | 56% |  |
| GameOfThrows | ranged | +0.4 | 1.2 | 3% |  |
| PepeLaugh | ranged | −0.2 | 1.2 | 34% |  |
| Abathur | ranged | −1.7 | 1.3 | 25% |  |
| SWEATSTINY | melee | −2.1 | 1.4 | 3% |  |
| BOOMER | tank | −2.1 | 1.3 | 11% |  |
| GRUG | melee | −2.3 | 1.4 | 1% |  |
| Klappa | ranged | −2.5 | 1.1 | 18% |  |
| YEE | melee | −2.6 | 1.5 | 3% |  |
| OMEGALUL | tank | −2.8 | 1.4 | 6% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| NODDERS | melee | +3.5 | 1.1 | 9% |  |
| YeeLaugh | ranged | +3.3 | 1.3 | 9% |  |
| PEPE | tank | +1.7 | 1.2 | 5% |  |
| GIGACHAD | tank | +1.4 | 1.1 | 5% |  |
| RaveDoge | ranged | +1.4 | 1.2 | 1% |  |
| FeelsStrongMan | melee | +1.1 | 0.9 | 0% |  |
| NAHH | melee | +0.9 | 1.2 | 7% |  |
| SMASHit | melee | +0.6 | 1.4 | 1% |  |
| BINGQILIN | tank | −0.3 | 1.0 | 7% |  |
| DCOLON | ranged | −0.4 | 1.1 | 3% |  |
| YAM | tank | −1.3 | 1.3 | 22% |  |
| MMMM | tank | −1.4 | 1.1 | 1% |  |
| FeelsPeekMan | melee | −2.8 | 1.3 | 0% |  |
| PepoPunch | melee | −3.3 | 1.2 | 16% |  |
| OBJECTION | ranged | −4.3 | 1.2 | 9% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Smadge | melee | +10.1 | 1.2 | 21% | strong |
| guh | tank | +8.2 | 1.4 | 18% | strong |
| Susge | ranged | +5.3 | 1.4 | 6% |  |
| monkaGun | ranged | +3.5 | 1.4 | 37% |  |
| temmieDank | tank | +2.4 | 1.2 | 1% |  |
| NAILS | melee | +2.0 | 1.3 | 0% |  |
| KYEK | ranged | +1.2 | 1.3 | 40% |  |
| diNOWAY | melee | +0.5 | 1.3 | 1% |  |
| CINEMA | ranged | −0.2 | 1.1 | 1% |  |
| LETHIMCOOK | tank | −1.7 | 1.3 | 11% |  |
| GAGAGA | melee | −1.9 | 1.0 | 2% |  |
| CORNPOP | tank | −2.8 | 1.6 | 2% |  |
| BONK | melee | −5.0 | 1.2 | 3% |  |
| ChokeDank | melee | −5.7 | 1.2 | 0% | weak |
| TeddYEE | tank | −6.1 | 1.5 | 2% | weak |
| FISHIES | ranged | −9.8 | 1.4 | 30% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| omgBruh | melee | +4.9 | 1.3 | 8% |  |
| Cooked | tank | +2.5 | 1.3 | 10% |  |
| SCHIZO | melee | +2.3 | 1.2 | 2% |  |
| PepoTurtle | tank | +2.1 | 1.1 | 21% |  |
| Skip | ranged | +1.5 | 1.6 | 34% |  |
| BLICKY | ranged | −0.2 | 1.6 | 38% |  |
| peepoHug | tank | −0.5 | 1.1 | 20% |  |
| GLIZZY | ranged | −1.3 | 1.4 | 21% |  |
| wcat | tank | −2.0 | 1.2 | 0% |  |
| JARVIS | tank | −2.1 | 1.2 | 1% |  |
| smolguh | melee | −3.1 | 1.3 | 13% |  |
| SNIFFA | melee | −4.0 | 1.2 | 2% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| SoyPoint | Start of battle: 2 damage to the enemy front. | +6.1 | 1.0 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +5.9 | 0.9 |
| CheckEm | The first hit on the holder does nothing. | +5.3 | 0.9 |
| Clap | Start of battle: the friend ahead +2 attack. | +5.0 | 0.8 |
| ZoomerSippy | +2 health. | +4.7 | 0.8 |
| TeaTime | After each turn in battle: the holder heals 1. | +4.5 | 0.7 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +3.9 | 0.7 |
| BLADE | +2 attack. | +3.4 | 0.7 |
| RapThis | Before attack: +1 attack, at most 3 times. | +3.1 | 0.6 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 200 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +7.4 | 1.4 | 545 |
| GIGACHAD and ChokeDank | +5.7 | 1.3 | 0 |

## Limits

- The bots never freeze shop offers and judge items by a single want each, so freeze-heavy and item-heavy plans are under-explored.
- Worth is measured in the lines these bots build. An emote that only shines in a plan they never found looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
