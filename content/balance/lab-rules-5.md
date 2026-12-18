# Balance lab, rules 5

Made by `npm run lab` on 2026-12-18: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 3.18 | 4% | 2.9 | 3.9 | 3.8 | 3.7 | 2.3 | 3.0 | 3.1 | 2.8 |
| 3 | 7.31 | 36% | 7.1 | 8.6 | 7.5 | 8.0 | 7.1 | 7.1 | 6.4 | 6.7 |
| 6 | 6.62 | 32% | 7.0 | 7.6 | 6.6 | 6.8 | 6.6 | 6.5 | 5.3 | 6.5 |
| 9 | 5.00 | 20% | 5.0 | 6.5 | 4.6 | 5.2 | 4.4 | 4.9 | 4.2 | 5.2 |
| 12 | 4.81 | 12% | 4.8 | 6.3 | 4.3 | 5.4 | 4.0 | 4.4 | 4.0 | 5.2 |
| 15 | 4.74 | 10% | 4.8 | 6.2 | 4.3 | 5.0 | 3.8 | 4.1 | 3.8 | 5.9 |
| 18 | 4.80 | 12% | 5.0 | 5.9 | 4.1 | 5.1 | 4.0 | 4.6 | 4.1 | 5.6 |
| 21 | 4.89 | 13% | 5.2 | 6.4 | 3.9 | 5.2 | 4.0 | 4.7 | 4.1 | 5.6 |
| 24 | 4.97 | 13% | 4.6 | 6.5 | 4.2 | 5.4 | 3.8 | 5.1 | 4.6 | 5.5 |
| 27 | 4.79 | 11% | 4.8 | 5.7 | 4.1 | 5.0 | 4.0 | 4.3 | 4.7 | 5.7 |
| 29 | 4.98 | 12% | 5.1 | 5.8 | 4.0 | 5.3 | 4.5 | 4.7 | 4.7 | 5.6 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 4.79 wins** (13% of runs won), and **the best evolved bot (Yee stack) 6.67** (23%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Yee stack | 6.81 | 0.27 | 6.9 / 6.8 | 28% | 97% | 22% | 56%; 30% | 60% | 9.0 | 20%; 37% | yes |
| Tall front | 6.30 | 0.29 | 6.5 / 6.1 | 26% | 41% | 43% | 50%; 35% | 54% | 10.4 | 16%; 33% | yes |
| Meta (free) | 6.15 | 0.28 | 5.9 / 6.4 | 23% | — | — | 48%; 35% | 51% | 12.4 | 13%; 29% | yes |
| Holiday classes | 6.14 | 0.28 | 5.9 / 6.3 | 21% | 79% | 38% | 49%; 34% | 52% | 10.4 | 17%; 34% | yes |
| Roll and merge | 5.79 | 0.29 | 5.9 / 5.7 | 21% | 67% | 56% | 41%; 45% | 48% | 12.9 | 14%; 32% | no |
| Economy and freeze | 5.38 | 0.26 | 5.4 / 5.3 | 12% | 52% | 28% | 45%; 39% | 46% | 12.4 | 10%; 23% | no |
| Item-heavy | 5.22 | 0.29 | 4.7 / 5.8 | 15% | 90% | 62% | 36%; 46% | 44% | 11.5 | 13%; 28% | no |
| Pepe stack | 4.71 | 0.18 | 4.8 / 4.6 | 2% | 80% | 1% | 59%; 26% | 45% | 9.9 | 9%; 21% | no |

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
| meta | — | 42% | **54%** | 49% | **57%** | **53%** | **55%** | 47% |
| yee | **58%** | — | **64%** | **56%** | **64%** | **60%** | **64%** | **54%** |
| pepe | 46% | 36% | — | 44% | **52%** | 48% | 50% | 42% |
| holiday | 51% | 44% | **56%** | — | **57%** | **53%** | **56%** | 48% |
| items | 43% | 36% | 48% | 43% | — | 47% | 47% | 41% |
| merge | 47% | 40% | **52%** | 47% | **53%** | — | **52%** | 44% |
| economy | 45% | 36% | 50% | 44% | **53%** | 48% | — | 44% |
| tall | **53%** | 46% | **58%** | **52%** | **59%** | **56%** | **56%** | — |

- Dominant plan (beats every other one): Yee stack.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant Yee stack; cycles none.
- Evolution 2 alone: dominant none; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Yee stack) over 1000 runs: 6.67 wins on average, standard deviation 2.56, 10th to 90th percentile 3 to 10 wins; 23% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 0% | 1% | 4% | 9% | 9% | 11% | 17% | 11% | 9% | 7% | 23% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 8.6% of battles (draws 4.2%); a generation-0 line in 13.9%; an average line of the final pool in 37.4% (draws 5.0%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 9% (spread between bots 0.83 wins, within a bot 2.59). With 32 random bots added (they average 1.79 wins): 23%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 308 | 27% ± 5% | 6.96 | 1022 | 22% ± 3% | 6.54 |
| lost at least one | 476 | 21% ± 4% | 6.52 | 2300 | 17% ± 2% | 5.74 |
| lost both | 92 | 12% ± 7% | 5.62 | 591 | 13% ± 3% | 5.00 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

47527 battles from the archetype and luck runs. Turns: median 6, 90th percentile 10; 0.0% reach the 60-turn limit. Draws: 5.7% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 3 | 15.6% |
| 3–4 | Igor | 8400 | 4 | 6 | 5.5% |
| 5–6 | cyver | 8375 | 6 | 8 | 3.7% |
| 7+ | PRSEK | 22352 | 8 | 11 | 2.8% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 42.2% | 42.1% | +0.1 | 2.1 |
| Igor | 8000 | 47.3% | 47.7% | −0.4 | 2.2 |
| cyver | 8000 | 47.8% | 48.1% | −0.3 | 2.2 |
| PRSEK | 8000 | 48.5% | 48.9% | −0.4 | 2.2 |

### Dead shops

All archetypes together: 14% of opening shops and 30% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| YEE | melee | +4.1 | 1.1 | 8% |  |
| GODSTINY | tank | +3.6 | 0.9 | 36% |  |
| YEEHAW | ranged | +3.3 | 1.1 | 59% |  |
| DuckerZ | melee | +2.0 | 1.0 | 0% |  |
| PARDNER | ranged | +1.1 | 1.1 | 69% |  |
| REE | melee | +0.7 | 1.2 | 7% |  |
| PepeLaugh | ranged | +0.2 | 0.9 | 12% |  |
| GameOfThrows | ranged | −0.1 | 1.0 | 1% |  |
| BOOMER | tank | −0.6 | 0.9 | 9% |  |
| Abathur | ranged | −1.9 | 1.1 | 66% |  |
| SWEATSTINY | melee | −2.2 | 1.1 | 14% |  |
| GRUG | melee | −2.3 | 1.0 | 1% |  |
| TRUMPED | melee | −2.4 | 1.0 | 2% |  |
| Klappa | ranged | −2.5 | 0.9 | 17% |  |
| OMEGALUL | tank | −3.0 | 1.0 | 4% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| FeelsPeekMan | melee | +9.3 | 1.3 | 6% | strong |
| SOY | ranged | +5.0 | 1.0 | 3% |  |
| YAM | tank | +4.2 | 1.0 | 67% |  |
| YeeLaugh | ranged | +1.7 | 1.0 | 33% |  |
| BINGQILIN | tank | +1.5 | 1.0 | 2% |  |
| GIGACHAD | tank | +0.9 | 1.0 | 1% |  |
| NODDERS | melee | −0.2 | 1.3 | 3% |  |
| FeelsStrongMan | melee | −0.8 | 1.2 | 2% |  |
| MMMM | tank | −1.1 | 1.0 | 6% |  |
| PEPE | tank | −1.5 | 1.2 | 9% |  |
| RaveDoge | ranged | −1.5 | 1.0 | 3% |  |
| DCOLON | ranged | −2.1 | 0.9 | 1% |  |
| SMASHit | melee | −2.6 | 1.4 | 1% |  |
| NAHH | melee | −2.7 | 1.3 | 1% |  |
| PepoPunch | melee | −3.1 | 1.3 | 3% |  |
| OBJECTION | ranged | −3.1 | 1.0 | 8% |  |
| MALARKEY | tank | −4.0 | 1.1 | 2% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| diNOWAY | melee | +6.8 | 1.1 | 6% | strong |
| FISHIES | ranged | +5.2 | 1.3 | 40% |  |
| NAILS | melee | +3.0 | 1.1 | 0% |  |
| guh | tank | +3.0 | 1.1 | 6% |  |
| temmieDank | tank | +2.8 | 1.0 | 0% |  |
| Smadge | melee | +2.4 | 1.1 | 4% |  |
| Susge | ranged | +1.9 | 1.1 | 20% |  |
| KYEK | ranged | +0.5 | 1.1 | 12% |  |
| TeddYEE | tank | −0.8 | 1.1 | 4% |  |
| CORNPOP | tank | −0.9 | 1.1 | 4% |  |
| GAGAGA | melee | −1.4 | 1.0 | 0% |  |
| monkaGun | ranged | −2.1 | 1.1 | 2% |  |
| BONK | melee | −3.6 | 1.1 | 0% |  |
| LETHIMCOOK | tank | −4.0 | 1.1 | 6% |  |
| CINEMA | ranged | −5.4 | 0.9 | 1% | weak |
| ChokeDank | melee | −7.2 | 1.2 | 3% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | ranged | +7.6 | 1.5 | 10% | strong |
| omgBruh | melee | +4.4 | 1.0 | 5% |  |
| Cooked | tank | +2.8 | 1.0 | 3% |  |
| SCHIZO | melee | +1.7 | 0.9 | 0% |  |
| PepoTurtle | tank | +0.8 | 0.8 | 4% |  |
| wcat | tank | −0.3 | 1.0 | 1% |  |
| peepoHug | tank | −0.8 | 0.8 | 11% |  |
| GLIZZY | ranged | −1.1 | 1.4 | 4% |  |
| JARVIS | tank | −2.6 | 0.9 | 1% |  |
| SNIFFA | melee | −2.7 | 0.9 | 1% |  |
| smolguh | melee | −3.3 | 1.0 | 6% |  |
| BLICKY | ranged | −6.5 | 1.5 | 8% | weak |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| TeaTime | After each turn in battle: the holder heals 5. | +5.1 | 0.8 |
| ZoomerSippy | +5 health. | +4.4 | 0.7 |
| Clap | Start of battle: the friend ahead +2/+2. | +3.7 | 0.6 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +3.5 | 0.7 |
| BLADE | +4 attack. | +2.8 | 0.5 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +2.6 | 0.6 |
| CheckEm | The first hit on the holder does nothing. | +2.6 | 0.5 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.4 | 0.5 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.1 | 0.5 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +5.8 | 1.1 | 2548 |
| TRUMPED and MALARKEY | +7.3 | 1.1 | 0 |
| GIGACHAD and ChokeDank | +5.0 | 0.9 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.1 per run (Item-heavy), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
