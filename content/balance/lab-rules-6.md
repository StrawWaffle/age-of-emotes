# Balance lab, rules 6

Made by `npm run lab` on 2026-12-18: 8 archetypes of 16 bots, 30 generations, 6 runs each per generation, evolved 2 times independently; 400 runs per archetype to judge it, 1000 runs of one bot for luck, 8 runs each of 288 bots for the policy's share, 4000 paired lines per matchup, 3000 paired battles per emote, item and duo test, seed 1. Every population started with the game's CPU genome and a mutation of it among random bots. Simulated players only; no player data. How it works is at the top of `scripts/vod-lab.ts`; the archetypes are in `scripts/lab/plans.ts`.

## How the bots did

Average wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins; averaged over the 2 evolutions.

| Generation | Average | Runs won | meta | yee | pepe | holiday | items | merge | economy | tall |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2.26 | 2% | 2.0 | 3.0 | 2.9 | 2.8 | 1.5 | 1.9 | 2.2 | 1.8 |
| 3 | 6.43 | 23% | 6.9 | 8.0 | 6.6 | 6.6 | 6.2 | 6.1 | 5.6 | 5.6 |
| 6 | 5.56 | 17% | 6.3 | 7.0 | 5.5 | 6.4 | 4.8 | 5.6 | 4.2 | 4.7 |
| 9 | 5.06 | 15% | 5.6 | 6.1 | 4.9 | 6.1 | 4.1 | 4.9 | 4.5 | 4.3 |
| 12 | 4.74 | 10% | 4.6 | 6.1 | 4.6 | 5.7 | 3.7 | 4.6 | 4.3 | 4.3 |
| 15 | 5.28 | 13% | 5.5 | 6.3 | 5.3 | 6.0 | 4.6 | 5.2 | 4.8 | 4.4 |
| 18 | 5.18 | 13% | 5.0 | 6.2 | 5.4 | 6.1 | 4.3 | 5.0 | 4.5 | 5.0 |
| 21 | 5.44 | 16% | 5.1 | 7.1 | 5.4 | 6.4 | 4.1 | 5.3 | 5.2 | 5.1 |
| 24 | 5.39 | 11% | 5.1 | 6.7 | 5.3 | 6.3 | 4.5 | 5.1 | 5.0 | 5.0 |
| 27 | 5.36 | 12% | 4.9 | 6.6 | 5.5 | 6.1 | 4.5 | 4.7 | 5.1 | 5.4 |
| 29 | 5.36 | 14% | 5.0 | 7.2 | 5.2 | 5.7 | 4.5 | 4.6 | 4.9 | 5.6 |

Against the final pool (the last two generations of every archetype in every evolution), **the game's CPU (the genome in `src/sim/cpu-genome.json`) averages 3.94 wins** (3% of runs won), and **the best evolved bot (Yee stack) 7.26** (38%). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.

## Archetypes

Each archetype's 4 best bots from each evolution, 400 runs in all against the final pool. *Wins*: average wins per run, ± two standard errors; *by evolution*: the same for the bots of each evolution, which shows how much a plan's fortune depends on how its evolution went. *Matches plan*: the share of its lines from round 5 on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. *Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. *Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. *Viable* means within 1 win per run of the best archetype.

| Archetype | Wins | ± | By evolution | Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Yee stack | 7.01 | 0.30 | 6.9 / 7.1 | 34% | 98% | 3% | 39%; 53% | 66% | 7.9 | 22%; 40% | yes |
| Holiday classes | 5.82 | 0.30 | 5.9 / 5.8 | 18% | 81% | 21% | 36%; 55% | 53% | 9.5 | 17%; 37% | no |
| Pepe stack | 5.51 | 0.22 | 5.3 / 5.7 | 3% | 95% | 1% | 43%; 45% | 49% | 7.0 | 11%; 20% | no |
| Tall front | 5.30 | 0.30 | 5.2 / 5.4 | 12% | 31% | 29% | 26%; 67% | 51% | 8.1 | 15%; 27% | no |
| Meta (free) | 5.29 | 0.26 | 5.2 / 5.4 | 9% | — | — | 46%; 44% | 49% | 7.7 | 11%; 22% | no |
| Roll and merge | 5.01 | 0.27 | 5.2 / 4.8 | 9% | 55% | 28% | 26%; 63% | 44% | 10.3 | 13%; 25% | no |
| Economy and freeze | 4.91 | 0.29 | 4.9 / 4.9 | 10% | 44% | 45% | 32%; 56% | 46% | 13.7 | 8%; 19% | no |
| Item-heavy | 4.52 | 0.27 | 4.9 / 4.1 | 5% | 95% | 48% | 22%; 65% | 41% | 12.1 | 4%; 8% | no |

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
| meta | — | 37% | 49% | 45% | **58%** | **55%** | **54%** | 49% |
| yee | **63%** | — | **63%** | **62%** | **71%** | **68%** | **68%** | **64%** |
| pepe | 51% | 37% | — | 44% | **59%** | **54%** | 51% | 47% |
| holiday | **55%** | 38% | **56%** | — | **62%** | **58%** | **56%** | 50% |
| items | 42% | 29% | 41% | 38% | — | 50% | 45% | 44% |
| merge | 45% | 32% | 46% | 42% | 50% | — | 48% | 43% |
| economy | 46% | 32% | 49% | 44% | **55%** | 52% | — | 44% |
| tall | 51% | 36% | **53%** | 50% | **56%** | **57%** | **56%** | — |

- Dominant plan (beats every other one): Yee stack.
- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): none.
- Evolution 1 alone: dominant Yee stack; cycles none.
- Evolution 2 alone: dominant Yee stack; cycles none.

## Game health

### Luck against skill

- **One bot, many seeds.** The best bot (Yee stack) over 1000 runs: 7.26 wins on average, standard deviation 2.92, 10th to 90th percentile 3 to 10 wins; 38% of its runs reach 10.

  | Wins | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Runs | 1% | 2% | 6% | 5% | 7% | 6% | 11% | 7% | 7% | 10% | 38% |

- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in 12.9% of battles (draws 5.9%); a generation-0 line in 17.2%; an average line of the final pool in 34.6% (draws 6.4%). Random bots die early, so their battles are mostly in the first rounds.
- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. Among the 256 evolved bots: 8% (spread between bots 0.83 wins, within a bot 2.72). With 32 random bots added (they average 1.33 wins): 23%. 8 runs a bot, so these are rough.

### Snowballing

P(run reaches 10 wins) by the first two rounds, ± two standard errors.

| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |
|---|---|---|---|---|---|---|
| won both | 46 | 57% ± 15% | 8.50 | 357 | 23% ± 4% | 6.90 |
| lost at least one | 898 | 37% ± 3% | 7.13 | 3535 | 18% ± 1% | 5.70 |
| lost both | 403 | 33% ± 5% | 6.61 | 1336 | 16% ± 2% | 5.02 |

A lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.

### Battles

46564 battles from the archetype and luck runs. Turns: median 7, 90th percentile 10; 0.0% reach the 60-turn limit. Draws: 5.5% ± 0.2%.

| Rounds | Era | Battles | Median turns | 90th percentile | Draws |
|---|---|---|---|---|---|
| 1–2 | Ancient | 8400 | 3 | 5 | 9.6% |
| 3–4 | Igor | 8400 | 6 | 8 | 5.7% |
| 5–6 | cyver | 8309 | 7 | 9 | 5.5% |
| 7+ | PRSEK | 21455 | 8 | 10 | 3.9% |

### Seats

The player's line is always side 0 (`finishRound`), the saved line side 1. Final lines against final lines from the same era, 4000 pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.

| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |
|---|---|---|---|---|---|
| Ancient | 8000 | 44.1% | 43.9% | +0.1 | 2.1 |
| Igor | 8000 | 46.7% | 46.8% | −0.1 | 2.2 |
| cyver | 8000 | 47.0% | 47.1% | −0.1 | 2.2 |
| PRSEK | 8000 | 47.7% | 47.8% | −0.0 | 2.2 |

### Dead shops

All archetypes together: 15% of opening shops and 30% of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.

## Emotes

*Worth*: percentage points of battles won when this emote takes the place of another emote of its era in an evolved line (same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era: 0 is an average emote of its era. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.

### Ancient

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| YEEHAW | 2/2, shoots | +4.9 | 1.3 | 72% |  |
| PARDNER | 1/2, shoots | +4.6 | 1.3 | 70% |  |
| OMEGALUL | 2/4 | +3.6 | 1.2 | 9% |  |
| GameOfThrows | 3/2, shoots | +2.4 | 1.2 | 1% |  |
| Klappa | 3/2, shoots | +0.4 | 1.2 | 1% |  |
| DuckerZ | 4/3 | −0.3 | 1.2 | 1% |  |
| PepeLaugh | 4/4 | −0.9 | 1.2 | 18% |  |
| REE | 4/3 | −1.3 | 1.4 | 5% |  |
| SWEATSTINY | 4/4 | −1.3 | 1.3 | 11% |  |
| YEE | 4/3 | −1.4 | 1.3 | 4% |  |
| TRUMPED | 3/3 | −1.7 | 1.3 | 6% |  |
| GODSTINY | 2/5 | −1.7 | 1.4 | 36% |  |
| Abathur | 4/5 | −1.8 | 1.3 | 56% |  |
| GRUG | 5/3 | −1.9 | 1.3 | 7% |  |
| BOOMER | 2/5 | −3.6 | 1.3 | 10% |  |

### Igor

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| SOY | 3/3 | +5.1 | 1.1 | 0% |  |
| SMASHit | 4/3 | +4.1 | 1.3 | 1% |  |
| PEPE | 3/7 | +4.0 | 1.1 | 20% |  |
| YAM | 1/6 | +3.2 | 1.2 | 58% |  |
| BINGQILIN | 3/7 | +3.0 | 1.1 | 2% |  |
| GIGACHAD | 3/6 | +2.8 | 1.1 | 2% |  |
| MMMM | 3/7 | +1.4 | 1.1 | 7% |  |
| FeelsStrongMan | 5/4 | +0.5 | 1.3 | 3% |  |
| NAHH | 5/4 | −0.3 | 1.2 | 2% |  |
| MALARKEY | 2/6 | −1.3 | 1.1 | 2% |  |
| NODDERS | 5/4 | −1.3 | 1.2 | 4% |  |
| OBJECTION | 3/3 | −1.6 | 1.2 | 2% |  |
| RaveDoge | 4/5 | −2.3 | 1.0 | 3% |  |
| YeeLaugh | 3/3 | −3.3 | 1.2 | 4% |  |
| FeelsPeekMan | 3/2 | −3.4 | 1.2 | 9% |  |
| PepoPunch | 4/3 | −5.1 | 1.3 | 7% |  |
| DCOLON | 3/4 | −5.6 | 1.2 | 1% | weak |

### cyver

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| monkaGun | 3/1, shoots | +4.7 | 1.4 | 12% |  |
| Smadge | 6/5 | +2.2 | 1.1 | 3% |  |
| KYEK | 3/4 | +2.2 | 1.3 | 13% |  |
| guh | 4/7 | +1.6 | 1.2 | 7% |  |
| Susge | 5/4 | +1.6 | 1.2 | 4% |  |
| diNOWAY | 4/3 | +1.2 | 1.2 | 5% |  |
| temmieDank | 4/9 | +1.2 | 1.2 | 3% |  |
| CORNPOP | 4/9 | +0.4 | 1.3 | 2% |  |
| CINEMA | 5/4 | +0.3 | 1.2 | 0% |  |
| LETHIMCOOK | 3/10 | +0.1 | 1.2 | 5% |  |
| FISHIES | 4/3 | −0.2 | 1.3 | 28% |  |
| GAGAGA | 6/6 | −2.2 | 1.1 | 1% |  |
| TeddYEE | 2/7 | −2.4 | 1.2 | 5% |  |
| ChokeDank | 5/5 | −3.3 | 1.1 | 8% |  |
| NAILS | 6/5 | −3.3 | 1.2 | 6% |  |
| BONK | 6/5 | −4.2 | 1.1 | 2% |  |

### PRSEK

| Emote | Stats | Worth | ± | Picked | |
|---|---|---|---|---|---|
| Skip | 4/3 | +5.1 | 1.4 | 41% |  |
| BLICKY | 4/3, shoots | +2.2 | 1.4 | 8% |  |
| omgBruh | 8/6 | +1.2 | 1.4 | 4% |  |
| PepoTurtle | 4/11 | +0.8 | 1.1 | 4% |  |
| GLIZZY | 4/4 | +0.5 | 1.3 | 12% |  |
| wcat | 5/12 | +0.1 | 1.3 | 1% |  |
| peepoHug | 4/12 | −0.4 | 1.3 | 25% |  |
| Cooked | 5/12 | −0.5 | 1.3 | 6% |  |
| JARVIS | 5/12 | −0.6 | 1.2 | 4% |  |
| SCHIZO | 8/6 | −2.4 | 1.2 | 0% |  |
| SNIFFA | 8/9 | −2.8 | 1.2 | 10% |  |
| smolguh | 6/8 | −3.2 | 1.3 | 7% |  |

## Items

*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.

| Item | Effect | Worth | ± |
|---|---|---|---|
| BLADE | +4 attack. | +5.3 | 0.7 |
| Clap | Start of battle: the friend ahead +2/+2. | +5.1 | 0.8 |
| ZoomerSippy | +5 health. | +4.4 | 0.7 |
| TeaTime | After each turn in battle: the holder heals 5. | +4.1 | 0.7 |
| ApeHands | Faint: the holder comes back once as a 1/1. | +3.6 | 0.7 |
| RapThis | Before attack: +1/+1, at most 3 times. | +3.5 | 0.6 |
| SoyPoint | Start of battle: 2 damage to the enemy front. | +3.1 | 0.7 |
| CheckEm | The first hit on the holder does nothing. | +2.8 | 0.6 |
| Chatting | The friend ahead repeats its ability once, at the holder’s level. | +2.8 | 0.6 |

## Duos

*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.

| Duo | Worth | ± | Times the best bot formed it in 1000 runs |
|---|---|---|---|
| PARDNER and YEEHAW | +2.8 | 1.1 | 7041 |
| TRUMPED and MALARKEY | +5.5 | 1.2 | 0 |
| GIGACHAD and ChokeDank | +7.2 | 1.1 | 0 |

## Limits

- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.
- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.
- The ± values cover the sampling of runs and battles, not how evolution went. The 2 evolutions disagree on a plan's wins by up to 0.8 per run (Item-heavy), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more `--repeats` narrows it.
- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.
- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (`/api/admin/balance`).
