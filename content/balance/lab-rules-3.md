# Balance lab, rules 3

Made by `npm run lab` on 2026-12-17: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2.54 | 3% | 2.4 | 2.9 | 2.6 | 2.9 | 2.3 | 2.5 | 2.6 | 2.3 |
| 3 | 6.84 | 26% | 7.4 | 7.6 | 6.1 | 7.5 | 7.6 | 7.4 | 5.3 | 5.8 |
| 6 | 5.96 | 24% | 6.8 | 6.2 | 5.0 | 6.2 | 5.8 | 7.7 | 3.8 | 6.2 |
| 9 | 5.27 | 17% | 5.4 | 5.7 | 4.1 | 6.1 | 4.8 | 6.7 | 3.2 | 6.2 |
| 12 | 5.17 | 14% | 5.9 | 5.9 | 4.3 | 5.4 | 4.3 | 5.9 | 3.5 | 6.1 |
| 15 | 4.98 | 13% | 5.7 | 6.0 | 4.1 | 5.5 | 3.9 | 6.3 | 2.9 | 5.6 |
| 18 | 4.73 | 12% | 5.8 | 5.8 | 3.5 | 5.4 | 3.7 | 5.3 | 2.7 | 5.7 |
| 21 | 4.49 | 9% | 5.6 | 5.7 | 3.4 | 5.1 | 3.7 | 4.6 | 3.0 | 4.7 |
| 24 | 4.90 | 10% | 5.7 | 6.0 | 3.8 | 5.6 | 3.8 | 5.3 | 3.5 | 5.6 |
| 27 | 4.42 | 8% | 5.5 | 5.2 | 3.1 | 5.2 | 3.2 | 4.6 | 3.5 | 5.0 |
| 29 | 4.36 | 8% | 4.9 | 5.5 | 3.4 | 4.9 | 2.9 | 5.0 | 3.5 | 4.8 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 4.72 wins** (6% of runs won), and **the best evolved bot (Yee stack) 6.08** (20%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Meta (free) | 5.57 | 0.27 | 5.4 / 5.8 | 16% | — | — | 52%; 38% | 54% | 11.2 | 17%; 33% | yes |
| Holiday classes | 5.54 | 0.25 | 5.5 / 5.6 | 14% | 78% | 50% | 71%; 20% | 59% | 11.0 | 14%; 29% | yes |
| Yee stack | 5.49 | 0.28 | 6.0 / 5.0 | 14% | 95% | 17% | 55%; 32% | 57% | 11.5 | 15%; 30% | yes |
| Tall front | 5.30 | 0.29 | 5.4 / 5.2 | 16% | 48% | 44% | 50%; 39% | 53% | 11.4 | 17%; 32% | yes |
| Roll and merge | 4.64 | 0.28 | 4.4 / 4.8 | 11% | 65% | 56% | 52%; 36% | 53% | 11.4 | 15%; 31% | yes |
| Economy and freeze | 4.03 | 0.21 | 3.5 / 4.6 | 3% | 40% | 23% | 63%; 27% | 44% | 11.9 | 10%; 22% | no |
| Pepe stack | 3.78 | 0.15 | 3.8 / 3.8 | 0% | 83% | 1% | 66%; 23% | 43% | 8.7 | 11%; 22% | no |
| Item-heavy | 3.45 | 0.22 | 3.5 / 3.4 | 1% | 78% | 20% | 42%; 46% | 37% | 12.1 | 7%; 16% | no |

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
| meta | — | 47% | **59%** | 46% | **64%** | 51% | **58%** | 51% |
| yee | **53%** | — | **61%** | 50% | **67%** | **54%** | **63%** | **54%** |
| pepe | 41% | 39% | — | 33% | **57%** | 41% | **53%** | 40% |
| holiday | **54%** | 50% | **67%** | — | **70%** | **55%** | **64%** | **55%** |
| items | 36% | 33% | 43% | 30% | — | 35% | 42% | 37% |
| merge | 49% | 46% | **59%** | 45% | **65%** | — | **58%** | 51% |
| economy | 42% | 37% | 47% | 36% | **58%** | 42% | — | 43% |
| tall | 49% | 46% | **60%** | 45% | **63%** | 49% | **57%** | — |

- Dominant plan (beats every other one): none.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant none; cycles none.
- Evolution 2 alone: dominant none; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Yee stack) over 1000 runs: 6.08 wins on average, standard deviation 2.67, 10th to 90th percentile 3 to 10 wins; 20% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 0% | 2% | 5% | 10% | 17% | 12% | 12% | 11% | 6% | 5% | 20% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 11.2% of battles (draws 3.6%); a generation-0 line in 16.9%; an average line of the final pool in 35.3% (draws 4.5%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 14% (spread between bots 0.97 wins, within a bot 2.42). With 32 random bots added (they average 2.11 wins): 22%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 560 | 22% ± 3% | 6.41 | 1685 | 13% ± 2% | 5.66 |
| lost at least one | 316 | 16% ± 4% | 5.36 | 2012 | 9% ± 1% | 4.37 |
| lost both | 44 | 7% ± 8% | 3.91 | 433 | 7% ± 2% | 3.36 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

43360 battles from the archetype and luck runs. Turns: median 6, 90th percentile 10; 0.0% reach the 60-turn limit. Draws: 4.8% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 3 | 10.5% |
| 3–4 | Igor | 8400 | 4 | 6 | 4.2% |
| 5–6 | cyver | 8337 | 6 | 8 | 3.4% |
| 7+ | PRSEK | 18223 | 8 | 11 | 3.0% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 44.4% | 43.2% | +1.1 | 2.1 |
| Igor | 8000 | 49.0% | 46.6% | +2.4 | 2.2 |
| cyver | 8000 | 49.6% | 47.0% | +2.7 | 2.2 |
| PRSEK | 8000 | 49.5% | 47.7% | +1.8 | 2.2 |

### Dead shops

All archetypes together: 13% of opening shops and 27% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: 0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| YEE | melee | +2.8 | 1.1 | 8% |  |
| GODSTINY | tank | +2.6 | 0.8 | 36% |  |
| YEEHAW | ranged | +2.5 | 1.0 | 70% |  |
| PARDNER | ranged | +1.7 | 1.1 | 55% |  |
| GameOfThrows | ranged | +1.0 | 0.9 | 3% |  |
| DuckerZ | melee | +1.0 | 1.1 | 6% |  |
| BOOMER | tank | +0.3 | 0.8 | 1% |  |
| REE | melee | −1.0 | 1.2 | 9% |  |
| GRUG | melee | −1.2 | 1.1 | 0% |  |
| PepeLaugh | ranged | −1.2 | 0.9 | 8% |  |
| SWEATSTINY | melee | −1.7 | 1.1 | 5% |  |
| Klappa | ranged | −1.8 | 0.9 | 26% |  |
| Abathur | ranged | −2.3 | 1.0 | 64% |  |
| OMEGALUL | tank | −2.9 | 1.0 | 2% |  |

### Igor

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| FeelsPeekMan | melee | +8.3 | 1.1 | 13% | strong |
| YAM | tank | +4.3 | 1.0 | 58% |  |
| YeeLaugh | ranged | +4.2 | 0.8 | 11% |  |
| BINGQILIN | tank | +1.3 | 0.9 | 2% |  |
| GIGACHAD | tank | +0.3 | 0.9 | 1% |  |
| NODDERS | melee | +0.2 | 1.2 | 4% |  |
| RaveDoge | ranged | −0.2 | 0.8 | 1% |  |
| SMASHit | melee | −1.5 | 1.3 | 1% |  |
| DCOLON | ranged | −1.9 | 0.8 | 3% |  |
| NAHH | melee | −2.0 | 1.2 | 3% |  |
| MMMM | tank | −2.0 | 0.9 | 2% |  |
| OBJECTION | ranged | −2.1 | 0.9 | 1% |  |
| FeelsStrongMan | melee | −2.4 | 1.2 | 5% |  |
| PepoPunch | melee | −2.8 | 1.2 | 4% |  |
| PEPE | tank | −3.8 | 1.0 | 4% |  |

### cyver

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Susge | ranged | +7.8 | 1.0 | 38% | strong |
| diNOWAY | melee | +5.5 | 1.0 | 6% | strong |
| NAILS | melee | +2.4 | 1.0 | 2% |  |
| Smadge | melee | +2.3 | 1.0 | 5% |  |
| KYEK | ranged | +2.0 | 1.1 | 7% |  |
| guh | tank | +1.9 | 1.0 | 6% |  |
| temmieDank | tank | +1.8 | 1.0 | 7% |  |
| monkaGun | ranged | +0.1 | 1.0 | 4% |  |
| CORNPOP | tank | −0.7 | 1.1 | 3% |  |
| GAGAGA | melee | −0.7 | 0.9 | 0% |  |
| TeddYEE | tank | −0.8 | 1.0 | 3% |  |
| CINEMA | ranged | −1.3 | 1.0 | 6% |  |
| LETHIMCOOK | tank | −2.2 | 0.9 | 3% |  |
| BONK | melee | −3.3 | 0.9 | 0% |  |
| ChokeDank | melee | −6.1 | 1.0 | 3% | weak |
| FISHIES | ranged | −8.6 | 1.1 | 29% | weak |

### PRSEK

| Emote | Role | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | ranged | +16.6 | 1.3 | 42% | strong |
| omgBruh | melee | +3.8 | 0.9 | 2% |  |
| Cooked | tank | +2.4 | 0.8 | 7% |  |
| SCHIZO | melee | +1.9 | 0.8 | 2% |  |
| PepoTurtle | tank | +0.7 | 0.8 | 1% |  |
| JARVIS | tank | −0.6 | 0.8 | 1% |  |
| peepoHug | tank | −1.0 | 0.9 | 12% |  |
| wcat | tank | −1.5 | 0.8 | 4% |  |
| SNIFFA | melee | −2.2 | 0.8 | 1% |  |
| smolguh | melee | −3.6 | 0.9 | 8% |  |
| GLIZZY | ranged | −8.0 | 1.4 | 4% | weak |
| BLICKY | ranged | −8.5 | 1.4 | 2% | weak |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| SoyPoint | Start of battle: 2 damage to the enemy front. | +5.8 | 0.7 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +5.4 | 0.7 |
| CheckEm | The first hit on the holder does nothing. | +4.8 | 0.6 |
| ZoomerSippy | +2 health. | +4.3 | 0.6 |
| Clap | Start of battle: the friend ahead +2/+2. | +4.2 | 0.6 |
| TeaTime | After each turn in battle: the holder heals 3. | +3.3 | 0.6 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.7 | 0.5 |
| RapThis | Before attack: +1/+1, at most 3 times. | +2.4 | 0.5 |
| BLADE | +4 attack. | +2.1 | 0.5 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +5.5 | 0.9 | 2065 |
| GIGACHAD and ChokeDank | +5.8 | 0.9 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.1 per run (Economy and freeze), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
