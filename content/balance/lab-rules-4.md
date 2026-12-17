# Balance lab, rules 4

Made by `npm run lab` on 2026-12-17: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2.97 | 4% | 2.7 | 3.4 | 4.0 | 3.4 | 2.2 | 2.9 | 2.6 | 2.5 |
| 3 | 6.64 | 28% | 7.6 | 7.3 | 7.0 | 7.2 | 6.3 | 7.2 | 5.4 | 5.0 |
| 6 | 5.58 | 22% | 6.9 | 6.3 | 5.9 | 5.6 | 5.5 | 5.9 | 4.0 | 4.7 |
| 9 | 4.85 | 11% | 5.3 | 5.1 | 4.8 | 5.5 | 4.0 | 5.5 | 4.1 | 4.2 |
| 12 | 4.63 | 9% | 6.1 | 5.4 | 4.6 | 5.0 | 3.5 | 4.8 | 3.5 | 3.9 |
| 15 | 4.22 | 7% | 5.2 | 5.0 | 4.1 | 4.7 | 3.4 | 4.4 | 3.7 | 3.3 |
| 18 | 4.46 | 7% | 5.3 | 5.0 | 4.4 | 5.1 | 3.7 | 4.4 | 3.6 | 4.4 |
| 21 | 4.70 | 9% | 5.5 | 5.5 | 4.2 | 5.5 | 4.1 | 4.6 | 3.5 | 4.7 |
| 24 | 4.84 | 9% | 5.6 | 6.2 | 4.2 | 5.4 | 4.1 | 4.5 | 4.1 | 4.6 |
| 27 | 4.53 | 7% | 5.0 | 5.5 | 4.4 | 5.3 | 3.9 | 4.1 | 3.3 | 4.7 |
| 29 | 4.55 | 8% | 5.0 | 5.7 | 4.2 | 4.7 | 4.0 | 4.6 | 3.6 | 4.6 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 3.87 wins** (5% of runs won), and **the best evolved bot (Yee stack) 5.51** (13%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Yee stack | 5.21 | 0.24 | 5.1 / 5.3 | 6% | 94% | 22% | 64%; 25% | 61% | 8.7 | 13%; 27% | yes |
| Holiday classes | 5.07 | 0.27 | 4.9 / 5.3 | 11% | 68% | 46% | 51%; 33% | 53% | 10.2 | 12%; 25% | yes |
| Meta (free) | 4.91 | 0.28 | 5.5 / 4.3 | 14% | — | — | 59%; 30% | 53% | 9.0 | 16%; 31% | yes |
| Item-heavy | 4.25 | 0.22 | 4.4 / 4.1 | 3% | 73% | 48% | 56%; 32% | 45% | 12.3 | 10%; 22% | yes |
| Roll and merge | 4.18 | 0.22 | 4.1 / 4.2 | 3% | 63% | 46% | 55%; 33% | 51% | 11.2 | 10%; 23% | no |
| Pepe stack | 4.13 | 0.18 | 4.0 / 4.3 | 0% | 71% | 0% | 56%; 28% | 48% | 10.9 | 9%; 22% | no |
| Tall front | 4.07 | 0.25 | 3.7 / 4.4 | 5% | 39% | 36% | 52%; 33% | 49% | 11.7 | 8%; 18% | no |
| Economy and freeze | 3.61 | 0.18 | 3.6 / 3.6 | 1% | 34% | 41% | 57%; 29% | 40% | 12.5 | 5%; 13% | no |

The plans and their goals:

- **Meta (free)**: No plan: the evolved wants alone.
- **Yee stack**: Yee emotes +3 want; never below an average emote of their era. Goal: 3 or more Yee emotes.
- **Pepe stack**: Pepe emotes +3.5 want; never below an average emote of their era. Goal: 4 or more Pepe emotes.
- **Holiday classes**: Picks one look (Christmas, Halloween or Pride: evolved want plus what the line already has); offers in it +3, a merge that would overwrite it −3; SNIFFA +2 in Halloween lines. Goal: 4 or more emotes in one holiday look.
- **Item-heavy**: Items +2.5 want, and an emote without an item is the first holder. Goal: 5 or more emotes holding items.
- **Roll and merge**: Merges +3 want up to round 4 (+1 after); with 3 or more emotes up to round 4, new emotes −1.5 (it rolls for copies instead); always freezes a copy that merges. Goal: 3 or more emotes at level 2, or one at level 3.
- **Economy and freeze**: Emotes that grow in the shop (Abathur, YAM, LETHIMCOOK, FISHIES, GLIZZY) +2.5 want; freezes more (threshold −2) and always freezes a copy that merges; never sells while it holds LETHIMCOOK. Goal: 3 or more of the shop-growth emotes.
- **Tall front**: One big tank at the front: heavy emotes +1.5 want while it has none, copies of its tank +3, tank helpers (GIGACHAD, peepoHug, Abathur, DCOLON, GODSTINY, BINGQILIN) +1, items go to the tank (+3), and the tank always stands first. Goal: a heavy front with twice the attack plus health of any other emote (3 or more emotes).

## Matchups

The row archetype's share of points against the column archetype: final-generation lines from the same round, each pair fought from both seats, 4000 pairs a cell. Rounds are drawn by how many lines both have there, so late rounds count less. **Bold** means the row wins the matchup by more than two standard errors (about ±1.5 points here).

| | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|
| meta | — | 44% | **54%** | 50% | **58%** | **52%** | **60%** | **53%** |
| yee | **56%** | — | **63%** | **57%** | **64%** | **60%** | **67%** | **60%** |
| pepe | 46% | 37% | — | 44% | **54%** | 47% | **58%** | 48% |
| holiday | 50% | 43% | **56%** | — | **57%** | 50% | **61%** | **53%** |
| items | 42% | 37% | 46% | 43% | — | 45% | **54%** | 47% |
| merge | 48% | 40% | **53%** | 50% | **55%** | — | **60%** | 50% |
| economy | 40% | 33% | 42% | 39% | 46% | 40% | — | 42% |
| tall | 47% | 40% | **52%** | 47% | **53%** | 50% | **58%** | — |

- Dominant plan (beats every other one): Yee stack.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant Yee stack; cycles none.
- Evolution 2 alone: dominant Yee stack; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Yee stack) over 1000 runs: 5.51 wins on average, standard deviation 2.58, 10th to 90th percentile 2 to 10 wins; 13% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 0% | 3% | 7% | 13% | 18% | 15% | 11% | 8% | 6% | 6% | 13% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 7.6% of battles (draws 5.7%); a generation-0 line in 13.0%; an average line of the final pool in 32.8% (draws 7.0%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 9% (spread between bots 0.72 wins, within a bot 2.28). With 32 random bots added (they average 1.39 wins): 21%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 404 | 16% ± 4% | 6.24 | 1496 | 9% ± 2% | 5.52 |
| lost at least one | 420 | 9% ± 3% | 4.96 | 2032 | 5% ± 1% | 4.14 |
| lost both | 58 | 3% ± 5% | 4.53 | 377 | 3% ± 2% | 3.71 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

42324 battles from the archetype and luck runs. Turns: median 6, 90th percentile 9; 0.0% reach the 60-turn limit. Draws: 5.4% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 3 | 13.7% |
| 3–4 | Igor | 8400 | 5 | 7 | 5.1% |
| 5–6 | cyver | 8386 | 6 | 8 | 3.3% |
| 7+ | PRSEK | 17138 | 8 | 11 | 2.4% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 42.4% | 42.1% | +0.3 | 2.1 |
| Igor | 8000 | 47.0% | 46.7% | +0.3 | 2.2 |
| cyver | 8000 | 47.9% | 47.4% | +0.5 | 2.2 |
| PRSEK | 8000 | 48.4% | 48.4% | −0.0 | 2.2 |

### Dead shops

All archetypes together: 11% of opening shops and 25% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| GODSTINY | tank | +4.5 | 0.9 | 36% |  |
| REE | melee | +3.1 | 1.3 | 12% |  |
| PARDNER | ranged | +2.8 | 1.0 | 70% |  |
| YEEHAW | ranged | +2.1 | 1.2 | 59% |  |
| DuckerZ | melee | +1.5 | 1.1 | 1% |  |
| YEE | melee | +1.3 | 1.2 | 5% |  |
| PepeLaugh | ranged | +0.3 | 0.9 | 14% |  |
| GameOfThrows | ranged | +0.2 | 0.9 | 2% |  |
| BOOMER | tank | −0.6 | 0.9 | 7% |  |
| GRUG | melee | −2.2 | 1.1 | 1% |  |
| Abathur | ranged | −2.6 | 1.0 | 67% |  |
| Klappa | ranged | −2.9 | 1.0 | 35% |  |
| SWEATSTINY | melee | −3.7 | 1.2 | 12% |  |
| OMEGALUL | tank | −3.9 | 1.0 | 1% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| YeeLaugh | ranged | +3.3 | 0.9 | 20% |  |
| NODDERS | melee | +2.4 | 1.1 | 3% |  |
| YAM | tank | +2.1 | 1.1 | 60% |  |
| FeelsPeekMan | melee | +2.1 | 1.2 | 5% |  |
| FeelsStrongMan | melee | +1.3 | 1.0 | 3% |  |
| RaveDoge | ranged | +1.1 | 0.9 | 2% |  |
| GIGACHAD | tank | +0.8 | 1.0 | 2% |  |
| BINGQILIN | tank | +0.7 | 0.9 | 3% |  |
| PepoPunch | melee | −0.6 | 1.1 | 3% |  |
| DCOLON | ranged | −1.2 | 0.9 | 7% |  |
| PEPE | tank | −1.6 | 1.1 | 8% |  |
| SMASHit | melee | −1.9 | 1.3 | 2% |  |
| MMMM | tank | −2.0 | 1.0 | 9% |  |
| OBJECTION | ranged | −3.1 | 1.0 | 6% |  |
| NAHH | melee | −3.3 | 1.2 | 3% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| diNOWAY | melee | +7.5 | 1.1 | 5% | strong |
| FISHIES | ranged | +6.8 | 1.2 | 41% | strong |
| temmieDank | tank | +3.2 | 1.1 | 2% |  |
| Susge | ranged | +2.9 | 1.1 | 15% |  |
| NAILS | melee | +2.6 | 1.1 | 0% |  |
| guh | tank | +2.4 | 1.2 | 4% |  |
| Smadge | melee | +0.9 | 1.1 | 4% |  |
| CORNPOP | tank | −1.1 | 1.3 | 1% |  |
| KYEK | ranged | −1.2 | 1.0 | 29% |  |
| GAGAGA | melee | −1.6 | 1.1 | 1% |  |
| TeddYEE | tank | −2.1 | 1.1 | 3% |  |
| LETHIMCOOK | tank | −2.5 | 1.1 | 4% |  |
| BONK | melee | −3.6 | 1.1 | 0% |  |
| monkaGun | ranged | −3.9 | 1.2 | 3% |  |
| CINEMA | ranged | −4.7 | 0.9 | 1% |  |
| ChokeDank | melee | −5.7 | 1.2 | 1% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| omgBruh | melee | +4.6 | 1.0 | 3% |  |
| Cooked | tank | +3.6 | 1.0 | 5% |  |
| GLIZZY | ranged | +2.3 | 1.4 | 2% |  |
| SCHIZO | melee | +1.6 | 0.9 | 0% |  |
| PepoTurtle | tank | +0.9 | 0.9 | 3% |  |
| wcat | tank | +0.8 | 1.0 | 1% |  |
| BLICKY | ranged | +0.7 | 1.4 | 0% |  |
| peepoHug | tank | −2.1 | 1.0 | 12% |  |
| SNIFFA | melee | −2.4 | 1.0 | 2% |  |
| Skip | ranged | −3.0 | 1.4 | 8% |  |
| JARVIS | tank | −3.1 | 0.9 | 1% |  |
| smolguh | melee | −3.9 | 1.0 | 9% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| TeaTime | After each turn in battle: the holder heals 5. | +4.6 | 0.7 |
| ZoomerSippy | +5 health. | +4.5 | 0.7 |
| Clap | Start of battle: the friend ahead +2/+2. | +3.8 | 0.6 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +3.7 | 0.7 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +3.0 | 0.6 |
| CheckEm | The first hit on the holder does nothing. | +2.9 | 0.5 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.6 | 0.5 |
| BLADE | +4 attack. | +2.6 | 0.5 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.1 | 0.4 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +6.9 | 1.0 | 2174 |
| GIGACHAD and ChokeDank | +6.1 | 1.0 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.3 per run (Meta (free)), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
