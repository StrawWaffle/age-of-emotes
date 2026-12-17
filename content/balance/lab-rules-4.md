# Balance lab, rules 4

Made by `npm run lab` on 2026-12-17: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 3.05 | 3% | 2.8 | 3.6 | 3.7 | 3.4 | 2.7 | 3.0 | 2.8 | 2.6 |
| 3 | 7.08 | 31% | 7.7 | 7.3 | 6.7 | 7.6 | 7.3 | 7.7 | 5.7 | 6.5 |
| 6 | 6.18 | 27% | 5.7 | 6.8 | 5.0 | 6.8 | 6.7 | 7.5 | 4.3 | 6.5 |
| 9 | 5.34 | 15% | 5.7 | 6.3 | 4.5 | 5.6 | 4.9 | 6.1 | 4.4 | 5.3 |
| 12 | 4.66 | 10% | 4.8 | 6.0 | 3.7 | 4.8 | 4.4 | 5.1 | 3.9 | 4.7 |
| 15 | 4.34 | 8% | 4.7 | 5.1 | 3.5 | 5.0 | 3.9 | 5.0 | 3.2 | 4.4 |
| 18 | 4.85 | 10% | 5.4 | 5.6 | 4.0 | 5.3 | 4.2 | 5.4 | 4.0 | 4.9 |
| 21 | 4.55 | 8% | 4.8 | 5.4 | 4.0 | 5.2 | 3.7 | 4.8 | 3.9 | 4.5 |
| 24 | 4.78 | 9% | 5.3 | 5.2 | 4.0 | 6.0 | 4.2 | 5.1 | 4.2 | 4.4 |
| 27 | 4.58 | 10% | 5.2 | 5.1 | 3.6 | 5.3 | 4.0 | 5.2 | 3.6 | 4.7 |
| 29 | 4.36 | 7% | 4.6 | 4.8 | 4.1 | 4.9 | 3.7 | 4.7 | 3.5 | 4.7 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 4.57 wins** (8% of runs won), and **the best evolved bot (Holiday classes) 5.72** (16%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Holiday classes | 5.06 | 0.26 | 4.8 / 5.3 | 9% | 71% | 22% | 50%; 42% | 55% | 9.9 | 13%; 27% | yes |
| Tall front | 4.80 | 0.26 | 4.4 / 5.2 | 10% | 31% | 39% | 43%; 49% | 50% | 10.7 | 14%; 29% | yes |
| Roll and merge | 4.70 | 0.25 | 4.7 / 4.7 | 9% | 65% | 46% | 41%; 51% | 51% | 10.7 | 13%; 27% | yes |
| Meta (free) | 4.68 | 0.23 | 4.5 / 4.8 | 6% | — | — | 43%; 50% | 53% | 10.1 | 13%; 25% | yes |
| Yee stack | 4.66 | 0.28 | 5.1 / 4.2 | 8% | 92% | 12% | 35%; 57% | 53% | 7.3 | 20%; 36% | yes |
| Item-heavy | 4.00 | 0.24 | 3.9 / 4.1 | 4% | 92% | 50% | 46%; 46% | 45% | 9.8 | 11%; 22% | no |
| Pepe stack | 4.00 | 0.15 | 3.8 / 4.2 | 0% | 84% | 1% | 53%; 37% | 47% | 11.6 | 8%; 20% | no |
| Economy and freeze | 3.89 | 0.21 | 3.3 / 4.5 | 4% | 38% | 18% | 47%; 45% | 46% | 13.4 | 8%; 18% | no |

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
| meta | — | 50% | **56%** | 48% | **57%** | **52%** | **57%** | **52%** |
| yee | 50% | — | **55%** | 48% | **57%** | 51% | **55%** | **53%** |
| pepe | 44% | 45% | — | 41% | **53%** | 45% | **54%** | 47% |
| holiday | **52%** | **52%** | **59%** | — | **59%** | **54%** | **58%** | **54%** |
| items | 43% | 43% | 47% | 41% | — | 46% | 49% | 46% |
| merge | 48% | 49% | **55%** | 46% | **54%** | — | **53%** | 51% |
| economy | 43% | 45% | 46% | 42% | 51% | 47% | — | 46% |
| tall | 48% | 47% | **53%** | 46% | **54%** | 49% | **54%** | — |

- Dominant plan (beats every other one): Holiday classes.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant Yee stack; cycles none.
- Evolution 2 alone: dominant Holiday classes; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Holiday classes) over 1000 runs: 5.72 wins on average, standard deviation 2.86, 10th to 90th percentile 2 to 10 wins; 16% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 1% | 6% | 8% | 7% | 16% | 15% | 7% | 7% | 10% | 6% | 16% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 13.7% of battles (draws 5.3%); a generation-0 line in 19.8%; an average line of the final pool in 37.1% (draws 5.8%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 7% (spread between bots 0.61 wins, within a bot 2.26). With 32 random bots added (they average 1.50 wins): 19%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 205 | 22% ± 6% | 6.52 | 890 | 10% ± 2% | 5.44 |
| lost at least one | 685 | 13% ± 3% | 5.38 | 2908 | 7% ± 1% | 4.49 |
| lost both | 253 | 10% ± 4% | 4.92 | 1046 | 6% ± 1% | 4.00 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

42381 battles from the archetype and luck runs. Turns: median 6, 90th percentile 9; 0.0% reach the 60-turn limit. Draws: 4.7% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 3 | 8.6% |
| 3–4 | Igor | 8400 | 4 | 6 | 5.3% |
| 5–6 | cyver | 8323 | 6 | 8 | 3.9% |
| 7+ | PRSEK | 17258 | 8 | 11 | 2.8% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 44.3% | 44.2% | +0.1 | 2.1 |
| Igor | 8000 | 47.2% | 47.2% | −0.0 | 2.2 |
| cyver | 8000 | 47.2% | 47.7% | −0.5 | 2.2 |
| PRSEK | 8000 | 48.3% | 48.2% | +0.1 | 2.2 |

### Dead shops

All archetypes together: 15% of opening shops and 30% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| GODSTINY | tank | +3.3 | 1.0 | 41% |  |
| PARDNER | ranged | +3.0 | 1.1 | 51% |  |
| REE | melee | +2.3 | 1.3 | 9% |  |
| YEEHAW | ranged | +2.2 | 1.1 | 67% |  |
| DuckerZ | melee | +1.7 | 1.1 | 5% |  |
| GameOfThrows | ranged | +0.7 | 1.0 | 7% |  |
| YEE | melee | +0.4 | 1.2 | 6% |  |
| BOOMER | tank | +0.0 | 0.9 | 5% |  |
| PepeLaugh | ranged | −0.0 | 0.9 | 7% |  |
| SWEATSTINY | melee | −1.4 | 1.1 | 7% |  |
| Klappa | ranged | −2.6 | 0.9 | 18% |  |
| GRUG | melee | −3.0 | 1.2 | 0% |  |
| OMEGALUL | tank | −3.3 | 1.0 | 5% |  |
| Abathur | ranged | −3.3 | 1.0 | 64% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| FeelsPeekMan | melee | +4.8 | 1.2 | 17% |  |
| YAM | tank | +4.6 | 1.1 | 55% |  |
| YeeLaugh | ranged | +3.7 | 0.9 | 14% |  |
| NODDERS | melee | +0.8 | 1.1 | 5% |  |
| BINGQILIN | tank | +0.5 | 0.9 | 4% |  |
| RaveDoge | ranged | +0.4 | 0.9 | 1% |  |
| SMASHit | melee | −0.2 | 1.3 | 2% |  |
| FeelsStrongMan | melee | −0.5 | 1.1 | 4% |  |
| GIGACHAD | tank | −0.5 | 1.0 | 1% |  |
| DCOLON | ranged | −0.8 | 0.9 | 2% |  |
| MMMM | tank | −1.6 | 0.9 | 3% |  |
| NAHH | melee | −1.8 | 1.2 | 4% |  |
| PepoPunch | melee | −3.0 | 1.2 | 5% |  |
| PEPE | tank | −3.1 | 1.1 | 5% |  |
| OBJECTION | ranged | −3.3 | 1.0 | 2% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Susge | ranged | +8.5 | 1.0 | 39% | strong |
| diNOWAY | melee | +4.0 | 1.0 | 4% |  |
| guh | tank | +3.6 | 1.0 | 6% |  |
| Smadge | melee | +3.0 | 1.0 | 7% |  |
| NAILS | melee | +2.3 | 1.1 | 3% |  |
| KYEK | ranged | +1.6 | 1.1 | 5% |  |
| temmieDank | tank | +1.5 | 1.1 | 6% |  |
| monkaGun | ranged | +0.4 | 1.1 | 5% |  |
| CORNPOP | tank | −0.3 | 1.2 | 4% |  |
| GAGAGA | melee | −0.9 | 0.9 | 0% |  |
| CINEMA | ranged | −1.3 | 1.0 | 6% |  |
| TeddYEE | tank | −2.3 | 1.1 | 3% |  |
| LETHIMCOOK | tank | −2.5 | 1.0 | 4% |  |
| BONK | melee | −3.3 | 1.0 | 0% |  |
| ChokeDank | melee | −5.1 | 1.1 | 4% | weak |
| FISHIES | ranged | −9.2 | 1.1 | 33% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | ranged | +4.0 | 1.3 | 35% |  |
| omgBruh | melee | +2.9 | 0.9 | 1% |  |
| SCHIZO | melee | +1.5 | 0.9 | 2% |  |
| Cooked | tank | +1.5 | 1.0 | 8% |  |
| PepoTurtle | tank | +0.7 | 0.8 | 3% |  |
| peepoHug | tank | −0.4 | 0.9 | 14% |  |
| GLIZZY | ranged | −0.7 | 1.3 | 6% |  |
| JARVIS | tank | −0.9 | 0.9 | 1% |  |
| wcat | tank | −0.9 | 1.0 | 3% |  |
| smolguh | melee | −1.8 | 0.9 | 8% |  |
| SNIFFA | melee | −2.6 | 0.9 | 1% |  |
| BLICKY | ranged | −3.3 | 1.4 | 2% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| SoyPoint | Start of battle: 2 damage to the enemy front. | +5.7 | 0.8 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +5.1 | 0.7 |
| Clap | Start of battle: the friend ahead +2/+2. | +4.8 | 0.7 |
| CheckEm | The first hit on the holder does nothing. | +4.7 | 0.6 |
| ZoomerSippy | +2 health. | +4.2 | 0.6 |
| TeaTime | After each turn in battle: the holder heals 3. | +3.1 | 0.6 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.9 | 0.5 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.5 | 0.5 |
| BLADE | +4 attack. | +2.2 | 0.5 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +5.5 | 1.0 | 3509 |
| GIGACHAD and ChokeDank | +6.2 | 0.9 | 1 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.2 per run (Economy and freeze), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
