# Age of Emotes

A destiny.gg emote auto-battler in the browser. **VOD mode** (below) is the game for
now; the live lane battle in the spirit of the flash game Age of War is on ice (owner,
17 Dec): hidden from the menu, still reachable with the test links (`/?cpu=normal`).

## The game

- **Ages are emote eras**, dated by each emote's first upload: Ancient (before the
  Oct 2020 emote history), Igor (to Apr 2023), cyver (to Jun 2025), PRSEK (since).
  Each age has a melee, ranged and heavy unit, a turret and a special:

  | Age | Melee | Ranged | Heavy | Turret | Special |
  |---|---|---|---|---|---|
  | Ancient | GRUG | Klappa | BOOMER | OverRustle | AngelThump |
  | Igor | PepoPunch | DCOLON | GIGACHAD | COPIUM | MALARKEY |
  | cyver | BONK | monkaGun | LETHIMCOOK | Stare | RIPBOZO |
  | PRSEK | SCHIZO | BLICKY | JARVIS | glorp | ALARMA |

- **Holiday variants**: an emote's Christmas, Halloween or Pride picture (destiny.gg's
  `theme` 2, 3, 4) is a sidegrade of that unit at the same cost. Christmas: +30% HP,
  −15% damage, slower. Halloween: +30% damage, −20% HP. Pride: faster walk and attacks,
  less HP and damage. Live, you pick a variant per emote between eras; in VOD mode some
  shop offers come as variants, and the holiday is a class there. Only pictures sorted as the same character count
  (`content/emote-versions.json`, made with the dev versions tool at `/versions.html`);
  a holiday picture of a different character with the same name is never used.
- **Stats come from chat** (`emoteStats` in `src/sim/roster.ts`): every emote is
  ranked against all current emotes by its 2025–26 use in chat. More uses means
  more HP, more distinct users means more damage, more uses per user (a few people
  spamming it) means faster attacks. Each moves a stat at most 12% either way and the
  cost follows the gain, so famous emotes are stronger but not a better deal.
- **Overtime** keeps games finite: from 12 minutes units hit 20% harder each
  minute, from 18 minutes both bases lose 1% of their max HP every 3 seconds.

- **Age-ups are a moment**: each era has its own base (a cave, a palisade, a castle,
  a neon tower), the field flashes and shakes, a fanfare plays, and in CPU games the
  fight slows down for a beat.
- **Specials differ by era**: AngelThump floats down in columns of light, MALARKEY
  stampedes across the lane, RIPBOZO rises from tombstones in the dark, ALARMA swoops in
  under red sirens. Each has its own sound.
- **Taunts**: T then 1–8 shows a numbered taunt (an emote in a speech bubble and a chat
  line) to both players. Online they go through the server, one per player every 2.5 s.

## VOD mode

The async mode, turn-based like Super Auto Pets: shop between rounds (10 gold, emotes
3, roll 1, freeze, sell, three copies merge to level 2 and six to level 3, one held item
per emote), then your line of six fights a line from the same round, front against
front, until one side is empty. 60 emotes with one ability each; Yee, Pepe and the
holiday variants are classes with bonuses; Yee and Pepe deal +1 damage to each other.
Signed out, the other side is a CPU line and the run lives in your browser. Design and the owner's notes:
`content/vod-abilities.md`; rules in `src/sim/vod.ts` and `src/sim/vod-roster.ts`;
`npm run lab` measures balance with evolved bots (below; `npx tsx scripts/vod-balance.ts`
is the older quick check). `/?vod=1` opens it (`&fresh=1` starts
a new run).

**Online runs** (`server/vod.ts`, `src/client/vod-online.ts`): signed in, the run lives
on the server. The browser keeps the moves of the turn being shopped
(`aoe-vod-online-v1`, so a reload keeps them) and End turn sends them; the server
replays them with the same rules (a refused move returns 409 with the server's run,
which the browser adopts), saves the line as it fought, and picks the opponent: another
player's line from the same round and rules version (`VOD_RULES` in `src/sim/vod.ts`),
closest in record, one of the ten closest at random, never the same player twice in a
run; a CPU line when there is none. It fights the battle and keeps the result
(`vod_runs`, `vod_lines`, `vod_battles` in `server/db.ts`), and the browser plays the
same battle back from the same data. The battle's seed, the CPU line and the next shop's
random state are dealt by the server as the round is fought (`secretInt` in
`server/secret.ts`, an HMAC with a random key kept in the database, passed to
`finishRound` as `seed` and `reseed`), so the run the browser holds doesn't tell what comes
next. The battle row keeps the seed and the CPU's seed, for replays. If the two disagree, the server's count stands and
the browser sends an error report. At most 60 new runs a player a day. Bump
`VOD_RULES` with every balance patch so lines from older rules stop being picked.

**Daily challenge** (`src/sim/daily.ts`, `GET`/`POST /api/vod/daily`): one run a day, turning
over at midnight US Eastern time (EST/EDT) by the server's clock (`GET /daily` sends its clock
and the next reset, and the menu counts down to it),
from the day's secret seed, so everyone opens the same shop, and each round's CPU line,
battle seed and next shop are dealt from the day and the round (`'daily-cpu'`, `'daily-battle'`,
`'daily-shop'`), so everyone meets the same lines and the same moves get the same result, but
nobody can work out a day's shops and opponents ahead to rehearse it. Signed in it's played
on the server like an online run (a `vod_runs` row with `daily` set), one attempt per player and day: starting again
picks the attempt up, a finished one is refused. An attempt from yesterday can still be
finished; one that a balance patch interrupted starts over. Daily lines are kept (for the
balance report) but never picked as opponents: they all grow from one shop. Signed out it
plays in the browser (`aoe-vod-daily-v1`) from the public `dailySeed(day)`: a practice daily
with other shops, not ranked. The daily board ranks finished
runs by wins, then lives left, then fewer rounds, then who finished first; the last turn's
reply says where the run placed. `?daily=1` opens it.

**Boards** (`server/boards.ts`, `/api/vod/boards/daily`, `/season`, `/hide`; the Boards dialog in
`src/client/boards.ts`): today's daily, and the season, which is one rules version: each
player's best online run (not dailies), 10-win runs first by fewest losses then earliest,
then everyone else's best record. The season tab has the YEE vs PEPE tally: rounds won this
season by each team's players. Top 50, plus your own place when it's lower. Names show by
default; "Hide me from boards" (`users.hide_from_boards`) takes a player off every board for
everyone else, and they still see their own place. Readable signed out.

**A balance patch**: bump `VOD_RULES` in `src/sim/vod.ts` and add its notes at the top of
`src/client/patch-notes.ts`. Players see the new notes once on the menu (`aoe.patch-seen`;
the footer's Patch notes shows them any time); an online run on older rules ends, and
the menu says how far it got. `src/sim/vod-golden.test.ts` pins a hash of 40 CPU-played
runs to the rules number, so a change that alters battles fails the tests until `VOD_RULES`
and the pinned hash go up together.

**Duos** (`DUOS` in `src/sim/vod.ts`): emotes that combine on destiny.gg (a
`.emote.A + .emote.B` rule in its CSS) get a bonus standing side by side, in either order:
PARDNER and YEEHAW both +2/+2; GIGACHAD holds ChokeDank (+2/+2, its hits take twice the
attack). The other CSS pairs need emotes that aren't in VOD (SOY + Clap, TRUMPED +
MALARKEY) or are items. A card says an emote has a duo; it names the partner once this
browser has seen the duo go off in a battle (`aoe.duos`).

**Balance lab** (`npm run lab`, `scripts/vod-lab.ts`): simulated players, before real
numbers exist. 48 bots, each a genome of wants (how much it wants each emote and item,
where it puts each emote, when it merges, sells or rolls; `scripts/lab/bot.ts`), play whole
runs against the lines the generation before left, matched as the server matches. They line
up by trying swaps against a few of those lines. The bots that win most are kept, crossed
and mutated, 30 generations. Then paired tests over the last generation's lines
(`scripts/lab/tests.ts`): one emote swapped for another of its era and role in the same
place, an item given or not, a duo side by side or one slot apart, each fought against the
same opponents with the same seeds, 2000 battles a test. The report goes to
`content/balance/lab-rules-<VOD_RULES>.md` (and `.json`): each emote's worth against the
average of its era and role, how often the bots pick it, items and duos (`--workers`,
`--scale`, `--pop`, `--gens`, `--runs`, `--samples`, `--seed`).
To try a balance change: change the rules, run it again and compare. Each emote swap gets
one end of shop turn on both lines, so emotes that grow in the shop (Abathur, YAM,
LETHIMCOOK, FISHIES) aren't measured as if they never had a turn. **The CPU plays the best
bot** (`botShop` and `arrangeBy` in `src/sim/vod.ts` with `src/sim/cpu-genome.json`);
`npm run lab -- --save-cpu` writes a new one, and also `src/sim/cpu-plans.json`: the best
genome for each strategy plan. From round 4 each CPU profile plays one plan (its card says
which: `PLAN_STYLE`), with the plan shopping code in `src/sim/vod-plans.ts`, shared with the
lab; rounds 1–3 use the plain bot. Changing it changes CPU lines, so it goes
with a rules bump. Rules 3 was tuned this way, four rounds of changes (17 Dec), and rules 4
from the strategy bots (seat order by lot, Pepe tiers, items 2 gold, BLICKY, GLIZZY, Susge,
Pride, easier CPUs in rounds 1–3; `CPU_EASY_ROUNDS`). Rules 5 (18 Dec) added TRUMPED, SOY and
MALARKEY with their destiny.gg pairs; the lab now gives emotes the old genome doesn't know random
wants, so the CPU learns them too. The emote test credits FISHIES with
the cheers it gives in the shop. Two seeds agree
closely on emote worth (correlation 0.93 on 17 Dec); which emotes the bots pick varies
more from seed to seed. `runBattle(a, b, seed, false)` skips the frames for this.

**Strategies in the lab** (`scripts/lab/plans.ts`): besides the free "meta" bots, seven
fixed plans each evolve as their own population of 16 (Yee stack, Pepe stack, holiday
classes, item-heavy, roll and merge, economy and freeze, tall front), all against one
shared pool, and the whole evolution runs twice from different seeds. Plan bots can also
freeze. The report adds each plan's wins and how often its lines fit the plan, a matchup
matrix, and game health: how much of a run is luck, whether early losses decide it,
battle length and draws, seat bias and dead shops. About 4 minutes with defaults;
`--scale 0.3 --repeats 1` takes ~20 s for a quick look. `npx tsx scripts/lab-diff.ts
old.json new.json` lists what moved between two reports (compare reports made with the
same seed and options; the ± covers run and battle sampling, not how evolution went).

**First-run tips** (`COACH` in `src/client/vod-coach.ts`, `aoe.coach`): five notes, each next
to what it's about (buy, the front, roll/freeze/sell, End turn, then merging in round 2).
A tip moves on when you do the thing or press Got it; Skip tips ends them.

**Feedback** (menu footer and the bar on the battle result): bug reports and emote ideas go to
`POST /api/feedback` (`server/feedback.ts`; 8 an hour per address in memory, 30 a day
per account). **Admin pages** at `https://age-of-emotes-api.strawwaffle.dev/api/admin`
(`server/admin.ts`): the feedback (with Delete); **Players**, found by name, each with
their runs, tournaments, unlocks, addresses and feedback, and **Suspend** (1, 7 or 30 days
or no end, with a reason the player sees) or Lift (`server/suspend.ts`: no new runs,
daily or tournament seats, out of any tournament, lines out of the pool and records off
the boards; the card, history and feedback still work); **Tournaments**, each with its
standings and Take out (placed below everyone still in, no reward); and **VOD balance**, the win rate of lines
with each emote, item and class, overall and by rounds, against players, CPU lines or
both (`server/vod-report.ts`; `npx tsx scripts/vod-report.ts <data dir>` prints the same
from a copy of the database). They ask for a key; only its SHA-256 is in the code
(`ADMIN_KEY_SHA256` in the environment overrides it), the key itself is kept outside the repo.

The screen (`src/client/vod.ts`; the battle canvas in `vod-battle.ts`, its drawing helpers and
shared battle state in `vod-draw.ts`, browser saves in `vod-store.ts`) is one board after Super Auto Pets and Hearthstone:
your line on top with the front on the right, the shop under it, Roll / Sell or Freeze /
End turn along the bottom, and the battle plays in the same box. Drag a shop emote onto
the line to buy it (onto the same emote to merge), drag the line to reorder, drag onto
Sell or Freeze; or tap a thing and then where it goes. Hover, or a long press on touch,
shows a card with the ability, what its keywords mean and the level. Like Super Auto
Pets there is no portrait layout: an upright phone is asked to turn sideways, and on
Android the run goes fullscreen in landscape. Keys: R roll, F freeze, S
sell, Enter end turn, Space skip the battle, P pause it.

The look is an MS Paint meme on ruled paper (owner's pick of four drafts, 17 Dec):
marker-outlined cards, a sticky-note shop, words in Patrick Hand. Numbers stay in heavy
Rubik on solid stickers that differ in shape and colour (attack on an orange
starburst, health on a red heart, gold on a yellow coin with a rim) so they read at a
glance. Round, lives, wins, gold, the class counts, the shop and "front" are buttons:
tap (or hover, or focus from the keyboard) for a note on what they mean; "?" opens the
compendium's Basics page. On a phone held sideways the cards are sized by the width,
with their stats on the card's bottom edge and the Shop label in the margin.
Each emote's era is a die in its card's top-right corner, like Super Auto Pets' tiers:
one pip for Ancient up to four for PRSEK, the face darker for later eras.
There is a dark version (gel pen on black paper): it follows the device unless the
player picks light or dark with the button in the menu or the top bar (`aoe.theme`,
`src/client/theme.ts`; colours are CSS variables that the battle canvas reads too).
The menu is on the same paper; on a phone held sideways it splits into two columns so
nothing scrolls. Sign-in is in the menu again (it was inside the hidden Live card), for
the coming tournaments and profiles; with Live off it opens no match connection.

The battle plays out on a canvas (17 Dec rework after the UI review): the shop slides
off as the lines walk in, each side on its own highlighter wash (green yours, red
theirs) with a torn seam and a scribbled VS between, "you" and the opponent at the outer
ends. Slots are sized by the longest line in that battle, so small lines get big
emotes; every emote has an ink outline so pale and dark ones show on either paper.
A banner names the round and each turn. An ability puts a word or two on a sticker over
whoever did it ("Throws 4", "+1 health") and the full sentence in the log line in the
bottom bar, which stays until the next thing happens; both lines' class bonuses show in
one beat. Fronts wind up, lunge and clash: a 70 ms hit-stop, squash, impact lines, the
loser knocked back, damage on a torn red starburst, hits tinted red. Shots are paper
balls or ink blots (Klappa still throws the mascot). The knocked-out are thrown off the
page edge and leave a red X. The blow that settles it plays slower with the camera
leaning in; a win hops and throws ink stars, a loss sways. Frames take 450 ms for an
ability and 600 ms for a clash at 1×, the tail 900 ms. Speed is three buttons (1×, 2×,
4×, remembered in `aoe.vod-speed`) with pause beside them; tapping the field pauses
too. Skip sits on the left, away from End turn, and ignores presses for 600 ms. Under
reduced motion there is no shake or zoom. The result is a banner across the top (a life
crossed out, or a tally stroke added) with Replay and Continue in the bar where End
turn was, and Feedback at its left. During the fight the top bar drops gold and "?".
The opponent's card sits in the corner like a destiny.gg
profile (tier, team, member since, bio, signature) during the walk-in, then folds to a
name tag; a CPU opponent gets a short last word on it. CPU opponents have made-up profiles
with names that can't be destiny.gg names and no link; a real player's card links to
their destiny.gg page in a new tab. `server/dgg-profile.ts`
reads those pages the way dgg-awards does, and passes on no photo or other markup.
Your own card sits across from it, top left. **Your card** on the menu
(`src/client/card.ts`, `src/sim/card.ts`) picks its picture, any emote or item in the
game, and a background from a fixed list; there are no uploads. Signed in, it's your
destiny.gg profile with those picks, saved on the server and shown to whoever meets your
line; signed out it stays in the browser.

Every card piece is **earned, never sold** (`src/sim/cosmetics.ts`), with a rarity (common,
rare, epic, legendary). Two backgrounds are yours from the start; the rest come from goals
(5 battles, a run with 5 wins, a won run, a finished daily...), from a drop (a chance after
a run with 3+ wins, rarer pieces less often), or only from placing first (the Gold leaf
background: first on a finished day's daily board). A picture unlocks once that emote or
item has won a battle in your line. Signed in, `server/unlocks.ts` works the goals out from
the runs and battles each time and keeps drops and placings in `user_unlocks`; the card
editor shows the locked pieces and how to get them, and a battle's result says what it
just earned. Signed out the browser keeps its own tally (`aoe.progress`) for the card only
you see. To spot one person with many accounts, `server/ips.ts` notes a keyed hash of each
signed-in account's address (Cloudflare's CF-Connecting-IP) for 30 days; the admin page
lists addresses shared by more than one account.

Beyond the card there are **battle and desk pieces** (`ARENAS`, `ENTRANCES`, `KOS`, `INKS`,
`WINS`, `TAUNTS`, `TOYS`, `TAPES` in `src/sim/card.ts`), earned the same way and picked in
the card editor's Battle and Desk tabs. Each side of a battle shows its own player's picks
(`src/client/looks.ts`): the half of the page it stands on (graph paper, a napkin, a
receipt, a whiteboard, a wooden desk, a chat window, gold leaf), how its emotes arrive
(dropped, stamped, drawn in, printed, sent in chat), how they leave when knocked out
(crumpled, crossed out, rubbed out, `<message deleted>`, BANNED), the ink of its hits, and
the mark its win leaves over the line (a star sticker, an A+, an APPROVED stamp,
hole-punch confetti). A taunt emote pops up in a speech bubble on the card in the lineup.
The shop page shows your desk toy (die, rubber duck, coffee mug, stapler) and your tape on
your line's cards. CPU opponents dress up too, from everything but the first-place pieces.

Each run has a **team name** of two words from
the lists in `src/sim/run-names.ts`, picked like in Super Auto Pets: the first End turn of a
run offers three words for each half (the seed's pick among them, no reroll), and the name stays for the run (the
`name` action, sent with the turn like any other move).

Before the first blow the lines stop for the **lineup**: both cards in full with the team
names large while the announcer calls them ("Cozy Frogs! Versus! Feral Yees!", one clip per
name in `public/audio/voice/team/`, see `content/voice-lines.md`); a tap starts the fight.
In battle a name tag opens to the whole card on a tap. **Share** on the result copies a
link to the battle (`src/client/replay.ts`): an online battle gets a token from the server
(`POST /api/vod/battles/:id/share`, read back with `GET /api/vod/replays/:token`), an
offline one packs its line into the link after `#`. A battle replays from its two lines and
seed, so a link from before a balance patch says so instead of playing.

**History** (`src/client/history.ts`, `GET /api/vod/history`): signed in, the menu's History
window lists your last 50 online battles and the last 50 that other players fought against
your lines, outcomes from your side, hidden players as "A player". Watch loads the battle
from `GET /api/vod/battles/:id`, which only its player and the owner of the line it met can
read; battles from older rules can't be watched.

**Tournaments** (`src/sim/tournament.ts` for the numbers, `server/tournament.ts`,
`/api/vod/tournament`; the menu card in `src/client/tournament.ts`): one lobby at a time,
starting when 12 signed-in players are in it with the page open (no schedule; a place lapses
after 3 minutes without the page asking). Each round has a 75 s shop clock (105 s for the
first, which names the team; 30 s more to watch each battle). When everyone left has sent
their moves (`POST /tournament/turn`), or the clock runs out (the page sends them 3 s
before), the server plays the moves, pairs the players left at random (keeping last
round's pairs apart when it can; an odd one out meets the last line of whoever went out
most recently, or a CPU) and fights each pair once: one seed, the second player from the
other side (`runBattle(..., mirror)` turns the first-to-act lot over, which makes it the
same battle mirrored). A loss costs a life; out of lives is out, placed by wins; the last
one left wins, or after round 30 the most lives. First place earns the Trophy win mark and
the top three the Podium ribbon card background (`user_unlocks`, reason `tournament`). The
runs, lines and battles are ordinary `vod_` rows marked with the tournament, so history and
replays work, and they stay out of the online pool and the season board. Accounts from
one address aren't turned away; the admin page's Shared addresses lists tournaments where
two entrants were seen from one address, to act on (ban or suspend) only if it becomes a problem.
Locally, `AOE_TOURNAMENT_SIZE=2` with `DEV_LOGIN=1` makes a lobby of two to try it.
The lobby has its own page (`?tournament=1`, the link players share): seats for the
players, names and pictures shown only to players in the lobby, Join or Leave, the rules.
In the lobby the page sends back the `sig` of what it last saw (`GET /tournament?wait=`)
and the server holds the answer until something changes or 25 s pass, so a hidden tab
(whose timers Chrome slows to once a minute) still hears of the start within a second or
two. The start plays a sound, changes the tab's title until the tab is looked at, and
shows a browser notification if the player allowed it ("Notify me when it starts").
**Ready check:** when the lobby fills, everyone whose join (or last Ready) is over 2 minutes
old has 30 s to press Ready (`POST /tournament/ready`), with the same sound, title and
notification; whoever doesn't loses the seat, the others keep theirs, and it fills again.
Joining while the check is on is refused. **Players who leave:** during a tournament each
page's asking is noted (`seen_at`); a page quiet for 20 s isn't waited for (the round plays
once everyone else has sent), and 2 rounds in a row without moves is out, placed below
everyone else out that round, with no reward (standings show Away, then Left).

**Trying pieces on.** The card editor puts any piece on the preview when picked, earned or
not; only earned ones are saved ("Put back what you have" undoes the rest). The Desk tab
shows the toy and tape, and **Watch a test battle** (from the menu) plays a fixed short
battle (`src/sim/demo.ts`) with the tried-on picks on your side: entrance, a knockout and
the win mark all show. A note under it says that in the beta the pieces and how they're
earned may still change, including ones already earned.

Fullscreen on a phone, Android shows its bars for a few seconds on an edge swipe and
Chrome shrinks the page meanwhile; `src/client/viewport.ts` keeps the game at full size
so the bars cover an edge instead of the board reflowing.

**Versions and updates** (`src/client/update.ts`): the menu footer shows the site
build's version, 0.1.<Forgejo run number> (the commit on hover). The build writes
`version.json`; an open page checks it when it comes back on screen, when you go back to
the menu and every 10 minutes. Back on screen while on the menu it reloads at once;
otherwise the menu shows "A new version of the game is out" with Update now. A run is
never interrupted. The game server turns away online calls from a page on other rules
(`x-aoe-rules` header, 426) and that page reloads itself, keeping the turn's moves. The
service worker revalidates the page on every load, so a reload gets the new build.

The page is a PWA: `public/manifest.webmanifest` and `public/sw.js` make it installable
and let VOD start offline (the page from the network first, built files, emotes and icons
from the cache; sound isn't cached). The icon is GRUG for now.

## Sound

`src/client/audio.ts`. Nothing plays or loads before the first click or key press.

- Music: one Suno track per era plus a menu track in `public/audio/music/` (96 kbps
  MP3, about 1 MB each). A track is fetched when its era is half reached, and the
  music crossfades when your era changes.
- Effects (hits, throws, deaths, turrets, specials, fanfare, victory and defeat) are
  made in code with Web Audio, so there are no effect files to load. A hit is a click, a
  body that drops in pitch and a scuff of noise; heavy blows add a sub drop and grit; the
  shop has its own (paper slap, slide, shuffle, crumple, coin, merge pop, level-up, pen
  stroke). Effects send a little to a room echo that is also generated, not loaded.
  The game passes each effect how big the moment is (`audio.sfx(name, { power, step, age,
  pan })`): a hit's damage sets its depth, length, grit and echo; a knockout streak, the
  copies stacked, the level reached and the gold paid each step the pitch up; each era
  adds its own material to a hit (Ancient a wood and stone knock, Igor a metal clank,
  cyver a crushed digital blip, PRSEK an electric zap); hits and knockouts are panned to where they happen.
  `/sfx.html` (dev server only, `npm run dev`) plays every effect next to its recipe
  from before the 17 Dec sound pass.
- Voice lines: `audio/voice/<id>.mp3` plays when the file exists and is skipped
  when it doesn't. Ids and lines are in `content/voice-lines.md`; `src/client/cues.ts`
  says when each one plays.
- Mute (M) and the music, effects and voice volumes are kept in localStorage. The shop and the battle have a Sound button for them.

## How it's built

TypeScript throughout, zod at every boundary.

- `src/sim/` is the whole game as a pure, deterministic step function over plain JSON
  state (`sim.ts`), the content (`roster.ts`), the wire and command schemas
  (`schema.ts`) and the CPU (`ai.ts`). The browser, the server and the balance script
  all run this same code. Combat is simultaneous within a tick, so neither side has
  an edge (a test checks a mirror match stays a mirror image).
- `src/client/` is the page: canvas renderer, DOM HUD, the CPU game loop and the
  online client. Vite, no framework.
- `server/` is Hono on Node with `ws`: destiny.gg OAuth (the same flow as DGG Radio),
  sessions and match results in SQLite (`node:sqlite`), matchmaking, private rooms
  by code, and a server-authoritative game per room at 30 ticks a second, sending
  snapshots 15 times a second. Commands are zod-parsed and rate limited; a dropped
  player has 20 seconds to come back.

## Running it

```sh
git submodule update --init         # dev/dgg-oauth, the shared destiny.gg stand-in
npm install
cp .env.example .env
npm run dev                         # the page, http://localhost:5180 (CPU games work alone)
npm run dev:auth                    # the destiny.gg stand-in on :8789
npm run dev:server                  # the game server on :8787, signs in through the stand-in
npm test                            # sim tests
npm run balance -- 40 normal hard   # CPU vs CPU over 40 seeds
```

Testing links: `/?cpu=normal` starts a CPU game, `&auto=1` lets a CPU play your
side, `&ff=600` skips ten minutes ahead. `scripts/smoke-online.ts` plays a short
online match between two dev accounts.

Server settings (`server/env.ts`): `DGG_CLIENT_ID`, `DGG_CLIENT_SECRET`,
`DGG_REDIRECT_URI` (its own destiny.gg app), `SITE_ORIGIN`, `DATA_DIR`, `PORT`.
`DGG_ORIGIN` points at the stand-in locally ([dgg-oauth-standin](https://github.com/StrawWaffle/dgg-oauth-standin), a submodule at `dev/dgg-oauth`); `DEV_LOGIN=1` skips sign-in altogether. The page reads
`VITE_API_URL` for the server's address and `BASE_PATH` for where it's served.

## Deploying

- **The page**: `.forgejo/workflows/site.yml` runs on every push to main. It tests, builds with
  `BASE_PATH=/age-of-emotes/` and `VITE_API_URL=https://age-of-emotes-api.strawwaffle.dev`, and
  uploads to strawwaffle.dev/age-of-emotes/ like the other StrawWaffle sites.
- **The game server**: `Dockerfile` and `compose.yaml`, run on the home server as a Komodo stack
  that rebuilds when main moves. The server is bundled with esbuild (`npm run build:server`).
  A Cloudflare tunnel in the same stack publishes it at age-of-emotes-api.strawwaffle.dev, and
  it signs in with its own destiny.gg app. Its settings are in the stack's environment, never
  in the repo.

## Content

`npm run content` rebuilds `public/emotes/` and `src/client/sprites.generated.json`
from DGG DVR's emote history (`EMOTE_HISTORY`, default
`../dgg-dvr/site/data/emote-history`), taking the newest picture of each roster
emote in each theme. Where destiny.gg's CSS shows only part of a picture, the build
cuts that part out (`windowOf`, `scripts/cut_strip.py`): Christmas PARDNER and YEEHAW
share a 100 px snowball-fight scene a frame and each shows its own half; glorp's and
Cabge's pictures are sheets of looks with one shown. `BY_HAND` covers one-off
transformations: Halloween GIGACHAD morphs into a masked hero, so only the masked part
loops. A cut picture is saved under its own name (`<file>-<x>-<w>x<frames>.png`). Usage numbers come from `scripts/emote_usage.py`, run on the
home server against dgg-archive:

```sh
ssh homeserver '~/scratch-duck/bin/python -' < scripts/emote_usage.py > content/emote-usage.json
npm run content
```
