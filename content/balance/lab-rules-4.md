# Balance lab, rules 4

Made by `npm run lab` on 2026-12-17: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 4.79 | 6% | 4.4 | 5.4 | 5.7 | 5.1 | 4.4 | 4.6 | 4.2 | 4.5 |
| 3 | 7.59 | 49% | 7.1 | 8.5 | 8.2 | 7.7 | 7.6 | 8.0 | 6.5 | 7.1 |
| 6 | 6.79 | 38% | 6.2 | 8.3 | 7.2 | 6.6 | 7.3 | 7.4 | 4.6 | 6.9 |
| 9 | 6.12 | 25% | 6.2 | 7.2 | 6.1 | 5.9 | 6.9 | 6.9 | 4.0 | 5.6 |
| 12 | 5.46 | 15% | 5.7 | 5.9 | 5.7 | 5.1 | 5.5 | 6.4 | 4.1 | 5.2 |
| 15 | 4.92 | 12% | 4.8 | 5.3 | 5.1 | 4.9 | 4.8 | 6.1 | 3.6 | 4.7 |
| 18 | 5.66 | 16% | 5.7 | 6.2 | 5.4 | 5.3 | 6.0 | 6.6 | 4.0 | 6.1 |
| 21 | 4.90 | 13% | 4.7 | 5.5 | 4.8 | 5.1 | 4.8 | 5.5 | 3.6 | 5.3 |
| 24 | 5.13 | 11% | 5.3 | 5.3 | 4.9 | 5.0 | 5.0 | 5.3 | 4.1 | 6.1 |
| 27 | 5.17 | 14% | 5.2 | 5.3 | 5.0 | 5.0 | 5.0 | 5.9 | 3.9 | 6.0 |
| 29 | 4.90 | 12% | 4.5 | 5.3 | 4.9 | 4.7 | 4.8 | 5.2 | 3.8 | 5.9 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 2.81 wins** (5% of runs won), and **the best evolved bot (Tall front) 6.92** (30%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Tall front | 6.22 | 0.31 | 5.4 / 7.0 | 23% | 42% | 32% | 36%; 51% | 57% | 12.1 | 13%; 28% | yes |
| Yee stack | 5.66 | 0.32 | 6.7 / 4.7 | 18% | 93% | 9% | 37%; 53% | 54% | 11.3 | 14%; 29% | yes |
| Item-heavy | 5.26 | 0.29 | 5.3 / 5.2 | 10% | 82% | 56% | 40%; 49% | 50% | 13.9 | 10%; 23% | yes |
| Holiday classes | 5.08 | 0.27 | 5.8 / 4.3 | 9% | 85% | 21% | 43%; 44% | 50% | 10.7 | 12%; 25% | no |
| Roll and merge | 5.01 | 0.33 | 4.8 / 5.3 | 16% | 65% | 45% | 34%; 54% | 51% | 13.3 | 13%; 26% | no |
| Pepe stack | 4.69 | 0.24 | 4.3 / 5.1 | 3% | 72% | 0% | 38%; 50% | 47% | 12.7 | 10%; 23% | no |
| Meta (free) | 4.67 | 0.31 | 5.1 / 4.3 | 9% | — | — | 39%; 47% | 47% | 10.1 | 13%; 28% | no |
| Economy and freeze | 3.97 | 0.25 | 3.7 / 4.2 | 4% | 38% | 25% | 49%; 38% | 43% | 13.7 | 5%; 15% | no |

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
| meta | — | 46% | 47% | 46% | 47% | 45% | **55%** | 41% |
| yee | **54%** | — | **56%** | **52%** | **53%** | **53%** | **59%** | 47% |
| pepe | **53%** | 44% | — | 47% | 47% | 46% | 51% | 42% |
| holiday | **54%** | 48% | **53%** | — | 49% | 50% | **55%** | 43% |
| items | **53%** | 47% | **53%** | 51% | — | 49% | **56%** | 44% |
| merge | **55%** | 47% | **54%** | 50% | 51% | — | **56%** | 45% |
| economy | 45% | 41% | 49% | 45% | 44% | 44% | — | 38% |
| tall | **59%** | **53%** | **58%** | **57%** | **56%** | **55%** | **62%** | — |

- Dominant plan (beats every other one): Tall front.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant none; cycles none.
- Evolution 2 alone: dominant Tall front; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Tall front) over 1000 runs: 6.92 wins on average, standard deviation 3.01, 10th to 90th percentile 2 to 10 wins; 30% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 4% | 3% | 4% | 6% | 5% | 7% | 7% | 15% | 11% | 9% | 30% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 10.2% of battles (draws 5.6%); a generation-0 line in 12.3%; an average line of the final pool in 35.2% (draws 5.2%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 11% (spread between bots 0.98 wins, within a bot 2.80). With 32 random bots added (they average 1.13 wins): 24%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 194 | 36% ± 7% | 7.95 | 735 | 21% ± 3% | 6.66 |
| lost at least one | 702 | 26% ± 3% | 6.50 | 2963 | 14% ± 1% | 5.16 |
| lost both | 230 | 23% ± 6% | 5.56 | 1046 | 11% ± 2% | 4.28 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

45314 battles from the archetype and luck runs. Turns: median 7, 90th percentile 10; 0.0% reach the 60-turn limit. Draws: 5.2% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 3 | 12.1% |
| 3–4 | Igor | 8400 | 5 | 7 | 5.0% |
| 5–6 | cyver | 8206 | 6 | 8 | 3.6% |
| 7+ | PRSEK | 20308 | 9 | 11 | 3.1% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 42.6% | 42.8% | −0.1 | 2.1 |
| Igor | 8000 | 47.3% | 47.3% | +0.0 | 2.2 |
| cyver | 8000 | 47.4% | 47.9% | −0.5 | 2.2 |
| PRSEK | 8000 | 48.6% | 48.2% | +0.5 | 2.2 |

### Dead shops

All archetypes together: 12% of opening shops and 26% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| GODSTINY | tank | +4.7 | 0.9 | 26% |  |
| YEEHAW | ranged | +3.7 | 1.1 | 52% |  |
| DuckerZ | melee | +3.2 | 1.0 | 4% |  |
| PARDNER | ranged | +2.5 | 1.1 | 63% |  |
| YEE | melee | +2.4 | 1.2 | 11% |  |
| REE | melee | +1.6 | 1.3 | 6% |  |
| PepeLaugh | ranged | +0.5 | 1.0 | 14% |  |
| GameOfThrows | ranged | +0.1 | 0.9 | 3% |  |
| BOOMER | tank | −1.3 | 0.9 | 7% |  |
| GRUG | melee | −2.5 | 1.0 | 2% |  |
| Klappa | ranged | −3.1 | 1.0 | 25% |  |
| OMEGALUL | tank | −3.4 | 0.9 | 3% |  |
| Abathur | ranged | −3.8 | 1.1 | 66% |  |
| SWEATSTINY | melee | −4.6 | 1.1 | 15% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| YeeLaugh | ranged | +4.8 | 1.0 | 22% |  |
| FeelsPeekMan | melee | +2.7 | 1.1 | 8% |  |
| NODDERS | melee | +1.6 | 1.0 | 6% |  |
| SMASHit | melee | +1.3 | 1.1 | 0% |  |
| YAM | tank | +1.1 | 1.1 | 61% |  |
| BINGQILIN | tank | +0.4 | 0.9 | 2% |  |
| RaveDoge | ranged | +0.4 | 0.9 | 5% |  |
| FeelsStrongMan | melee | +0.3 | 0.9 | 4% |  |
| PEPE | tank | +0.1 | 1.1 | 7% |  |
| GIGACHAD | tank | −0.1 | 1.0 | 2% |  |
| MMMM | tank | −1.5 | 0.9 | 4% |  |
| DCOLON | ranged | −1.9 | 0.9 | 4% |  |
| NAHH | melee | −2.0 | 1.1 | 1% |  |
| OBJECTION | ranged | −3.2 | 1.0 | 4% |  |
| PepoPunch | melee | −4.0 | 1.1 | 12% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| diNOWAY | melee | +9.7 | 1.2 | 5% | strong |
| FISHIES | ranged | +7.0 | 1.3 | 30% | strong |
| Susge | ranged | +4.3 | 1.2 | 31% |  |
| guh | tank | +2.2 | 1.2 | 4% |  |
| NAILS | melee | +2.1 | 1.2 | 1% |  |
| temmieDank | tank | +1.9 | 1.2 | 0% |  |
| Smadge | melee | +0.4 | 1.2 | 4% |  |
| TeddYEE | tank | −0.3 | 1.2 | 3% |  |
| LETHIMCOOK | tank | −1.8 | 1.2 | 6% |  |
| GAGAGA | melee | −1.9 | 1.1 | 1% |  |
| CORNPOP | tank | −2.0 | 1.3 | 4% |  |
| KYEK | ranged | −2.4 | 1.1 | 17% |  |
| BONK | melee | −2.8 | 1.1 | 0% |  |
| monkaGun | ranged | −3.2 | 1.1 | 5% |  |
| CINEMA | ranged | −5.8 | 1.0 | 0% | weak |
| ChokeDank | melee | −7.6 | 1.3 | 3% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| omgBruh | melee | +4.1 | 1.0 | 6% |  |
| Cooked | tank | +1.6 | 1.0 | 1% |  |
| PepoTurtle | tank | +1.5 | 0.8 | 3% |  |
| SCHIZO | melee | +1.4 | 1.0 | 1% |  |
| Skip | ranged | +0.8 | 1.3 | 41% |  |
| peepoHug | tank | +0.5 | 0.9 | 11% |  |
| BLICKY | ranged | −0.1 | 1.5 | 4% |  |
| GLIZZY | ranged | −0.6 | 1.4 | 3% |  |
| wcat | tank | −1.7 | 1.0 | 8% |  |
| JARVIS | tank | −1.9 | 0.9 | 1% |  |
| smolguh | melee | −2.2 | 1.0 | 9% |  |
| SNIFFA | melee | −3.2 | 1.0 | 1% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| TeaTime | After each turn in battle: the holder heals 5. | +5.5 | 0.8 |
| ZoomerSippy | +5 health. | +4.7 | 0.7 |
| Clap | Start of battle: the friend ahead +2/+2. | +4.0 | 0.7 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +3.7 | 0.7 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +3.1 | 0.6 |
| CheckEm | The first hit on the holder does nothing. | +2.9 | 0.6 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.3 | 0.5 |
| BLADE | +4 attack. | +2.1 | 0.5 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.0 | 0.4 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +5.8 | 1.0 | 2923 |
| GIGACHAD and ChokeDank | +6.1 | 1.0 | 2 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 2.0 per run (Yee stack), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
