import '@fontsource/share-tech-mono/400.css';
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-800.css';
import '@fontsource/patrick-hand/latin-400.css';
import './style.css';
import { createCpu, type Difficulty } from '../sim/ai';
import { AGES, SPECIALS, TICK_HZ, TURRETS, poolList } from '../sim/roster';
import type { Command, DggTeam, GameState, PlayerIndex } from '../sim/schema';
import { newGame, step } from '../sim/sim';
import { DraftPanel } from './draft';
import { Hud, emoteIcon } from './hud';
import { Online, fetchMe, fetchWar, loginUrl, logout } from './online';
import { Renderer } from './render';
import { preload } from './sprites';
import { Stream, type StreamEls } from './stream';
import { audio, audioControls } from './audio';
import { Cues } from './cues';
import { VodScreen, openSound, savedDaily, savedRun } from './vod';
import { clearReplayAddress, replayFromAddress } from './replay';
import { clearPending, currentOnlineRun, fetchReplay, dailyStatus, startDaily, startOnlineRun, VodApiError, type DailyStatus, type OnlineRun, type RetiredRun } from './vod-online';
import { dayLabel, openBoards, serverNow, syncClock, untilNextDaily } from './boards';
import { openCompendium } from './compendium';
import { openCredits } from './credits';
import { loadMyCard, openCardEditor, type EditorOpts } from './card';
import { DEMO_MINE, DEMO_ROUND, DEMO_SEED, DEMO_THEIRS } from '../sim/demo';
import { openHistory } from './history';
import { tournamentCard } from './tournament';
import type { TourMine } from './vod-online';
import { dailyDay } from '../sim/daily';
import { startErrorReports } from './errors';
import { applyTheme, themeButton } from './theme';
import { holdViewport } from './viewport';
import { checkForUpdate, COMMIT, update, updateForServer, VERSION, watchForUpdates } from './update';
import { el, openFeedback, openPatchNotes, paperDialog, patchNotesIfNew } from './dialogs';
import { cpuProfile, VOD_RULES } from '../sim/vod';
import { EXTRA_EMOTES, TAUNTS, type Team } from './visuals';

startErrorReports();
applyTheme();
holdViewport();

// Installable as an app, and VOD starts offline (public/sw.js). Not in dev, where it would cache Vite's files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}); }, { once: true });
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 1600);
}

/** A running game on screen, local or online. */
type Session = { stop(): void };
let session: Session | null = null;

let vod: VodScreen | null = null;
/** The tournament card (tournament.ts), and whether its game screen is up. */
let tour: { refresh: () => void; show: (lobby: boolean) => void; onPage: boolean } | null = null;
let inTournament = false;

function showMenu() {
  session?.stop();
  session = null;
  vod?.dispose();
  vod = null;
  inTournament = false;
  $('lobby').hidden = true;
  tour?.refresh();
  audio.music('menu');
  showSavedVod();
  showDaily();
  checkForUpdate();
  $('game').hidden = true;
  $('menu').hidden = false;
  $('result').hidden = true;
}

function showGame() {
  $('menu').hidden = true;
  $('game').hidden = false;
  $('result').hidden = true;
}

function clock(tick: number) {
  const s = Math.floor(tick / TICK_HZ);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 'yee' -> 'YEE': a chatter's team as the emote their side throws. */
function teamEmote(t: DggTeam): Team | null {
  return t === 'yee' ? 'YEE' : t === 'pepe' ? 'PEPE' : null;
}

/** The war meter on the menu: online wins by team. */
async function showWar() {
  const war = await fetchWar();
  const el = $('war');
  if (!war) { el.hidden = true; return; }
  const total = war.yee + war.pepe;
  const yeeShare = total ? war.yee / total : 0.5;
  el.querySelector<HTMLElement>('.war-yee')!.style.width = `${yeeShare * 100}%`;
  el.querySelector<HTMLElement>('.war-n-yee')!.textContent = war.yee.toLocaleString();
  el.querySelector<HTMLElement>('.war-n-pepe')!.textContent = war.pepe.toLocaleString();
  el.querySelector<HTMLElement>('.war-note')!.textContent = total
    ? `Online wins by team. ${war.yee === war.pepe ? 'Dead even.' : `${war.yee > war.pepe ? 'YEE' : 'PEPE'} leads.`}`
    : 'No online wins yet. Each online win counts for the winner\'s team.';
  el.querySelectorAll<HTMLElement>('[data-emote]').forEach((n) => n.replaceChildren(emoteIcon(n.dataset.emote!, null, 28)));
  el.hidden = false;
}

function streamEls(): StreamEls {
  return { chat: $('chat'), alert: $('alert'), cam: $('cam'), goal: $('goal'), viewers: $('viewers') };
}

/** Local taunts may go once every this many ms (the server holds online ones to the same). */
const TAUNT_GAP_MS = 2500;

/** Shows a numbered taunt on the field and in chat, and plays its voice line if rendered. */
/** The topbar's camera button: shows and toggles whether the view follows the action. */
function bindCamera(renderer: Renderer) {
  const btn = $<HTMLButtonElement>('camera');
  const show = (on: boolean) => {
    btn.textContent = on ? 'Follow cam' : 'Free cam';
    btn.setAttribute('aria-pressed', String(on));
  };
  renderer.onFollowChange = show;
  btn.onclick = () => renderer.setFollow(!renderer.follow);
  show(renderer.follow);
}

function showTaunt(renderer: Renderer, stream: Stream, who: PlayerIndex, n: number) {
  const t = TAUNTS[n - 1];
  if (!t) return;
  renderer.taunt(who, n);
  stream.taunt(who, t.emote, t.text);
  audio.voice(`taunt-${n}`, true);
}

/** How long the field runs in slow motion after an age-up (CPU games only), and how slow. */
const SLOWMO_MS = 1300;
const SLOWMO_RATE = 0.3;

function preloadAge(age: number) {
  const a = AGES[age];
  if (a) preload([...poolList(age).map((u) => u.emote), TURRETS[age]!.emote, SPECIALS[age]!.emote]);
}

/** Single player: you on the left, the CPU on the right, the sim running in the page. */
function playCpu(difficulty: Difficulty, opts: { auto?: boolean; pick?: boolean; skipSeconds?: number; team?: Team } = {}) {
  showGame();
  const me: PlayerIndex = 0;
  const state = newGame();
  const cpu = createCpu(1, difficulty, (Date.now() & 0xffff) + 1);
  // Testing: a CPU plays your side too, and/or the game skips ahead.
  const autopilot = opts.auto ? createCpu(0, difficulty, (Date.now() & 0xffff) + 2) : null;
  const pending: Command[] = [];
  const team: Team = opts.team ?? 'PEPE';
  const renderer = new Renderer($<HTMLCanvasElement>('field'), me, [team, team === 'PEPE' ? 'YEE' : 'PEPE']);
  bindCamera(renderer);
  const hud = new Hud($('hud'), me, (c) => pending.push(c), toast);
  const draft = new DraftPanel($('draft'), me, (c) => pending.push(c), ['you', 'CPU']);
  const other: Team = team === 'PEPE' ? 'YEE' : 'PEPE';
  $('names').textContent = `${team} vs ${other} · CPU (${difficulty})`;
  preload(EXTRA_EMOTES);
  preloadAge(0);
  preloadAge(1);
  // Skipping ahead counts game time, so pauses between eras are passed at once
  // (your side keeps its default emotes unless the autopilot plays it).
  for (let t = 0; t < (opts.skipSeconds ?? 0) * TICK_HZ && state.winner === null; state.draft ? 0 : t++) {
    step(state, [
      ...(autopilot ? autopilot(state).map((cmd) => ({ who: me, cmd })) : state.draft?.waiting.includes(me) ? [{ who: me, cmd: { t: 'ready' } as const }] : []),
      ...cpu(state).map((cmd) => ({ who: 1 as const, cmd })),
    ]);
  }
  for (let a = 0; a <= state.players[0].age + 1; a++) preloadAge(a);
  const stream = new Stream(streamEls(), me, [team, other], ['you', 'CPU']);
  const cues = new Cues(me);
  let lastTaunt = -1e9;
  hud.onTaunt = (n) => {
    const t = performance.now();
    if (t - lastTaunt < TAUNT_GAP_MS) return;
    lastTaunt = t;
    showTaunt(renderer, stream, me, n);
  };
  let slowUntil = 0;
  let paused = false;
  let speed = 1;
  let acc = 0;
  let last = performance.now();
  let raf = 0;
  let ended = false;

  const pauseBtn = $<HTMLButtonElement>('pause');
  const speedBtn = $<HTMLButtonElement>('speed');
  pauseBtn.hidden = false;
  speedBtn.hidden = false;
  const togglePause = () => { paused = !paused; pauseBtn.textContent = paused ? 'Resume' : 'Pause'; };
  const cycleSpeed = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; speedBtn.textContent = `${speed}×`; };
  pauseBtn.onclick = togglePause;
  speedBtn.onclick = cycleSpeed;
  speedBtn.textContent = '1×';
  pauseBtn.textContent = 'Pause';
  const onKey = (e: KeyboardEvent) => { if (e.key === ' ' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); togglePause(); } };
  window.addEventListener('keydown', onKey);

  const frame = (now: number) => {
    const dt = Math.min(250, now - last);
    last = now;
    if (!paused && !ended) {
      acc += dt * speed * (now < slowUntil ? SLOWMO_RATE : 1);
      const tickMs = 1000 / TICK_HZ;
      while (acc >= tickMs) {
        acc -= tickMs;
        const inputs = [
          ...pending.splice(0).map((cmd) => ({ who: me, cmd })),
          // With pick, the autopilot leaves the pauses between eras to you.
          ...(autopilot && !(opts.pick && state.draft) ? autopilot(state).map((cmd) => ({ who: me, cmd })) : []),
          ...cpu(state).map((cmd) => ({ who: 1 as const, cmd })),
        ];
        const wasPaused = state.draft !== null;
        step(state, inputs);
        // Coming out of the pause between eras, the field picks up in slow motion.
        if (wasPaused && !state.draft && state.tick > 0) { slowUntil = now + SLOWMO_MS; acc = 0; }
        renderer.ingest(state.fx, state);
        stream.ingest(state.fx, state);
        cues.ingest(state.fx, state);
        for (const f of state.fx) {
          if (f.k !== 'ageUp') continue;
          preloadAge(f.age + 1);
          // The big moment: the field slows down for a beat while the fanfare plays.
          slowUntil = now + SLOWMO_MS;
          acc = 0;
          // The CPU sometimes taunts when it reaches a new era.
          if (f.owner === 1 && Math.random() < 0.5) window.setTimeout(() => { if (!ended) showTaunt(renderer, stream, 1, 1 + Math.floor(Math.random() * TAUNTS.length)); }, 1800);
        }
        if (state.winner !== null) { ended = true; stream.end(state.winner); cues.end(state.winner === me); finish(state.winner === me ? 'You win.' : 'The CPU wins.', () => playCpu(difficulty, { auto: opts.auto, team })); break; }
      }
    }
    renderer.draw(state, now, dt);
    hud.update(state);
    draft.update(state);
    stream.update(state, now);
    if (!ended) cues.update(state);
    $('clock').textContent = clock(state.tick);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  session = {
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      stream.dispose();
      renderer.dispose();
      hud.dispose();
      draft.dispose();
    },
  };
}

function finish(text: string, again: (() => void) | null) {
  $('result-text').textContent = text;
  $('result').hidden = false;
  const againBtn = $<HTMLButtonElement>('result-again');
  againBtn.hidden = !again;
  againBtn.onclick = () => { session?.stop(); session = null; again?.(); };
}

/** Online: the server runs the sim; this page shows its snapshots and sends commands. */
function playOnline(online: Online, you: PlayerIndex, names: [string, string], dggTeams: [DggTeam, DggTeam]) {
  showGame();
  // Each side throws its player's team emote. Without a team, the first seat throws
  // PEPE and the second YEE (seats are a coin flip).
  const sides: [Team, Team] = [teamEmote(dggTeams[0]) ?? 'PEPE', teamEmote(dggTeams[1]) ?? 'YEE'];
  const renderer = new Renderer($<HTMLCanvasElement>('field'), you, sides);
  bindCamera(renderer);
  preload(EXTRA_EMOTES);
  const hud = new Hud($('hud'), you, (cmd) => online.send({ t: 'cmd', cmd }), toast);
  const draft = new DraftPanel($('draft'), you, (cmd) => online.send({ t: 'cmd', cmd }), names);
  $('names').textContent = `${names[you]} vs ${names[you === 0 ? 1 : 0]}`;
  const stream = new Stream(streamEls(), you, sides, names);
  const cues = new Cues(you);
  let ended = false;
  hud.onTaunt = (n) => online.send({ t: 'taunt', n });
  online.onTaunt = (who, n) => showTaunt(renderer, stream, who, n);
  $('pause').hidden = true;
  $('speed').hidden = true;
  preloadAge(0);
  preloadAge(1);
  let state: GameState | null = null;
  let last = performance.now();
  let raf = 0;
  online.onState = (s) => {
    state = s;
    renderer.ingest(s.fx, s);
    stream.ingest(s.fx, s);
    cues.ingest(s.fx, s);
    for (const f of s.fx) if (f.k === 'ageUp') preloadAge(f.age + 1);
  };
  online.onEnd = (winner, reason) => {
    ended = true;
    stream.end(winner);
    cues.end(winner === you);
    const why = reason === 'surrender' ? ' (surrender)' : reason === 'disconnect' ? ' (disconnected)' : '';
    finish((winner === you ? 'You win.' : `${names[winner]} wins.`) + why, null);
  };
  const frame = (now: number) => {
    const dt = Math.min(250, now - last);
    last = now;
    if (state) {
      renderer.draw(state, now, dt);
      hud.update(state);
      draft.update(state);
      stream.update(state, now);
      if (!ended) cues.update(state);
      $('clock').textContent = clock(state.tick);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  session = {
    stop() {
      cancelAnimationFrame(raf);
      renderer.dispose();
      hud.dispose();
      draft.dispose();
      stream.dispose();
      online.send({ t: 'surrender' });
      online.onState = null;
      online.onEnd = null;
      online.onTaunt = null;
    },
  };
}

/** Live mode (the real-time lane game) is hidden from the menu for now (owner, 17 Dec). */
const LIVE_ON = false;

async function setupOnline() {
  const status = $('online-status');
  $<HTMLAnchorElement>('login-link').href = loginUrl();
  const me = await fetchMe();
  if (me === 'offline') {
    status.textContent = "Can't reach the server to sign in. Practice runs still work.";
    $('login-link').hidden = true;
    return;
  }
  if (!me) return; // the page starts signed out
  $('login-link').hidden = true;
  signedIn = true;
  $('history').hidden = false;
  tour?.refresh();
  void loadMyCard();
  void refreshOnlineRun();
  void refreshDaily();
  const mine = teamEmote(me.team);
  status.replaceChildren(`Signed in as ${me.name}. `, ...(mine
    ? ['Team ', emoteIcon(mine, null, 22), ` ${mine}, going by your chat.`]
    : ['No team. Your chat doesn\u2019t lean yee or pepe.']));
  status.title = 'Counted from your yee and pepe messages in Destiny chat over the last 12 months. If 3 in 4 are for one side, you\u2019re on that team.';
  $('sign-out').onclick = async () => {
    // The online turn's moves stay on the server's side of things, not on a shared phone.
    try { await logout(); clearPending(); location.reload(); } catch { toast('Could not sign out. Try again.'); }
  };
  $('sign-out').hidden = false;
  // Live is on ice: signing in is kept for VOD's tournaments and profiles, but no match connection opens.
  if (!LIVE_ON) return;
  if (mine) $<HTMLSelectElement>('team').value = mine;
  $('online-actions').hidden = false;
  const online = new Online();
  online.onStart = (you, names, teams) => playOnline(online, you, names, teams);
  online.onStatus = (msg) => { status.textContent = msg; };
  online.onError = (msg) => toast(msg);
  $('find-match').onclick = () => online.send({ t: 'queue' });
  $('host-match').onclick = () => online.send({ t: 'host' });
  $('join-match').onclick = () => {
    const code = $<HTMLInputElement>('join-code').value.trim().toUpperCase();
    if (/^[A-Z0-9]{5}$/.test(code)) online.send({ t: 'join', code });
    else toast('A room code is 5 letters or digits.');
  };
  const fromLink = new URLSearchParams(location.search).get('room');
  if (fromLink) $<HTMLInputElement>('join-code').value = fromLink.toUpperCase();
}

$('audio-controls').replaceWith(Object.assign(audioControls(), { id: 'audio-controls' }));
// On the menu just the mute button and a Volumes button; the sliders open in a dialog.
{
  const ac = audioControls();
  const vols = document.createElement('button');
  vols.type = 'button';
  vols.textContent = 'Volumes';
  vols.onclick = () => openSound();
  ac.append(vols);
  $('menu-audio')?.append(ac);
}
$('theme-slot')?.replaceWith(themeButton());
audio.music('menu');

/** Signed in, runs are played on the server against other players' lines; signed out, against CPU lines here. */
let signedIn = false;
let onlineRun: OnlineRun | null = null;
let retired: RetiredRun | null = null;

async function refreshOnlineRun() {
  let got: Awaited<ReturnType<typeof currentOnlineRun>> = null;
  try { got = await currentOnlineRun(); } catch { /* offline: nothing to continue */ }
  onlineRun = got && 'id' in got ? got : null;
  retired = got && 'retired' in got ? got.retired : null;
  showSavedVod();
}

/** The VOD card: continue a saved run, or start one. */
function showSavedVod() {
  const r = signedIn ? onlineRun?.run ?? null : savedRun();
  const where = signedIn ? 'Online run' : 'Offline run in this browser';
  $('vod-saved').hidden = !r && !signedIn;
  $('vod-saved').textContent = r
    ? `${where}: round ${r.round}, ${r.wins} ${r.wins === 1 ? 'win' : 'wins'}, ${r.lives} ${r.lives === 1 ? 'life' : 'lives'} left.`
    : retired ? `A balance patch ended your run at round ${retired.round} with ${retired.wins} wins. Start a new one on the new rules.`
    : signedIn ? "Your squad fights other players' squads, and theirs fight yours." : '';
  $('play-vod').textContent = r ? 'Continue run' : 'Start a run';
  $('new-vod').hidden = !r;
  $('offline-vod').hidden = !signedIn;
}

/** On a phone, go fullscreen and hold landscape where the browser allows it (not iOS). */
function landscape() {
  if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => { /* not allowed here: the turn-sideways notice covers it */ });
}

function playVod(fresh: boolean, offline = false, round?: number) {
  if (signedIn && !offline) { void playOnlineVod(fresh); return; }
  landscape();
  $('menu').hidden = true;
  $('game').hidden = true;
  vod = new VodScreen($('vod'), () => { showMenu(); if (signedIn) void refreshOnlineRun(); }, { fresh, round });
}

let starting = false;
async function playOnlineVod(fresh: boolean) {
  if (starting) return;
  starting = true;
  landscape();
  try {
    const now = fresh ? null : await currentOnlineRun();
    const run = now && 'id' in now ? now : await startOnlineRun();
    $('menu').hidden = true;
    $('game').hidden = true;
    vod = new VodScreen($('vod'), () => { showMenu(); void refreshOnlineRun(); }, { online: run });
  } catch (e) {
    if (e instanceof VodApiError && e.update) { void updateForServer(toast); return; }
    toast(e instanceof Error ? e.message : 'Could not start a run.');
  } finally {
    starting = false;
  }
}

/* ---------------------------------------------------------------- daily challenge */

/** Signed in: today's daily from the server (null until it answers, or when it can't). */
let daily: DailyStatus | null = null;
let dailyFailed = false;

/**
 * Asks the server for today's daily, signed in or not: the day and the server's clock come
 * with it, so the day and the countdown don't depend on this device's clock. Signed out,
 * only the day and clock are used.
 */
async function refreshDaily() {
  try {
    const got = await dailyStatus();
    if (got.now) syncClock(got.now);
    daily = signedIn ? got : { ...got, mine: null, carry: null };
    dailyFailed = false;
  } catch {
    dailyFailed = true;
  }
  showDaily();
}

/** The countdown on the Daily card, kept up to date; past midnight it asks for the new day. */
function tickDaily() {
  $('daily-next').textContent = `Next daily in ${untilNextDaily()}`;
  if (daily?.next && serverNow() >= daily.next) {
    daily = { ...daily, next: undefined };
    void refreshDaily();
  }
}
window.setInterval(tickDaily, 20_000);

const record = (r: { wins: number; lives: number }) => `${r.wins} ${r.wins === 1 ? 'win' : 'wins'}, ${r.lives} ${r.lives === 1 ? 'life' : 'lives'} left`;

/** The Daily challenge card: today's date, and whether you've played it. */
function showDaily() {
  const day = daily?.day ?? dailyDay(serverNow());
  tickDaily();
  $('daily-date').textContent = dayLabel(day);
  const status = $('daily-status');
  const play = $<HTMLButtonElement>('play-daily');
  // Once played, the main button opens the board, so the second one would say the same.
  const set = (text: string, button: string) => { status.textContent = text; play.textContent = button; };
  if (!signedIn) {
    const s = savedDaily(day);
    if (s?.over) set(`Played signed out: ${record(s)}. Sign in to get on the board.`, 'See the board');
    else if (s) set(`Round ${s.round}, ${record(s)}. You're signed out, so it won't go on the board.`, 'Continue daily');
    else set("Everyone gets the same shop and fights the same CPU squads. Signed out, you play a practice daily with different shops. Sign in to play the ranked one.", "Play today's daily");
    return;
  }
  const mine = daily?.mine;
  if (dailyFailed && !daily) set("Couldn't reach the server for today's daily.", "Play today's daily");
  else if (mine?.finished) set(`Played: ${record(mine.run)}${mine.place ? `, #${mine.place.rank} of ${mine.place.of}` : ''}.`, 'See the board');
  else if (mine) set(`Round ${mine.run.round}, ${record(mine.run)}.`, 'Continue daily');
  else if (daily?.carry) set(`Yesterday's daily isn't finished. Round ${daily.carry.run.round}, ${record(daily.carry.run)}. Finish it, then play today's.`, "Finish yesterday's");
  else set('Everyone gets the same shop and fights the same CPU squads. One go a day, ranked on the daily board.', "Play today's daily");
}

async function playDaily() {
  if (starting) return;
  const day = daily?.day ?? dailyDay(serverNow());
  const exit = () => { showMenu(); void refreshDaily(); if (signedIn) void refreshOnlineRun(); };
  if (!signedIn) {
    const offline = () => savedDaily(day);
    const onBoards = () => openBoards({ tab: 'daily', signedIn, offline: offline() });
    if (offline()?.over) { onBoards(); return; }
    landscape();
    $('menu').hidden = true;
    $('game').hidden = true;
    vod = new VodScreen($('vod'), exit, { daily: { day, onBoards } });
    return;
  }
  if (daily?.mine?.finished) { openBoards({ tab: 'daily', signedIn }); return; }
  starting = true;
  landscape();
  try {
    const d = daily?.carry && !daily.mine ? daily.carry : await startDaily();
    $('menu').hidden = true;
    $('game').hidden = true;
    vod = new VodScreen($('vod'), exit, { online: { id: d.id, run: d.run }, daily: { day: d.day, onBoards: () => openBoards({ tab: 'daily', signedIn, day: d.day }) } });
  } catch (e) {
    if (e instanceof VodApiError && e.update) { void updateForServer(toast); return; }
    toast(e instanceof Error ? e.message : "Could not start the daily.");
    void refreshDaily();
  } finally {
    starting = false;
  }
}

$('play-daily').onclick = () => void playDaily();
$('boards').onclick = () => openBoards({ signedIn, offline: signedIn ? null : savedDaily(daily?.day ?? dailyDay(serverNow())) });
showDaily();
void refreshDaily();

$('feedback').onclick = () => openFeedback({ screen: 'menu', round: null, online: signedIn });
$('patch-notes').textContent = `Patch notes (rules ${VOD_RULES})`;
$('patch-notes').onclick = openPatchNotes;
$('compendium').onclick = () => openCompendium();
$('credits').onclick = () => openCredits();
// The card editor's test battle plays on the battle screen, then the editor opens again as it was.
const editorOpts: EditorOpts = {
  tryBattle: (left) => {
    $('menu').hidden = true;
    $('game').hidden = true;
    const right = { ...cpuProfile(7), looks: undefined, bg: undefined };
    vod = new VodScreen($('vod'), () => { showMenu(); openCardEditor({ ...editorOpts, keep: true }); }, {
      replay: { rules: VOD_RULES, round: DEMO_ROUND, seed: DEMO_SEED, a: DEMO_MINE, b: DEMO_THEIRS, left, right, label: 'Test battle' },
    });
  },
};
$('my-card').onclick = () => openCardEditor(editorOpts);
// Tournaments (tournament.ts): the menu card asks the server, and opens the game screen when one starts.
function openTournament(mine: TourMine, now: number) {
  vod?.dispose();
  session?.stop();
  session = null;
  $('menu').hidden = true;
  $('lobby').hidden = true;
  $('game').hidden = true;
  $('tour-banner').hidden = true;
  inTournament = true;
  vod = new VodScreen($('vod'), () => showMenu(), { tournament: { mine, now } });
}
tour = tournamentCard({
  signedIn: () => signedIn, onMenu: () => !$('menu').hidden || !$('lobby').hidden, playing: () => inTournament, open: openTournament,
  page: (lobby) => { $('lobby').hidden = !lobby; $('menu').hidden = lobby; window.scrollTo(0, 0); },
  login: () => loginUrl(),
});
tour.refresh();
$('history').onclick = () => openHistory((rep) => {
  $('menu').hidden = true;
  $('game').hidden = true;
  vod = new VodScreen($('vod'), () => showMenu(), { replay: rep });
});
patchNotesIfNew();
$('version').textContent = VERSION === 'dev' ? 'Local build' : `Version ${VERSION}`;
if (COMMIT) $('version').title = `Commit ${COMMIT}`;
$('update-now').onclick = update;
watchForUpdates({
  inMenu: () => !$('menu').hidden,
  onNewer: (v) => { $('update-note').hidden = false; $('update-now').title = `Version ${v}`; },
});
$('play-vod').onclick = () => playVod(false);
// A new run ends the one in progress: ask first (it sits next to Continue run).
$('new-vod').onclick = () => {
  const r = signedIn ? onlineRun?.run ?? null : savedRun();
  if (!r || (r.round <= 1 && r.wins === 0)) { playVod(true); return; }
  const give = el('button', { type: 'button', className: 'primary', textContent: 'Give it up and start over' });
  const keep = el('button', { type: 'button', textContent: 'Keep playing it' });
  const d = paperDialog('Start a new run?',
    el('p', { textContent: `This ends your ${signedIn ? 'online' : 'offline'} run at round ${r.round}, with ${r.wins} ${r.wins === 1 ? 'win' : 'wins'} and ${r.lives} ${r.lives === 1 ? 'life' : 'lives'} left. You can't go back to it.` }),
    el('div', { className: 'row' }, keep, give));
  d.classList.add('confirm');
  keep.onclick = () => d.close();
  give.onclick = () => { d.close(); playVod(true); };
  keep.focus();
};
$('offline-vod').onclick = () => playVod(false, true);
showSavedVod();

$('play-cpu').onclick = () => playCpu($<HTMLSelectElement>('difficulty').value as Difficulty, { team: $<HTMLSelectElement>('team').value as Team });
$('leave').onclick = showMenu;
$('result-menu').onclick = showMenu;
const signInKnown = setupOnline();
// The war meter counts Live wins; hidden while Live is on ice.
void showWar;

// ?cpu=easy|normal|hard starts a CPU game straight away (handy for testing).
// &auto=1 lets a CPU play your side (&pick=1: but not the pauses between eras), &ff=<seconds> skips ahead.
const params = new URLSearchParams(location.search);
if (params.get('vod')) {
  // `?vod=N&fresh=1` with N above 1 starts an offline test run at round N.
  const round = Math.min(20, Math.floor(Number(params.get('vod')) || 1));
  playVod(params.get('fresh') === '1', round > 1, round > 1 ? round : undefined);
}
// A shared battle (?replay=<token>, or #replay=<data> for an offline one) plays straight away.
void replayFromAddress(fetchReplay).then((rep) => {
  if (!rep) return;
  if (rep.rules !== VOD_RULES) {
    clearReplayAddress();
    toast('That battle is from before a balance patch, so it wouldn\u2019t play out the same now.');
    return;
  }
  $('menu').hidden = true;
  $('game').hidden = true;
  vod = new VodScreen($('vod'), () => { clearReplayAddress(); showMenu(); }, { replay: rep });
}, (e: unknown) => {
  clearReplayAddress();
  if (e instanceof VodApiError && e.update) { void updateForServer(toast); return; }
  toast(e instanceof Error ? e.message : 'Could not open that battle.');
});
// `?daily=1` opens today's daily (signed out: the offline one) once sign-in is known.
if (params.get('daily')) void signInKnown.then(playDaily);
// The shared link (?tournament=1) opens the lobby page once sign-in is known.
if (params.get('tournament')) void signInKnown.then(() => tour?.show(true));
const quick = params.get('cpu');
if (quick === 'easy' || quick === 'normal' || quick === 'hard') {
  playCpu(quick, { auto: params.get('auto') === '1', pick: params.get('pick') === '1', skipSeconds: Math.min(3600, Number(params.get('ff')) || 0) });
}
