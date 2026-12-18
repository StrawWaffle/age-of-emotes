# Balance lab, rules 8

Made by `npm run lab` on 2026-12-18: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 3.05 | 4% | 2.6 | 3.3 | 4.0 | 3.6 | 2.4 | 3.0 | 3.0 | 2.5 |
| 3 | 6.95 | 32% | 7.0 | 7.3 | 7.6 | 7.9 | 6.5 | 7.6 | 5.6 | 6.2 |
| 6 | 6.30 | 27% | 7.1 | 6.4 | 6.7 | 6.8 | 6.5 | 6.8 | 4.3 | 5.8 |
| 9 | 5.21 | 14% | 5.8 | 5.4 | 6.0 | 5.5 | 5.0 | 5.6 | 4.0 | 4.3 |
| 12 | 5.31 | 13% | 5.4 | 6.0 | 5.7 | 6.0 | 4.6 | 5.5 | 4.4 | 4.9 |
| 15 | 5.26 | 13% | 5.2 | 5.7 | 5.7 | 6.3 | 4.9 | 5.1 | 4.5 | 4.8 |
| 18 | 5.41 | 14% | 5.7 | 6.0 | 5.7 | 6.4 | 4.8 | 5.1 | 4.6 | 5.0 |
| 21 | 5.13 | 11% | 5.7 | 5.9 | 5.3 | 6.0 | 4.2 | 4.8 | 4.5 | 4.7 |
| 24 | 5.02 | 11% | 5.3 | 5.9 | 5.6 | 5.9 | 4.2 | 4.6 | 4.3 | 4.3 |
| 27 | 5.22 | 11% | 5.3 | 6.2 | 5.8 | 6.1 | 4.4 | 4.9 | 4.5 | 4.7 |
| 29 | 5.11 | 10% | 5.1 | 5.9 | 5.8 | 6.0 | 4.3 | 4.9 | 4.2 | 4.7 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 4.38 wins** (7% of runs won), and **the best evolved bot (Holiday classes) 7.01** (27%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Holiday classes | 6.01 | 0.28 | 5.3 / 6.7 | 18% | 86% | 30% | 52%; 40% | 55% | 10.6 | 19%; 37% | yes |
| Pepe stack | 5.92 | 0.24 | 5.9 / 5.9 | 10% | 71% | 1% | 50%; 38% | 54% | 11.8 | 14%; 30% | yes |
| Yee stack | 5.78 | 0.31 | 6.0 / 5.6 | 20% | 88% | 18% | 56%; 34% | 56% | 9.4 | 17%; 34% | yes |
| Meta (free) | 5.75 | 0.27 | 5.7 / 5.8 | 15% | — | — | 62%; 30% | 51% | 10.8 | 14%; 30% | yes |
| Tall front | 5.15 | 0.29 | 5.7 / 4.6 | 11% | 40% | 28% | 48%; 43% | 48% | 12.6 | 11%; 25% | yes |
| Roll and merge | 5.12 | 0.27 | 4.9 / 5.3 | 9% | 67% | 49% | 50%; 39% | 47% | 11.7 | 11%; 24% | yes |
| Economy and freeze | 4.90 | 0.25 | 4.7 / 5.1 | 7% | 25% | 14% | 59%; 33% | 45% | 13.2 | 8%; 20% | no |
| Item-heavy | 4.62 | 0.30 | 5.3 / 4.0 | 10% | 77% | 54% | 37%; 52% | 42% | 13.8 | 9%; 20% | no |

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
| meta | — | 46% | 47% | 46% | **58%** | **53%** | **57%** | **53%** |
| yee | **54%** | — | 51% | **52%** | **61%** | **57%** | **61%** | **57%** |
| pepe | **53%** | 49% | — | 48% | **61%** | **57%** | **57%** | **55%** |
| holiday | **54%** | 48% | **52%** | — | **61%** | **57%** | **59%** | **57%** |
| items | 42% | 39% | 39% | 39% | — | 47% | 47% | 44% |
| merge | 47% | 43% | 43% | 43% | **53%** | — | **52%** | 49% |
| economy | 43% | 39% | 43% | 41% | **53%** | 48% | — | 49% |
| tall | 47% | 43% | 45% | 43% | **56%** | 51% | 51% | — |

- Dominant plan (beats every other one): none.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant none; cycles none.
- Evolution 2 alone: dominant Holiday classes; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Holiday classes) over 1000 runs: 7.01 wins on average, standard deviation 2.61, 10th to 90th percentile 3 to 10 wins; 27% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 1% | 2% | 3% | 6% | 7% | 9% | 13% | 13% | 12% | 8% | 27% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 11.1% of battles (draws 5.0%); a generation-0 line in 15.2%; an average line of the final pool in 34.6% (draws 5.6%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 9% (spread between bots 0.82 wins, within a bot 2.67). With 32 random bots added (they average 1.73 wins): 21%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 276 | 38% ± 6% | 7.70 | 1244 | 20% ± 2% | 6.57 |
| lost at least one | 633 | 21% ± 3% | 6.66 | 2503 | 13% ± 1% | 5.34 |
| lost both | 213 | 18% ± 5% | 5.99 | 805 | 10% ± 2% | 4.63 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

47455 battles from the archetype and luck runs. Turns: median 6, 90th percentile 9; 0.0% reach the 60-turn limit. Draws: 7.0% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 2 | 4 | 9.8% |
| 3–4 | Igor | 8400 | 5 | 7 | 8.3% |
| 5–6 | cyver | 8350 | 6 | 8 | 8.0% |
| 7+ | PRSEK | 22305 | 7 | 10 | 5.1% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 43.8% | 43.7% | +0.1 | 2.1 |
| Igor | 8000 | 45.9% | 46.1% | −0.2 | 2.1 |
| cyver | 8000 | 46.2% | 46.0% | +0.2 | 2.1 |
| PRSEK | 8000 | 47.2% | 47.3% | −0.1 | 2.2 |

### Dead shops

All archetypes together: 15% of opening shops and 33% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era: 0 is an average emote of its era. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| PARDNER | 1/2, shoots | +7.5 | 1.3 | 70% | strong |
| YEEHAW | 2/2, shoots | +4.2 | 1.3 | 77% |  |
| GameOfThrows | 3/2, shoots | +3.0 | 1.1 | 4% |  |
| OMEGALUL | 2/4 | +2.9 | 1.3 | 5% |  |
| Klappa | 3/2, shoots | +1.9 | 1.2 | 5% |  |
| REE | 4/3 | +0.5 | 1.4 | 10% |  |
| GODSTINY | 2/5 | +0.5 | 1.4 | 24% |  |
| DuckerZ | 4/3 | −0.9 | 1.3 | 7% |  |
| YEE | 4/3 | −1.3 | 1.3 | 8% |  |
| TRUMPED | 3/3 | −2.0 | 1.3 | 21% |  |
| PepeLaugh | 4/4 | −2.9 | 1.3 | 8% |  |
| Abathur | 4/5 | −2.9 | 1.3 | 54% |  |
| SWEATSTINY | 4/4 | −3.2 | 1.3 | 4% |  |
| GRUG | 5/3 | −3.2 | 1.3 | 10% |  |
| BOOMER | 2/5 | −4.1 | 1.3 | 4% |  |

### Igor

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| PEPE | 3/7 | +4.6 | 1.1 | 27% |  |
| YAM | 1/6 | +3.7 | 1.1 | 61% |  |
| SMASHit | 4/3 | +2.8 | 1.1 | 1% |  |
| BINGQILIN | 3/7 | +2.7 | 1.0 | 1% |  |
| SOY | 3/3 | +2.6 | 1.1 | 2% |  |
| GIGACHAD | 3/6 | +1.9 | 1.1 | 0% |  |
| MMMM | 3/7 | +1.6 | 1.1 | 10% |  |
| NODDERS | 5/4 | +0.4 | 1.1 | 3% |  |
| FeelsStrongMan | 5/4 | +0.4 | 1.2 | 3% |  |
| NAHH | 5/4 | −0.3 | 1.1 | 3% |  |
| OBJECTION | 3/3 | −1.3 | 1.1 | 3% |  |
| MALARKEY | 2/6 | −1.8 | 1.1 | 5% |  |
| PepoPunch | 4/3 | −2.3 | 1.2 | 7% |  |
| FeelsPeekMan | 3/2 | −2.9 | 1.2 | 3% |  |
| YeeLaugh | 3/3 | −3.0 | 1.1 | 5% |  |
| RaveDoge | 4/5 | −3.8 | 1.0 | 9% |  |
| DCOLON | 3/4 | −5.3 | 1.0 | 0% | weak |

### cyver

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| monkaGun | 3/1, shoots | +5.5 | 1.3 | 6% | strong |
| FISHIES | 4/3 | +5.0 | 1.3 | 21% |  |
| guh | 4/7 | +3.1 | 1.1 | 6% |  |
| KYEK | 3/4 | +1.7 | 1.2 | 18% |  |
| Smadge | 6/5 | +1.4 | 1.1 | 2% |  |
| diNOWAY | 4/3 | +1.3 | 1.1 | 2% |  |
| Susge | 5/4 | +1.2 | 1.1 | 3% |  |
| temmieDank | 4/9 | +0.9 | 1.2 | 0% |  |
| LETHIMCOOK | 3/10 | −0.4 | 1.1 | 4% |  |
| CINEMA | 5/4 | −0.9 | 1.0 | 1% |  |
| CORNPOP | 4/9 | −2.0 | 1.3 | 1% |  |
| TeddYEE | 2/7 | −2.2 | 1.1 | 3% |  |
| ChokeDank | 5/5 | −3.2 | 1.1 | 7% |  |
| GAGAGA | 6/6 | −3.3 | 1.1 | 10% |  |
| NAILS | 6/5 | −3.8 | 1.0 | 2% |  |
| BONK | 6/5 | −4.4 | 1.0 | 1% |  |

### PRSEK

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | 4/3 | +6.0 | 1.5 | 36% | strong |
| BLICKY | 4/3, shoots | +3.7 | 1.4 | 12% |  |
| peepoHug | 4/12 | +1.6 | 1.3 | 4% |  |
| omgBruh | 8/6 | +0.4 | 1.3 | 3% |  |
| wcat | 5/12 | −0.4 | 1.3 | 2% |  |
| Cooked | 5/12 | −0.6 | 1.3 | 1% |  |
| GLIZZY | 4/4 | −0.6 | 1.3 | 4% |  |
| smolguh | 6/8 | −1.0 | 1.3 | 8% |  |
| PepoTurtle | 4/11 | −1.1 | 1.3 | 5% |  |
| JARVIS | 5/12 | −1.8 | 1.3 | 10% |  |
| SCHIZO | 8/6 | −2.8 | 1.3 | 1% |  |
| SNIFFA | 8/9 | −3.4 | 1.3 | 4% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| Clap | Start of battle: the friend ahead +2/+2. | +5.3 | 0.7 |
| ZoomerSippy | +5 health. | +5.3 | 0.7 |
| TeaTime | After each turn in battle: the holder heals 5. | +4.5 | 0.7 |
| BLADE | +4 attack. | +4.2 | 0.6 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +4.0 | 0.8 |
| CheckEm | The first hit on the holder does nothing. | +3.8 | 0.6 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +3.4 | 0.7 |
| RapThis | Before attack: +1/+1, at most 3 times. | +3.1 | 0.6 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.7 | 0.6 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +3.1 | 1.0 | 8766 |
| TRUMPED and MALARKEY | +4.3 | 1.1 | 0 |
| GIGACHAD and ChokeDank | +6.3 | 1.1 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 1.3 per run (Holiday classes), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
