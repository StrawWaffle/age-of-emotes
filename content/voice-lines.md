# Voice lines

**All 35 lines are rendered (17 Dec 2026)**: one MP3 each in `public/audio/voice/<id>.mp3`
(mono, 64 kbps, silence trimmed, about -16 LUFS; 0.6 MB in all), made with
`node scripts/render-voice.mjs`. The script reads the tables below and renders only ids
that have no MP3 yet, so a new row just needs a rerun; `<id> --force --seed <n>` redraws one
line. Seed 5, except `crumble`, `era-igor` and `lose-2` (seed 7; the seed 5 takes slurred).
`aiden` is VoiceWorkshop's built-in Aiden voice, as in Emotegate.

For VoiceWorkshop. Voices are aliases from the `dgg` roster (see emotegate/tts/voices.json):
`destiny`, `prsek`, `aiden` (cyver), `bing`, `jaydr`, `mouton`, `darius`, `pooh` (RiN_LuX),
`trump` (the donation TTS voice), and Emotegate's designed `eg-jarvis`. Lines stay light:
game callouts in each person's manner, nothing that puts a real opinion or claim in
someone's mouth.

Team names (`src/sim/run-names.ts`, 900 pairs) are called in the announcer's voice before
each VOD battle, one MP3 per pair in `public/audio/voice/team/<a>-<b>.mp3`, with `vs` between
them: `node scripts/render-voice.mjs --teams` renders the missing ones.

VOD uses a few of them after a battle (`src/client/vod.ts`, endBattle): the era line when
a new era opens in the shop, a win or lose line at the end of a run and sometimes after a
round. The rest are for Live.

Each line gets an id; the game plays `audio/voice/<id>.mp3` when it exists and stays silent
when it doesn't, so lines can be rendered in any order.

## Announcer (Destiny)

| id | when | line |
|---|---|---|
| start-1 | game start | Alright chat, let's go. Hold the lane. |
| start-2 | game start | Okay, emotes out, let's see who actually knows how to play this. |
| ageup-you-1 | you reach a new era | We just evolved. Their emotes are cooked. |
| ageup-you-2 | you reach a new era | New era. Everything we have now is strictly better. |
| ageup-them-1 | they reach a new era first | They aged up before us. This is bad, this is really bad. |
| ageup-them-2 | they reach a new era first | Wait, how do they already have that? |
| base-low | your base under 25% | The base is getting rocked. Spend everything. |
| special-you | you fire the special | Clear the lane. |
| overtime | overtime starts (12 min) | Overtime. Everything hits harder now, stop playing scared. |
| crumble | the bases start crumbling (18 min) | The stream is ending. Somebody finish this. |
| win-1 | you win | And that's the game. Easy. |
| win-2 | you win | GG. Never in doubt. |
| lose-1 | you lose | Okay, that one's on the units, not on me. |
| lose-2 | you lose | I'd like to see the replay before anyone says anything. |
| vs | VOD battle intro, between the two team names | Versus! |

## Era announcements (the era's own emote master)

| id | when | voice | line |
|---|---|---|---|
| era-ancient | game start, first era | destiny | The Ancient era. Before the history files. GRUG remembers. |
| era-igor | reaching the Igor era | destiny | The Igor era. The emotes from back when it was simple. |
| era-cyver | reaching the cyver era | aiden | Welcome to my era. Please do not ask about the removals. |
| era-prsek | reaching the PRSEK era | prsek | This is my era now. Every emote here is on purpose. |

## Units

| id | when | voice | line |
|---|---|---|---|
| jarvis-spawn-1 | JARVIS trained | eg-jarvis | Online and at your service, sir. |
| jarvis-spawn-2 | JARVIS trained | eg-jarvis | Deploying. I have already calculated the outcome. |
| gigachad-spawn | GIGACHAD trained | jaydr | Yeah. He's here. |
| boomer-spawn | BOOMER trained | mouton | Back in my day we walked to the lane. |
| schizo-spawn | SCHIZO trained | pooh | They're in the walls. I'm going in. |

## Specials

| id | when | voice | line |
|---|---|---|---|
| sp-angelthump | AngelThump special | bing | Heaven is calling, and it's calling for them. |
| sp-malarkey | MALARKEY special | trump | Malarkey! Total malarkey, believe me. |
| sp-ripbozo | RIPBOZO special | darius | Rest in peace, bozo. |
| sp-alarma | ALARMA special | prsek | Alarma! Alarma! |

## Taunts (keys T then 1–8, like Age of Empires' numbered taunts)

Shown to both players as a speech bubble over your base with the emote, and spoken.

| id | voice | line | bubble emote |
|---|---|---|---|
| taunt-1 | destiny | Yeah? | Klappa |
| taunt-2 | destiny | You could've played that better. | PepeLaugh |
| taunt-3 | destiny | Cringe. | DuckerZ |
| taunt-4 | jaydr | GG go next. | GIGACHAD |
| taunt-5 | bing | Wow. Wow. Okay. | NOTMYTEMPO |
| taunt-6 | mouton | That was a bold strategy. | Hmm |
| taunt-7 | pooh | Copium levels critical. | COPIUM |
| taunt-8 | eg-jarvis | Sir, I believe they are losing. | JARVIS |

## Owner's answers (16 Dec)

- Taunt 2 quoting the iceberg is fine.
- Only DGG voices. No Charlie Kelly: that voice belongs to Emotegate alone.
- No voice on this list is off limits.
- Owner OK'd rendering on 17 Dec; rendered the same day.
