# Balance lab, rules 4

Made by `npm run lab` on 2026-12-17: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 3.07 | 3% | 2.7 | 3.6 | 3.6 | 3.4 | 2.7 | 3.0 | 2.8 | 2.7 |
| 3 | 6.97 | 31% | 7.1 | 7.6 | 6.7 | 7.7 | 7.5 | 7.4 | 5.6 | 6.3 |
| 6 | 6.01 | 25% | 6.2 | 6.6 | 4.8 | 6.4 | 6.1 | 7.7 | 4.5 | 5.8 |
| 9 | 5.40 | 16% | 5.7 | 5.8 | 4.4 | 5.9 | 5.4 | 6.4 | 4.1 | 5.4 |
| 12 | 4.75 | 9% | 5.4 | 5.4 | 4.2 | 5.2 | 4.1 | 5.3 | 3.8 | 4.6 |
| 15 | 4.93 | 12% | 5.4 | 5.8 | 4.2 | 5.6 | 4.0 | 5.7 | 3.9 | 4.9 |
| 18 | 4.92 | 11% | 5.3 | 5.8 | 3.8 | 5.6 | 4.3 | 5.5 | 4.1 | 4.9 |
| 21 | 4.61 | 9% | 5.3 | 5.5 | 3.9 | 4.9 | 4.2 | 4.6 | 3.8 | 4.8 |
| 24 | 4.86 | 10% | 5.2 | 5.8 | 4.4 | 5.2 | 4.1 | 4.6 | 4.1 | 5.5 |
| 27 | 4.49 | 9% | 5.3 | 5.2 | 3.9 | 4.9 | 4.1 | 4.3 | 3.8 | 4.5 |
| 29 | 4.58 | 9% | 4.9 | 5.6 | 3.9 | 4.8 | 4.2 | 4.4 | 4.0 | 4.8 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 4.62 wins** (13% of runs won), and **the best evolved bot (Roll and merge) 5.18** (18%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Yee stack | 5.51 | 0.28 | 5.7 / 5.3 | 14% | 96% | 10% | 53%; 33% | 58% | 8.4 | 16%; 28% | yes |
| Holiday classes | 5.29 | 0.26 | 5.3 / 5.3 | 12% | 81% | 39% | 55%; 33% | 56% | 10.8 | 15%; 30% | yes |
| Meta (free) | 5.18 | 0.30 | 5.0 / 5.4 | 13% | — | — | 42%; 45% | 52% | 10.4 | 17%; 33% | yes |
| Tall front | 4.92 | 0.30 | 4.8 / 5.0 | 13% | 48% | 30% | 44%; 44% | 51% | 11.5 | 12%; 25% | yes |
| Roll and merge | 4.72 | 0.31 | 4.6 / 4.8 | 12% | 67% | 63% | 44%; 43% | 47% | 10.4 | 15%; 30% | yes |
| Pepe stack | 3.98 | 0.19 | 4.0 / 4.0 | 1% | 78% | 1% | 51%; 36% | 46% | 11.2 | 10%; 23% | no |
| Economy and freeze | 3.84 | 0.24 | 3.0 / 4.7 | 5% | 50% | 21% | 54%; 33% | 45% | 15.9 | 14%; 29% | no |
| Item-heavy | 3.81 | 0.29 | 3.7 / 3.9 | 7% | 80% | 27% | 35%; 56% | 45% | 10.2 | 12%; 23% | no |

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
| meta | — | 45% | **56%** | 47% | **56%** | **53%** | **55%** | **53%** |
| yee | **55%** | — | **59%** | **54%** | **60%** | **58%** | **62%** | **58%** |
| pepe | 44% | 41% | — | 39% | 50% | 48% | **52%** | 46% |
| holiday | **53%** | 46% | **61%** | — | **61%** | **58%** | **59%** | **54%** |
| items | 44% | 40% | 50% | 39% | — | 49% | 51% | 44% |
| merge | 47% | 42% | **52%** | 42% | 51% | — | 50% | 47% |
| economy | 45% | 38% | 48% | 41% | 49% | 50% | — | 44% |
| tall | 47% | 42% | **54%** | 46% | **56%** | **53%** | **56%** | — |

- Dominant plan (beats every other one): Yee stack.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant Yee stack; cycles none.
- Evolution 2 alone: dominant Yee stack; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Roll and merge) over 1000 runs: 5.18 wins on average, standard deviation 3.17, 10th to 90th percentile 1 to 10 wins; 18% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 5% | 8% | 10% | 15% | 9% | 11% | 9% | 6% | 4% | 4% | 18% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 20.9% of battles (draws 4.9%); a generation-0 line in 23.9%; an average line of the final pool in 43.0% (draws 5.0%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 8% (spread between bots 0.75 wins, within a bot 2.54). With 32 random bots added (they average 1.70 wins): 18%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 202 | 27% ± 6% | 6.29 | 997 | 15% ± 2% | 5.70 |
| lost at least one | 647 | 15% ± 3% | 4.65 | 2633 | 9% ± 1% | 4.28 |
| lost both | 179 | 9% ± 4% | 3.50 | 775 | 6% ± 2% | 3.30 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

42574 battles from the archetype and luck runs. Turns: median 6, 90th percentile 9; 0.0% reach the 60-turn limit. Draws: 5.7% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 4 | 12.9% |
| 3–4 | Igor | 8400 | 4 | 6 | 5.3% |
| 5–6 | cyver | 8279 | 6 | 8 | 4.1% |
| 7+ | PRSEK | 17495 | 8 | 11 | 3.2% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 44.0% | 44.0% | −0.1 | 2.1 |
| Igor | 8000 | 47.4% | 47.7% | −0.3 | 2.2 |
| cyver | 8000 | 48.2% | 47.9% | +0.3 | 2.2 |
| PRSEK | 8000 | 48.5% | 48.3% | +0.2 | 2.2 |

### Dead shops

All archetypes together: 14% of opening shops and 28% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| PARDNER | ranged | +3.1 | 1.1 | 60% |  |
| YEE | melee | +2.9 | 1.2 | 7% |  |
| YEEHAW | ranged | +2.6 | 1.1 | 70% |  |
| GODSTINY | tank | +2.4 | 0.9 | 40% |  |
| REE | melee | +1.4 | 1.3 | 10% |  |
| DuckerZ | melee | +1.1 | 1.1 | 5% |  |
| GameOfThrows | ranged | +0.6 | 1.0 | 2% |  |
| BOOMER | tank | +0.6 | 0.9 | 1% |  |
| PepeLaugh | ranged | −0.1 | 1.0 | 8% |  |
| GRUG | melee | −2.4 | 1.1 | 1% |  |
| Klappa | ranged | −2.7 | 1.0 | 17% |  |
| SWEATSTINY | melee | −3.0 | 1.1 | 7% |  |
| OMEGALUL | tank | −3.0 | 1.0 | 2% |  |
| Abathur | ranged | −3.4 | 1.1 | 64% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| FeelsPeekMan | melee | +6.7 | 1.2 | 13% | strong |
| YeeLaugh | ranged | +3.4 | 0.9 | 12% |  |
| YAM | tank | +2.8 | 1.1 | 60% |  |
| NODDERS | melee | +1.3 | 1.2 | 2% |  |
| RaveDoge | ranged | +0.6 | 0.8 | 2% |  |
| BINGQILIN | tank | +0.2 | 0.9 | 1% |  |
| GIGACHAD | tank | −0.1 | 0.9 | 1% |  |
| DCOLON | ranged | −0.8 | 0.8 | 5% |  |
| SMASHit | melee | −1.2 | 1.3 | 0% |  |
| MMMM | tank | −1.4 | 0.9 | 2% |  |
| FeelsStrongMan | melee | −1.5 | 1.3 | 3% |  |
| PEPE | tank | −1.6 | 1.0 | 3% |  |
| PepoPunch | melee | −2.4 | 1.3 | 3% |  |
| NAHH | melee | −2.9 | 1.3 | 2% |  |
| OBJECTION | ranged | −3.2 | 1.0 | 3% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| FISHIES | ranged | +8.3 | 1.3 | 34% | strong |
| diNOWAY | melee | +6.2 | 1.0 | 5% | strong |
| NAILS | melee | +3.0 | 1.0 | 2% |  |
| guh | tank | +2.6 | 1.1 | 8% |  |
| Susge | ranged | +2.6 | 1.1 | 37% |  |
| Smadge | melee | +1.6 | 1.0 | 4% |  |
| temmieDank | tank | +1.3 | 1.0 | 4% |  |
| CORNPOP | tank | −0.7 | 1.2 | 4% |  |
| LETHIMCOOK | tank | −1.5 | 1.1 | 4% |  |
| GAGAGA | melee | −1.5 | 0.9 | 0% |  |
| TeddYEE | tank | −1.7 | 1.1 | 4% |  |
| KYEK | ranged | −1.9 | 1.0 | 13% |  |
| BONK | melee | −3.8 | 1.0 | 1% |  |
| monkaGun | ranged | −4.0 | 1.1 | 7% |  |
| CINEMA | ranged | −5.0 | 1.0 | 8% |  |
| ChokeDank | melee | −5.4 | 1.1 | 3% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | ranged | +4.8 | 1.4 | 35% |  |
| omgBruh | melee | +2.8 | 1.0 | 0% |  |
| PepoTurtle | tank | +1.8 | 0.8 | 2% |  |
| Cooked | tank | +1.8 | 1.0 | 3% |  |
| SCHIZO | melee | +1.3 | 1.0 | 1% |  |
| peepoHug | tank | −0.0 | 0.9 | 13% |  |
| wcat | tank | −1.4 | 1.0 | 3% |  |
| GLIZZY | ranged | −1.6 | 1.4 | 6% |  |
| smolguh | melee | −1.9 | 1.0 | 8% |  |
| JARVIS | tank | −2.2 | 0.9 | 1% |  |
| SNIFFA | melee | −2.2 | 0.9 | 0% |  |
| BLICKY | ranged | −3.3 | 1.5 | 3% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| SoyPoint | Start of battle: 2 damage to the enemy front. | +5.6 | 0.8 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +5.5 | 0.7 |
| CheckEm | The first hit on the holder does nothing. | +4.9 | 0.7 |
| ZoomerSippy | +2 health. | +4.1 | 0.6 |
| Clap | Start of battle: the friend ahead +2/+2. | +4.0 | 0.6 |
| TeaTime | After each turn in battle: the holder heals 3. | +3.7 | 0.6 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.6 | 0.5 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.4 | 0.5 |
| BLADE | +4 attack. | +2.2 | 0.5 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +5.0 | 1.0 | 3471 |
| GIGACHAD and ChokeDank | +6.5 | 1.0 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.7 per run (Economy and freeze), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
