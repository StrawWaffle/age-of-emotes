/**
 * VOD mode, the async one, turn-based: shop between rounds, then watch your line fight
 * a line from someone else's run at the same round. For now the other side is always
 * a CPU line; saved lines from other players come with the server part.
 *
 * One board, in the manner of Super Auto Pets and Hearthstone: your line on top (front
 * on the right, toward the enemy), the shop under it, actions along the bottom. The
 * battle plays on the same board.
 *
 * Everything works by dragging (mouse or touch: pointer events) or by tapping one thing
 * and then where it goes. Hover, or a long press on touch, shows a card with what an
 * emote does.
 */
import { AGES, lookDef } from '../sim/roster';
import {
  battleSeed, BUY_COST, cpuShop, cpuTeam, runBattle, duoName, duosOf, ERA_ROUND, VOD_GOLD, opponentSeed, finishRound, ITEM_COST, levelOf, MAX_COPIES, newRun, ROLL_COST, STATUS_TEXT, topEra, unitStats,
  runName, vodApply, vodRefusal, VodRunSchema, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type BattleResult, type FighterView, type Frame, type RoundResult, type Team, type VodAction, type VodProfile, type VodRun, type VodUnit,
} from '../sim/vod';
import { ITEMS, VOD_ROSTER, vodDef, type ItemId } from '../sim/vod-roster';
import type { Holiday } from '../sim/schema';
import { emoteIcon, playIcons } from './hud';
import { numbered } from './numbers';
import { cssMotion } from './emote-motion';
import { frameX, idleFrameX, preload, sprite, type Sprite } from './sprites';
import { mirrorFor } from './facing';
import { CSS_IDLE, WALK_FRAMES } from './visuals';
import { audio, audioControls, ERA_TRACKS } from './audio';
import { reportError } from './errors';
import { openFeedback, paperDialog } from './dialogs';
import { update } from './update';
import { pendingFor, playTurn, savePending, sendTournamentTurn, shareBattle, startOnlineRun, tournamentState, VodApiError, type DailyPlace, type OnlineRun, type TourMine, type TourStanding, type TourView, type TurnReply } from './vod-online';
import { openStandings, ordinal } from './tournament';
import { dailySeed } from '../sim/daily';
import { nameIndex, nameText, RUN_FIRST, RUN_SECOND, seedName } from '../sim/run-names';
import { crumpleBall, DEFAULT_LOOKS, drawArena, eraserCrumbs, inkColor, koLabel, winMark } from './looks';
import type { Card, Looks } from '../sim/card';
import { countOfflineBattle, loadMyCard, myCard, myProfile, openCardEditor, unlockName } from './card';
import { offlineLink, onlineLink, type Replay } from './replay';
import { openCompendium } from './compendium';
import { loginUrl } from './online';

const SAVE_KEY = 'aoe-vod-run-v2';
/** A signed-out daily run: { day, run }, kept apart from the normal run. */
const DAILY_KEY = 'aoe-vod-daily-v1';

/** A daily challenge run (online when `start.online` is given too); `onBoards` opens the boards. */
export type DailyOpts = { day: string; onBoards: () => void };
/** A tournament being played: the server's view when the screen opened, and its clock then. */
export type TourOpts = { mine: TourMine; now: number };
export const ROLE_NAME = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' } as const;
/** Marker colours on paper, the same as the board's CSS. */
const COLORS = {
  me: '#237a34', them: '#d9342b', gold: '#8f5e00', text: '#161616', atk: '#ffcf3d', hp: '#ff6b5e', ink: '#161616', blue: '#2a77c0',
  paper: '#fbfaf4', card: '#ffffff', num: '#161616', glow: '#ffe14d', mark: '#ffe14d99', status: '#7b3fc0',
};
/** The canvas takes its colours from the page's theme variables (style.css), light or dark. */
function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  Object.assign(COLORS, {
    me: v('--me-ink', COLORS.me), them: v('--them-ink', COLORS.them), gold: v('--gold-ink', COLORS.gold),
    text: v('--ink', COLORS.text), ink: v('--ink', COLORS.ink), blue: v('--frozen-ink', COLORS.blue),
    atk: v('--atk', COLORS.atk), hp: v('--hp', COLORS.hp), paper: v('--paper', COLORS.paper), card: v('--card', COLORS.card),
    num: v('--num-ink', COLORS.num), glow: v('--glow', COLORS.glow), mark: v('--mark', COLORS.mark), status: v('--status-ink', COLORS.status),
  });
}
const HAND = '"Patrick Hand", "Segoe Print", "Comic Sans MS", cursive';
const NUM = 'Rubik, system-ui, sans-serif';
const STATUS_TAG: Record<string, string> = { muted: 'Muted', jaq: "JAQ'd", sus: 'Sus', cooked: 'Cooked' };
/** The lines walking in before a battle, at 1×, while the shop slides away. */
const INTRO_MS = 750;
/** How long the lineup holds before the first blow at 1× (longer while the names are called). */
const LINEUP_MS = 3200;
/** Skip and Continue ignore presses this soon after they appear, so a double tap on End turn doesn't throw the fight away. */
const SKIP_GUARD_MS = 600;
const CONTINUE_GUARD_MS = 450;
/** How long a hit holds still on contact, in real ms. */
const HIT_STOP_MS = 70;
/** 1× is this much slower than the frame lengths below, so a battle can be followed blow by blow. */
const PACE = 1.45;
/**
 * How heavy a blow is, 0 to 1, by its damage: 3 or less is light, 17 or more is as heavy as
 * it gets. Heavier blows wind up longer, hold longer on contact, shake harder and splash
 * bigger, like big minions in card battlers.
 */
const heft = (dmg: number) => clamp01((dmg - 3) / 14);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** A press this long without moving shows the card (touch has no hover). */
const LONG_PRESS_MS = 420;
/** Moving this far turns a press into a drag. */
const DRAG_PX = 8;

/** What the words that start an ability mean, for the card. */
export const KEYWORDS: [RegExp, string, string][] = [
  [/start of battle/i, 'Start of battle', 'once, before the first clash, front to back'],
  [/\bhurt\b/i, 'Hurt', 'when it takes damage and lives'],
  [/faint/i, 'Faint', 'when it is knocked out'],
  [/end of shop turn/i, 'End of shop turn', 'when you press End turn, before the battle'],
  [/knocks? out/i, 'Knock out', 'when a hit knocks out an enemy'],
  [/level-up/i, 'Level-up', 'when merging takes it to level 2 or 3'],
  [/^sell/i, 'Sell', 'when you sell it'],
  [/^buy/i, 'Buy', 'when you buy it, a copy that merges too'],
  [/before attack/i, 'Before attack', 'just before it hits in a clash'],
  [/for good/i, 'For good', 'stays after the battle; other gains last one battle'],
  [/\bmuted?\b/i, 'Muted', STATUS_TEXT.muted.replace(/^Muted: /, '')],
  [/jaq/i, "JAQ'd", STATUS_TEXT.jaq.replace(/^JAQ'd: /, '')],
  [/\bsus\b/i, 'Sus', STATUS_TEXT.sus.replace(/^Sus: /, '')],
  [/cooked/i, 'Cooked', STATUS_TEXT.cooked.replace(/^Cooked: /, '')],
];

/** The classes, as the battle applies them (src/sim/vod.ts, classes() and endTurn()). */
export const CLASSES: { name: string; tiers: number[]; count: (t: Team) => number; text: string; short: string[] }[] = [
  { name: 'Yee', tiers: [2, 4], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'yee').length, text: '2: Yee emotes +1/+1 at the start of battle. 4: +2/+2, and +1 attack for each enemy Pepe.', short: ['+1/+1', '+2/+2'] },
  { name: 'Pepe', tiers: [2, 4, 6], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'pepe').length, text: '2: Pepe emotes +1 health at the start of battle. 4: +2/+3. 6: +3/+5.', short: ['+0/+1', '+2/+3', '+3/+5'] },
  { name: 'Christmas', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'christmas').length, text: '2: at the end of the shop turn a random Christmas emote gets +1 health for good. 4: every one does.', short: ['one +1 health', 'all +1 health'] },
  { name: 'Halloween', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'halloween').length, text: '2: when a Halloween emote faints, 1 damage to the enemy front. 4: 2 damage.', short: ['faint: 1 dmg', 'faint: 2 dmg'] },
  { name: 'Pride', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'pride').length, text: '2: Pride emotes +2 attack at the start of battle. 4: +2/+3.', short: ['+2/+0', '+2/+3'] },
];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}


const teamName = (t: 'yee' | 'pepe' | null) => (t === 'yee' ? 'Yee' : t === 'pepe' ? 'Pepe' : null);
const itemDef = (id: ItemId) => ITEMS.find((x) => x.id === id)!;

/** Something you can pick up: a shop offer, the shop's item, or an emote in your line. */
type Src = { k: 'offer'; i: number } | { k: 'item' } | { k: 'slot'; i: number };
/** Where it can go. */
type Dest = { k: 'slot'; i: number } | { k: 'sell' } | { k: 'freeze' };
const srcKey = (s: Src) => (s.k === 'item' ? 'item' : `${s.k}:${s.i}`);
const sameSrc = (a: Src | null, b: Src | null) => !!a && !!b && srcKey(a) === srcKey(b);
/** A selector that finds the same control after a redraw. */
function focusKey(el: HTMLElement): string | null {
  const fig = el.closest<HTMLElement>('[data-src]');
  if (fig) return `[data-src="${fig.dataset.src}"]`;
  const cell = el.closest<HTMLElement>('[data-drop]');
  // An empty spot that's just been filled: the emote now in it.
  if (cell && el.classList.contains('spot')) return `[data-drop="${cell.dataset.drop}"] .spot, [data-drop="${cell.dataset.drop}"] [data-src]`;
  const btn = el.closest<HTMLElement>('.vod-bar button, .vod-top button');
  const cls = btn && [...btn.classList].find((c) => !['big', 'primary', 'ready'].includes(c));
  return btn && cls ? `${btn.closest('.vod-bar') ? '.vod-bar' : '.vod-top'} button.${cls}` : null;
}
const srcOf = (key: string | undefined): Src | null => {
  if (key === 'item') return { k: 'item' };
  const m = /^(offer|slot):(\d+)$/.exec(key ?? '');
  return m ? { k: m[1] as 'offer' | 'slot', i: Number(m[2]) } : null;
};

type Watching = {
  res: BattleResult; result: RoundResult; name: string; profile: VodProfile; round: number;
  /** Lives, wins and gold from before the round, so the top bar doesn't give the result away. */
  before: { lives: number; wins: number; gold: number };
  speed: number;
  /**
   * Battle time in ms at 1×, from the start of the walk-in. It runs only while playing
   * (not paused, not in a hit-stop), so speed changes and pauses never jump.
   */
  vt: number;
  /** Real time of the last tick. */
  last: number;
  paused: boolean;
  /** Real time until which battle time holds still (the hit-stop). */
  holdUntil: number;
  /** How to share this battle: the server's battle id, or (offline) what packs into the link. */
  share: { battle: number } | { offline: { round: number; seed: number; a: Team; cpu: number } } | null;
  /** The lineup before the first blow (both cards, the team names called): real time it holds until, 0 once it's over. */
  lineup: number;
  /** Card pieces this battle earned, shown with the result. */
  unlocked: string[];
  /** How each side looks: yours (or a replay's left player), then theirs. */
  looks: [Looks, Looks];
  /** Real time the board last shook. */
  shakeAt: number;
  /** How hard the last impact shakes, in px, and for how long (ms). */
  shakeAmp?: number;
  shakeMs?: number;
  /** Real time before which Skip (or Continue, on the result) is ignored. */
  armedAt: number;
  /** When each frame starts, in battle time; starts[n] is the end of the last one. */
  starts: number[];
  /** Frames shown together with the next one (both lines' class bonuses), so they take no time of their own. */
  fold: boolean[];
  /** The longest line in this battle, which sizes the slots. */
  longest: number;
  /** The frame showing, and whether its hits have landed yet. */
  i: number; impacted: boolean;
  /** Ink in the air: impact lines, splats, damage stickers, the knocked out flying off, X marks. */
  fx: Fx[];
  /** Knock-outs by the frame they show in: who fell, and how many the one who did it has by then. */
  kos: Map<number, { id: number; combo: number }[]>;
  /** The frame with the blow that settles the battle, played slower and closer. */
  finisher: number;
};
const SPEED_KEY = 'aoe.vod-speed';
/** Battle effects that outlive their frame. Times are battle time. */
type Fx =
  | { k: 'lines'; x: number; y: number; t0: number; size: number }
  | { k: 'splat'; x: number; y: number; t0: number; size: number; seed: number; color: string }
  | { k: 'dmg'; x: number; y: number; t0: number; size: number; text: string; blocked: boolean; seed: number }
  | { k: 'fly'; v: FighterView; side: 0 | 1; x: number; y: number; t0: number }
  | { k: 'x'; x: number; y: number; t0: number; size: number; combo: number; bare?: boolean }
  | { k: 'star'; x: number; y: number; t0: number; size: number; vx: number; vy: number; color: string }
  | { k: 'crumple'; side: 0 | 1; x: number; y: number; t0: number; size: number }
  | { k: 'erase'; v: FighterView; side: 0 | 1; x: number; y: number; t0: number; seed: number }
  | { k: 'label'; kind: 'deleted' | 'banned'; x: number; y: number; t0: number; size: number }
  | { k: 'mark'; kind: Looks['win']; x: number; y: number; t0: number; size: number; color: string };
type Press = {
  src: Src; el: HTMLElement; id: number; x0: number; y0: number;
  ghost: HTMLElement | null; timer: number; long: boolean; over: HTMLElement | null; touch?: boolean;
  /** Where the ghost sits and how it leans: it tilts the way it's dragged and settles back when still. */
  gx?: number; gy?: number; k?: number; lx?: number; vx?: number; tilt?: number; raf?: number;
};

export class VodScreen {
  private run: VodRun;
  private phase: 'shop' | 'battle' | 'result' = 'shop';
  private pick: Src | null = null;
  /** What is being dragged, so targets can light up. */
  private dragging: Src | null = null;
  private press: Press | null = null;
  private battle: Watching | null = null;
  private raf = 0;
  private toastTimer = 0;
  /** A shared battle being watched (no run, no shop). */
  private replayOf: Replay | null = null;
  /** Which gold count-up is running (a newer one stops the older). */
  private goldCount = 0;
  private col = 100;
  /** Shop places emptied by buying this shop turn, so the other offers stay where they were. */
  private holes: number[] = [];
  /** The shop the holes belong to (round and roll count), so a new shop starts without any. */
  private holesFor = '';
  /**
   * A signed-in run: its id on the server, the run as the server last sent it, and the
   * moves made on top of it this turn (sent with End turn). Null for an offline run.
   */
  private online: { id: string; base: VodRun; log: VodAction[] } | null = null;
  /**
   * A tournament (server/tournament.ts): its clock (`skew` from the server's), the round
   * whose moves were sent and what they were, the standings, and the place once out or over.
   */
  private tour: {
    id: string; deadline: number | null; skew: number; sent: number | null; sentLog: VodAction[]; standings: TourStanding[]; round: number;
    place: number | null; done: boolean; poll: number; tick: number; clock: HTMLElement | null;
  } | null = null;
  /** A daily challenge run, and where it placed once it's over (signed in). */
  private daily: DailyOpts | null = null;
  private dailyPlace: DailyPlace | null = null;
  /** The battle whose voice line has been said, so replays stay quiet. */
  private spoke: Watching | null = null;
  /** First-run tips (COACH): the step showing, or COACH.length when done or skipped. */
  private coach = loadCoach();
  private coachEl = h('div', { className: 'vod-coach', hidden: true });
  /** Waiting on the server for the opponent and the battle. */
  private busy = false;
  /** The battle's one-line log in the bottom bar: the whole sentence for what just happened. */
  private logEl = h('button', { type: 'button', className: 'vod-log', title: 'The whole battle log (L)', onclick: () => this.openLog() });
  private boardTimer = 0;
  private els: {
    top: HTMLElement; stage: HTMLElement; board: HTMLElement; classes: HTMLElement; line: HTMLElement; shop: HTMLElement;
    canvas: HTMLCanvasElement; foe: HTMLElement; mine: HTMLElement; lineup: HTMLElement; result: HTMLElement; toast: HTMLElement; pop: HTMLElement; bar: HTMLElement;
  };

  private tip!: HTMLElement;
  private tipFor: HTMLElement | null = null;
  private tipPinned = false;
  /** Whether the last input was the keyboard: then focus opens notes and cards. */
  private byKeys = false;
  private onTheme = () => readPalette();

  private keyHandler = (e: KeyboardEvent) => {
    this.byKeys = true;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
    // Enter or Space on a focused button (Roll, "?", an emote, a spot) is that button's, not End turn's.
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element && e.target !== document.body && e.target.closest('button, a, [role=button], [tabindex]')) return;
    // A dialog (the battle log, patch notes) has the keys while it's open.
    if (document.querySelector('dialog[open]')) return;
    if ((this.phase === 'battle' || this.phase === 'result') && e.key === 'l') { this.openLog(); return; }
    if (this.phase === 'battle') {
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); this.skip(); }
      else if (e.key === 'p' || e.key === 'k') this.togglePause();
      return;
    }
    if (this.phase === 'result') {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.leaveResult(); }
      return;
    }
    const p = this.pick;
    if (e.key === 'r') this.act({ t: 'roll' });
    else if (e.key === 'f' && p && p.k !== 'slot') this.drop(p, { k: 'freeze' });
    else if (e.key === 's' && p?.k === 'slot') this.drop(p, { k: 'sell' });
    // preventDefault: the name dialog focuses its Fight! button, and the rest of this key
    // press would click it.
    else if (e.key === 'Enter') { e.preventDefault(); this.fight(); }
    else if (e.key === 'Escape') this.select(null);
    else if (e.key === 'c') openCompendium();
    // I: the whole card of what's picked, or of what has the focus.
    else if (e.key === 'i') {
      const src = p ?? srcOf((document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-src]')?.dataset.src);
      if (src) this.showPop(src, true);
    }
  };
  private resize = () => { this.sizeCanvas(); this.draw(); };

  constructor(private root: HTMLElement, private onExit: () => void, start: { fresh?: boolean; online?: OnlineRun; round?: number; daily?: DailyOpts; replay?: Replay; tournament?: TourOpts } = {}) {
    this.daily = start.daily ?? null;
    this.replayOf = start.replay ?? null;
    if (start.replay) {
      // Watching a shared battle: a stand-in run that's never saved.
      this.run = newRun(1);
    } else if (start.tournament) {
      const m = start.tournament.mine;
      const log = pendingFor(m.runId, m.run);
      this.run = this.adopt(m.runId, m.run, log);
      this.tour = {
        id: m.id, deadline: m.deadline, skew: start.tournament.now - Date.now(), sent: m.sent ? m.round : null, sentLog: m.sent ? log : [],
        standings: m.standings, round: m.round, place: m.place, done: m.state === 'done', poll: 0, tick: 0, clock: null,
      };
      if (m.sent) this.busy = true;
    } else if (start.online) {
      this.run = this.adopt(start.online.id, start.online.run, pendingFor(start.online.id, start.online.run));
    } else if (start.daily) {
      this.run = loadDaily(start.daily.day) ?? newRun(dailySeed(start.daily.day));
    } else {
      const saved = start.fresh ? null : load();
      this.run = saved && !saved.over ? saved : newRun((Math.random() * 2 ** 32) >>> 0);
      // For testing: `?vod=N&fresh=1` lets the CPU shopper play rounds 1 to N-1 against CPU lines.
      while (start.fresh && start.round && this.run.round < start.round && !this.run.over) {
        cpuShop(this.run);
        finishRound(this.run, cpuTeam(opponentSeed(this.run), this.run.round).team, 'cpu', false);
      }
    }
    this.persist();
    root.replaceChildren();
    const top = h('div', { className: 'vod-top' });
    const classes = h('div', { className: 'vod-classes' });
    const line = h('div', { className: 'vod-line' });
    const shop = h('div', { className: 'vod-shop' });
    const board = h('div', { className: 'vod-board' },
      h('div', { className: 'vod-linewrap' }, classes, line),
      h('div', { className: 'vod-shopwrap' }, tipped(h('button', { type: 'button', className: 'label' }, 'Shop'), TIPS.shop), shop),
      deskToys());
    const canvas = h('canvas', { className: 'vod-field' });
    canvas.setAttribute('aria-label', 'The battle. Tap to pause or go on.');
    // Tap the field to hold the battle, again to go on.
    canvas.addEventListener('pointerdown', (e) => {
      if (this.phase !== 'battle' || e.button > 0) return;
      e.preventDefault();
      if (this.battle?.lineup) this.closeLineup(); else this.togglePause();
    });
    this.logEl.setAttribute('aria-live', 'polite');
    const result = h('div', { className: 'vod-result', hidden: true });
    result.setAttribute('role', 'status');
    const toast = h('p', { className: 'vod-toast' });
    toast.setAttribute('role', 'status');
    const pop = h('div', { className: 'vod-pop', hidden: true });
    this.tip = h('p', { className: 'vod-tip', hidden: true });
    this.tip.setAttribute('role', 'tooltip');
    const foe = h('aside', { className: 'vod-foe', hidden: true });
    // Your own card, top left, across from the opponent's.
    const mine = h('aside', { className: 'vod-foe vod-me', hidden: true });
    // Both cards in full before the first blow (showLineup); a tap starts the fight.
    const lineup = h('div', { className: 'vod-lineup', hidden: true });
    lineup.addEventListener('click', () => this.closeLineup());
    // In battle a name tag opens to the whole card on a tap (its link waits for the open card), and folds again.
    for (const card of [foe, mine]) {
      card.addEventListener('click', (e) => {
        if (this.phase === 'shop') return;
        if (card.classList.contains('tag')) {
          e.preventDefault();
          card.classList.remove('tag');
          card.classList.add('peek');
        } else if (card.classList.contains('peek') && !(e.target as HTMLElement).closest('a')) {
          card.classList.remove('peek');
          card.classList.add('tag');
        }
      });
    }
    const stage = h('div', { className: 'vod-stage' }, board, canvas, foe, mine, lineup, result, toast, pop);
    const bar = h('div', { className: 'vod-bar' });
    // Like Super Auto Pets there is no portrait layout: an upright phone is asked to turn.
    // With a way back, and a hint for a phone whose rotation is locked.
    const turn = h('div', { className: 'vod-turn' },
      h('p', {}, 'Turn your phone sideways to play.'),
      h('p', { className: 'small' }, 'If it doesn\u2019t turn, switch off rotation lock.'),
      h('button', { type: 'button', textContent: 'Back to the menu', onclick: () => this.onExit() }));
    this.coachEl.setAttribute('role', 'note');
    root.append(top, stage, bar, turn, this.tip, this.coachEl);
    // Notes: tap (or hover with a mouse) anything with data-tip to see what it means.
    root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
      // A click pins the note (even one a hover just opened); a click on a pinned note closes it.
      if (t && !(t === this.tipFor && !this.tip.hidden && this.tipPinned)) this.showTip(t, true);
      else this.hideTip();
    });
    // From the keyboard: a note opens when its button gets the focus, and an emote's card when the emote does.
    root.addEventListener('pointerdown', () => { this.byKeys = false; }, true);
    root.addEventListener('focusin', (e) => {
      const t = e.target as HTMLElement;
      if (!this.byKeys) return;
      if (t.dataset.tip) { this.showTip(t, false); return; }
      const src = this.phase === 'shop' && !this.pick ? srcOf(t.dataset.src) : null;
      if (src) this.showPop(src);
    });
    root.addEventListener('focusout', () => {
      if (!this.tipPinned) this.hideTip();
      if (!this.els.pop.classList.contains('pinned')) this.hidePop();
    });
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse' || this.tipPinned) return;
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
      if (t) this.showTip(t, false); else this.hideTip();
    });
    this.els = { top, stage, board, classes, line, shop, canvas, foe, mine, lineup, result, toast, pop, bar };
    // Tapping the board away from anything puts down what was picked.
    stage.addEventListener('pointerdown', (e) => {
      if (this.phase === 'shop' && !(e.target as HTMLElement).closest('.fig, .cell')) this.select(null);
    });
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('resize', this.resize);
    window.addEventListener('aoe-theme', this.onTheme);
    readPalette();
    root.hidden = false;
    preload([...VOD_ROSTER.map((d) => d.emote), ...ITEMS.map((i) => i.id)]);
    // The canvas draws text in the board's fonts, which only load when something asks for them.
    void document.fonts?.load(`20px ${HAND}`).catch(() => {});
    void document.fonts?.load(`800 20px ${NUM}`).catch(() => {});
    this.sizeCanvas();
    this.draw();
    if (this.replayOf) this.watchReplay(this.replayOf);
    else if (this.phase === 'shop') playIcons(this.els.board);
    if (this.tour) {
      this.tour.poll = window.setInterval(() => void this.askTour(), 2500);
      this.tour.tick = window.setInterval(() => this.tickTour(), 500);
      if (this.tour.sent !== null) this.toast('Waiting for the others\u2026', 5000);
    }
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.tour) { window.clearInterval(this.tour.poll); window.clearInterval(this.tour.tick); }
    this.endPress();
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('aoe-theme', this.onTheme);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /* ------------------------------------------------------------ actions */

  /** The end of a run on the banner: the team, the line it finished with, its record, and for a
   *  signed-out run, where signing in would have put it. */
  private runSummary(run: VodRun): HTMLElement {
    const count = (o: string) => run.history.filter((r) => r.outcome === o).length;
    const [w, l, d] = [count('win'), count('loss'), count('draw')];
    const line = h('span', { className: 'final-line' });
    // Front on the right, as on the board.
    for (const u of [...run.team].reverse()) if (u) line.append(emoteIcon(u.emote, u.look, 28));
    line.setAttribute('aria-label', `Final line: ${run.team.filter(Boolean).map((u) => u!.emote).join(', ')}`);
    line.setAttribute('role', 'img');
    const record = `${w} ${w === 1 ? 'win' : 'wins'}, ${l} ${l === 1 ? 'loss' : 'losses'}${d ? `, ${d} ${d === 1 ? 'draw' : 'draws'}` : ''}`;
    return h('div', { className: 'run-summary' },
      h('span', { className: 'team-name' }, runName(run)), line, h('span', { className: 'record' }, record),
      ...(this.online || this.replayOf ? [] : [h('a', { className: 'link sign-in', href: loginUrl() }, 'Sign in to keep your runs and play the daily board')]));
  }

  private act(a: VodAction, at?: HTMLElement | null) {
    // A tournament turn that's been sent is settled: it waits for the others.
    if (this.tour && (this.tour.sent === this.run.round || this.tour.done)) { this.refuse(this.tour.done ? 'The tournament is over.' : 'Your turn is in. Waiting for the others.', at ?? null); return false; }
    const before = snapshot(this.run);
    const rects = this.rects();
    // A sold card is gone after the redraw: keep a copy to crumple.
    const sold = a.t === 'sell' ? this.els.line.querySelector<HTMLElement>(`[data-src="slot:${a.slot}"]`)?.cloneNode(true) as HTMLElement | undefined : undefined;
    const offerPlace = a.t === 'buy' ? this.placeOf(a.offer) : -1;
    const why = vodApply(this.run, a);
    if (why) { this.refuse(why, at ?? null); this.draw(); return false; }
    if (a.t === 'buy') this.holes.push(offerPlace);
    if (a.t === 'roll') this.holes = [];
    audio.sfx(a.t === 'roll' ? 'roll' : a.t === 'sell' ? 'sell' : a.t === 'buy' || a.t === 'buyItem' ? 'buy' : a.t === 'move' ? 'slide' : 'train');
    // The coin rings once per gold the sale paid.
    if (a.t === 'sell') window.setTimeout(() => audio.sfx('coin', { step: this.run.gold - before.gold - 1 }), 380);
    if (COACH[this.coach]?.done?.(a)) this.nextCoach();
    this.online?.log.push(a);
    this.persist();
    this.draw();
    this.animate(before, a, rects, sold);
    return true;
  }

  /** Where each picked-up thing is on screen now, before an action moves it. */
  private rects() {
    const m = new Map<string, DOMRect>();
    this.els.stage.querySelectorAll<HTMLElement>('[data-src]').forEach((el) => m.set(el.dataset.src!, el.getBoundingClientRect()));
    const gold = this.els.top.querySelector<HTMLElement>('.stat.gold b');
    if (gold) m.set('gold', gold.getBoundingClientRect());
    return m;
  }

  /** The shop place (counting holes) offer i is drawn in. */
  private placeOf(i: number) {
    let place = 0;
    for (let seen = -1; ; place++) {
      if (this.holes.includes(place)) continue;
      if (++seen === i) return place;
    }
  }

  /** A refused move: the thing shakes and the reason shows next to it. */
  private refuse(why: string, at: HTMLElement | null, ms = Math.max(2200, why.length * 45)) {
    audio.sfx('deny');
    if (at?.isConnected) replay(at, 'nope');
    this.toast(why, ms, at);
  }

  /** The action for putting `src` on `dest`, or null when it makes no sense. */
  private actionFor(src: Src, dest: Dest): VodAction | null {
    if (dest.k === 'sell') return src.k === 'slot' ? { t: 'sell', slot: src.i } : null;
    if (dest.k === 'freeze') return src.k === 'offer' ? { t: 'freeze', offer: src.i } : src.k === 'item' ? { t: 'freezeItem' } : null;
    if (src.k === 'offer') return { t: 'buy', offer: src.i, slot: dest.i };
    if (src.k === 'item') return { t: 'buyItem', slot: dest.i };
    return src.i === dest.i ? null : { t: 'move', from: src.i, to: dest.i };
  }

  /**
   * What dropping `src` on `dest` does, as shop actions. Onto a different emote in the line
   * it goes in at that spot and the ones between shift toward where it came from (a bought
   * emote comes from the nearest free spot); onto the same emote it merges.
   */
  private planFor(src: Src, dest: Dest): VodAction[] | null {
    const a = this.actionFor(src, dest);
    if (!a || dest.k !== 'slot' || src.k === 'item') return a ? [a] : null;
    const run = this.run;
    const at = run.team[dest.i];
    const mover = src.k === 'slot' ? run.team[src.i] : run.shop[src.i];
    if (!at || !mover || at.emote === mover.emote) return [a];
    if (src.k === 'slot') return [{ t: 'insert', from: src.i, to: dest.i }];
    const free = nearestFree(run.team, dest.i);
    return free < 0 ? [a] : [{ t: 'buy', offer: src.i, slot: free }, { t: 'insert', from: free, to: dest.i }];
  }

  /** Whether `src` can go to slot i right now (lights the slot up). */
  private fits(src: Src, i: number) {
    const plan = this.planFor(src, { k: 'slot', i });
    if (!plan) return false;
    const run = structuredClone(this.run);
    return plan.every((a) => !vodApply(run, a));
  }

  private drop(src: Src, dest: Dest) {
    const plan = this.planFor(src, dest);
    this.pick = null;
    const at = this.els.stage.querySelector<HTMLElement>(`[data-src="${srcKey(src)}"]`);
    if (!plan) this.draw();
    else if (plan.length === 1 && plan[0]!.t !== 'insert') this.act(plan[0]!, at);
    else this.actPlan(plan, at);
  }

  /**
   * Several actions as one move (an insert, or a buy and an insert): all or none, then the
   * cards that changed place slide there from where they were.
   */
  private actPlan(plan: VodAction[], at: HTMLElement | null) {
    const trial = structuredClone(this.run);
    for (const a of plan) {
      const why = vodApply(trial, a);
      if (why) { this.refuse(why, at); this.draw(); return false; }
    }
    const rects = this.rects();
    const before = snapshot(this.run);
    const was = [...this.run.team];
    const buy = plan.find((a): a is Extract<VodAction, { t: 'buy' }> => a.t === 'buy');
    if (buy) this.holes.push(this.placeOf(buy.offer));
    for (const a of plan) vodApply(this.run, a);
    audio.sfx(plan.some((a) => a.t === 'buy') ? 'buy' : 'slide');
    if (COACH[this.coach]?.done?.(plan.at(-1)!)) this.nextCoach();
    this.online?.log.push(...plan);
    this.persist();
    this.draw();
    const calm = reducedMotion();
    this.run.team.forEach((u, i) => {
      const el = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${i}"]`);
      if (!u || !el) return;
      const j = was.indexOf(u);
      const from = j >= 0 ? rects.get(`slot:${j}`) : buy ? rects.get(`offer:${buy.offer}`) : undefined;
      if (j === i) return;
      if (from && !calm) fly(el, from);
      if (j < 0) playIcons(el);
    });
    if (this.run.gold !== before.gold) this.countGold(before.gold);
    return true;
  }

  /**
   * The line slot a drag at (x, y) means: the cell under it, or in the gap between two
   * cells, the one that puts the card between them.
   */
  private slotAt(x: number, y: number, src: Src): HTMLElement | null {
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]') ?? null;
    if (hit) return hit;
    const line = this.els.line.getBoundingClientRect();
    if (y < line.top - 10 || y > line.bottom + 10 || x < line.left || x > line.right) return null;
    const cells = [...this.els.line.querySelectorAll<HTMLElement>('.cell')];
    const left = cells.filter((c) => c.getBoundingClientRect().right <= x).at(-1);
    const right = cells.find((c) => c.getBoundingClientRect().left >= x);
    if (!left || !right) return left ?? right ?? null;
    const idx = (c: HTMLElement) => Number(c.dataset.drop!.split(':')[1]);
    // An empty spot beside the gap: just put it there.
    if (!this.run.team[idx(left)]) return left;
    if (!this.run.team[idx(right)]) return right;
    // Slots count up from the front (right): coming from the left, it takes the left card's
    // index and that card shifts left; coming from the right, the right card's.
    const origin = src.k === 'slot' ? src.i : nearestFree(this.run.team, idx(right));
    return origin > idx(left) ? left : right;
  }

  /** While dragging over the line: the cards an insert would move slide toward where they'd go. */
  private previewShift(src: Src, cell: HTMLElement | null) {
    const figs = [...this.els.line.querySelectorAll<HTMLElement>('[data-src^="slot:"]')];
    for (const f of figs) f.style.translate = '';
    if (!cell?.dataset.drop?.startsWith('slot:')) return;
    const plan = this.planFor(src, { k: 'slot', i: Number(cell.dataset.drop.split(':')[1]) });
    if (!plan?.some((a) => a.t === 'insert')) return;
    const trial = structuredClone(this.run);
    const was = [...trial.team];
    if (plan.some((a) => vodApply(trial, a))) return;
    const cells = [...this.els.line.querySelectorAll<HTMLElement>('.cell')];
    const pitch = cells.length > 1 ? Math.abs(cells[0]!.getBoundingClientRect().left - cells[1]!.getBoundingClientRect().left) : 0;
    trial.team.forEach((u, k) => {
      const j = u ? was.indexOf(u) : -1;
      if (j < 0 || j === k || (src.k === 'slot' && j === src.i)) return;
      const f = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${j}"]`);
      // Higher slots are further left.
      if (f) f.style.translate = `${(j - k) * pitch}px 0`;
    });
  }

  private select(src: Src | null) {
    this.pick = sameSrc(this.pick, src) ? null : src;
    // What a picked thing does shows in the bar (drawBar), so the card never covers where it can go.
    this.hidePop();
    this.draw();
  }

  /** A tap: pick a thing up, or put the picked thing where you tapped. */
  private tap(src: Src | null, slot: number | null) {
    const p = this.pick;
    if (p && slot !== null && !sameSrc(p, src)) {
      if (this.fits(p, slot)) { this.drop(p, { k: 'slot', i: slot }); this.hidePop(); return; }
      // Not enough gold to buy what's picked: say so next to it, whatever is in the slot.
      const a = this.actionFor(p, { k: 'slot', i: slot });
      const why = a && vodRefusal(this.run, a);
      if (why && /gold/.test(why)) { this.refuse(why, this.els.stage.querySelector<HTMLElement>(`[data-src="${srcKey(p)}"]`)); return; }
      // A shop emote onto a different one in a full line: there's no room, so say how to make some
      // (rather than quietly picking up the one tapped).
      if (p.k === 'offer' && src?.k === 'slot' && this.run.team.every(Boolean)) {
        this.refuse('Your line is full. Sell one (drag it to Sell), or drop a copy of one you have on it to merge.', this.els.line.querySelector<HTMLElement>(`[data-drop="slot:${slot}"]`));
        return;
      }
      // Can't go there: an emote there gets picked instead; an empty spot says why.
      if (!src) {
        const a = this.actionFor(p, { k: 'slot', i: slot });
        if (a) { const why = vodRefusal(this.run, a); if (why) this.refuse(why, this.els.line.querySelector<HTMLElement>(`[data-drop="slot:${slot}"]`)); }
        return;
      }
    }
    if (src) this.select(src);
  }

  /** Takes a run from the server and replays this turn's saved moves on it (dropping any it now refuses). */
  private adopt(id: string, server: VodRun, log: VodAction[]): VodRun {
    const run = structuredClone(server);
    const kept = log.filter((a) => !vodApply(run, a));
    this.online = { id, base: server, log: kept };
    return run;
  }

  private persist() {
    if (this.replayOf) return;
    if (this.online) savePending({ id: this.online.id, base: this.online.base, log: this.online.log });
    else if (this.daily) saveDaily(this.daily.day, this.run);
    else save(this.run);
  }

  private fight() {
    if (this.phase !== 'shop' || this.run.over || this.busy) return;
    if (this.run.team.every((u) => !u)) { this.toast('Put at least one emote in your line first.'); return; }
    // Like Super Auto Pets, the team is named on the way into its first battle.
    if (this.run.round === 1 && !this.run.name) { this.nameTeam(); return; }
    this.pick = null;
    this.hidePop();
    // Ending the turn finishes this round's tips, read or not.
    if (COACH[this.coach] && COACH[this.coach]!.round <= this.run.round) {
      while (COACH[this.coach] && COACH[this.coach]!.round <= this.run.round) this.coach++;
      this.nextCoach(false, true);
    }
    if (this.tour) { void this.fightTournament(); return; }
    if (this.online) { void this.fightOnline(this.online); return; }
    const { team: them, name, profile } = cpuTeam(opponentSeed(this.run), this.run.round);
    this.watch(them as Team, name, profile, null);
  }

  /* ------------------------------------------------------------ tournament */

  private tourNow() { return Date.now() + (this.tour?.skew ?? 0); }

  /** Sends this round's moves; the battle comes once everyone's are in, or the time is up (askTour). */
  private async fightTournament() {
    const t = this.tour;
    const o = this.online;
    if (!t || !o || t.sent === this.run.round || t.done || this.run.over || this.busy) return;
    const round = this.run.round;
    this.busy = true;
    this.pick = null;
    this.hidePop();
    this.drawBar();
    try {
      const v = await sendTournamentTurn(round, o.log);
      t.sent = round;
      t.sentLog = [...o.log];
      this.toast('Waiting for the others\u2026', 5000);
      this.onTour(v);
    } catch (e) {
      this.busy = false;
      if (e instanceof VodApiError && e.update) { this.toast('The game has been updated. Reloading\u2026', 4000); window.setTimeout(update, 1500); return; }
      if (e instanceof VodApiError && e.stale) { this.run = this.adopt(o.id, e.stale, []); this.persist(); }
      this.toast(e instanceof Error ? e.message : 'Something went wrong. Try again.', 4000);
      this.draw();
    }
  }

  private async askTour() {
    if (!this.tour || document.hidden && this.phase !== 'shop') return;
    try { this.onTour(await tournamentState()); } catch { /* asked again in a moment */ }
  }

  /** What the server says: the clock and standings, and the round's battle once it's been fought. */
  private onTour(v: TourView) {
    const t = this.tour;
    const m = v.mine;
    if (!t || !m || m.id !== t.id) return;
    t.skew = v.now - Date.now();
    t.deadline = m.deadline;
    t.standings = m.standings;
    t.round = m.round;
    const o = this.online!;
    if (this.phase === 'shop' && m.last && m.last.result.round === this.run.round) {
      // The round has been fought: play it from the moves the server had (none if the time ran out first).
      const sent = t.sent === this.run.round ? t.sentLog : [];
      const run = structuredClone(o.base);
      for (const a of sent) vodApply(run, a);
      this.run = run;
      this.busy = false;
      this.els.toast.classList.remove('on');
      if (sent !== t.sentLog || t.sent !== this.run.round) this.toast('Time ran out: your line fought as it was when the round began.', 4000);
      this.watch(m.last.them, m.last.profile.name, m.last.profile, m.last);
      return;
    }
    if (this.phase === 'shop' && m.run.round > this.run.round + 1) {
      // Rounds went by while this page was away.
      this.run = this.adopt(o.id, m.run, []);
      this.busy = false;
      this.draw();
    }
    if (m.state === 'done' && this.phase === 'shop') { t.done = true; t.place = m.place; this.draw(); }
    else if (this.phase === 'shop' && t.sent === this.run.round) { this.els.board.classList.add('sent'); this.drawBar(); }
    this.drawTourClock();
  }

  /** The clock in the top bar, and the moves sent for you a moment before it runs out. */
  private tickTour() {
    const t = this.tour;
    if (!t) return;
    this.drawTourClock();
    const left = (t.deadline ?? Infinity) - this.tourNow();
    if (this.phase === 'shop' && !this.busy && t.sent !== this.run.round && !t.done && !this.run.over && left < 3000) {
      // Naming the team when the time ran out: the words picked so far go in.
      const naming = document.querySelector<HTMLFormElement>('dialog[open] form.rename');
      if (naming) naming.requestSubmit(); else void this.fightTournament();
    }
  }

  private drawTourClock() {
    const t = this.tour;
    const c = t?.clock;
    if (!t || !c || !c.isConnected) return;
    if (t.done || t.deadline === null || this.run.over) { c.textContent = ''; return; }
    const left = Math.max(0, Math.ceil((t.deadline - this.tourNow()) / 1000));
    const text = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    c.textContent = this.phase === 'shop' ? (t.sent === this.run.round ? `Sent, ${text}` : text) : `Next turn ends in ${text}`;
    c.classList.toggle('urgent', this.phase === 'shop' && t.sent !== this.run.round && left <= 10);
  }

  /** Sends the turn; the server picks the opponent and counts the battle, then it plays here the same way. */
  private async fightOnline(o: { id: string; base: VodRun; log: VodAction[] }) {
    this.busy = true;
    this.drawBar();
    this.toast('Finding a line to fight…', 8000);
    let reply: TurnReply;
    try {
      reply = await playTurn(o.id, this.run.round, o.log);
    } catch (e) {
      this.busy = false;
      if (e instanceof VodApiError && e.update) {
        // This turn's moves are saved; they come back after the reload.
        this.toast('The game has been updated. Reloading\u2026', 4000);
        window.setTimeout(update, 1500);
        return;
      }
      if (e instanceof VodApiError && e.stale) {
        // The server's run is the real one (another tab, or a move it refused): carry on from it.
        this.run = this.adopt(o.id, e.stale, []);
        this.persist();
      }
      this.toast(e instanceof Error ? e.message : 'Something went wrong. Try again.', 4000);
      this.draw();
      return;
    }
    this.busy = false;
    this.els.toast.classList.remove('on');
    if (this.online !== o || this.phase !== 'shop') return;
    this.watch(reply.them, reply.profile.name, reply.profile, reply);
  }

  /** Scores the round and starts playing it back. With `server`, the server's count is the one kept. */
  private watch(them: Team, name: string, profile: VodProfile, server: TurnReply | null) {
    const round = this.run.round;
    const before = { lives: this.run.lives, wins: this.run.wins, gold: this.run.gold };
    const runSeed = this.run.seed;
    const cpu = opponentSeed(this.run);
    // The round is scored now (so a reload can't undo it); the board then plays it back.
    // A tournament battle is the pair's one battle, on its seed and from this player's side.
    const opts = server?.seed !== undefined ? { seed: server.seed, mirror: server.mirror, endless: true } : {};
    let { result, battle } = finishRound(this.run, them, name, true, opts);
    if (this.tour && server) { this.tour.place = server.place ?? null; this.tour.done = !!server.done; }
    const share: Watching['share'] = server
      ? (server.battle ? { battle: server.battle } : null)
      : { offline: { round, seed: battleSeed(runSeed, round), a: structuredClone(this.run.team), cpu } };
    if (server) {
      // Both through the schema, so key order can't make equal runs look different.
      if (JSON.stringify(VodRunSchema.parse(this.run)) !== JSON.stringify(server.run)) {
        // Same rules on both sides, so this means the browser's copy drifted; the server's stands.
        reportError(new Error('VOD online run differs from the server'), { round, local: result.outcome, server: server.result.outcome });
        result = server.result;
      }
      this.run = this.adopt(this.online!.id, server.run, []);
      if (server.daily) this.dailyPlace = server.daily;
    }
    this.persist();
    // What it earned for the card: counted by the server signed in, by this browser signed out.
    const unlocked = server ? server.unlocked ?? [] : countOfflineBattle({
      team: structuredClone(this.run.team), outcome: result.outcome, over: this.run.over, wins: this.run.wins, daily: this.daily?.day ?? null,
    });
    if (server && unlocked.length) void loadMyCard();
    const speed = this.battle?.speed ?? savedSpeed();
    const now = performance.now();
    const fold = battle.frames.map((f, i) => isClassNote(f.note) && isClassNote(battle.frames[i + 1]?.note ?? ''));
    const longest = Math.max(3, Math.min(VOD_SLOTS, Math.max(...battle.frames.map((f) => Math.max(f.lines[0].length, f.lines[1].length)))));
    this.battle = {
      res: battle, result, name, profile, round, before, speed, share, unlocked, looks: [myProfile().looks ?? DEFAULT_LOOKS, profile.looks ?? DEFAULT_LOOKS], vt: 0, last: now, paused: false, holdUntil: 0, lineup: now + LINEUP_MS / Math.sqrt(speed), shakeAt: -1e9,
      armedAt: now + SKIP_GUARD_MS, starts: [], fold, longest, i: 0, impacted: false, fx: [], ...knockouts(battle),
    };
    this.battle.starts = this.frameStarts(this.battle);
    this.phase = 'battle';
    this.els.result.hidden = true;
    this.logEl.textContent = '';
    this.showFoe(profile);
    fillCard(this.els.mine, myProfile(runName(this.run)));
    this.els.mine.setAttribute('aria-label', `Your card: ${runName(this.run)}`);
    this.els.mine.classList.remove('tag', 'peek');
    this.showLineup(myProfile(runName(this.run)), profile);
    this.slideBoard('leave');
    this.draw();
  }

  /** Plays a shared battle: the same lineup and battle as its player saw, from their side. */
  private watchReplay(rep: Replay) {
    const battle = runBattle(rep.a, rep.b, rep.seed, true, rep.mirror);
    const outcome = battle.winner === 0 ? 'win' : battle.winner === 1 ? 'loss' : 'draw';
    const speed = savedSpeed();
    const now = performance.now();
    const fold = battle.frames.map((f, i) => isClassNote(f.note) && isClassNote(battle.frames[i + 1]?.note ?? ''));
    const longest = Math.max(3, Math.min(VOD_SLOTS, Math.max(...battle.frames.map((f) => Math.max(f.lines[0].length, f.lines[1].length)))));
    this.battle = {
      res: battle, result: { round: rep.round, outcome, opponent: rep.right.name }, name: rep.right.name, profile: rep.right, round: rep.round,
      before: { lives: 0, wins: 0, gold: 0 }, speed, share: null, unlocked: [], looks: [rep.left.looks ?? DEFAULT_LOOKS, rep.right.looks ?? DEFAULT_LOOKS], vt: 0, last: now, paused: false, holdUntil: 0, lineup: now + LINEUP_MS / Math.sqrt(speed),
      shakeAt: -1e9, armedAt: now + SKIP_GUARD_MS, starts: [], fold, longest, i: 0, impacted: false, fx: [], ...knockouts(battle),
    };
    this.battle.starts = this.frameStarts(this.battle);
    this.phase = 'battle';
    this.els.board.hidden = true;
    this.showFoe(rep.right);
    fillCard(this.els.mine, rep.left);
    this.els.mine.setAttribute('aria-label', `${rep.left.name}: ${rep.left.runName ?? ''}`);
    this.showLineup(rep.left, rep.right);
    this.draw();
  }

  /** Copies a link to this battle (asking the server for one when it was online). */
  private async shareBattle() {
    const b = this.battle;
    const sh = b?.share;
    if (!b || !sh) return;
    let url: string;
    try {
      url = 'battle' in sh
        ? onlineLink((await shareBattle(sh.battle)).token)
        : await offlineLink({ ...sh.offline, name: runName(this.run), card: myCard() });
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Could not make a link.', 4000);
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this.toast('Link copied. Anyone with it can watch this battle.', 3200);
    } catch {
      const input = document.createElement('input');
      Object.assign(input, { type: 'text', readOnly: true, value: url, className: 'share-url' });
      paperDialog('Share this battle', input, h('p', { className: 'small' }, 'Copy the link. Anyone with it can watch this battle.'));
      input.select();
    }
  }

  /** The shop slides off the bottom as the lines walk in, and back up after the battle. */
  private slideBoard(way: 'leave' | 'enter') {
    const board = this.els.board;
    clearTimeout(this.boardTimer);
    board.classList.remove('leave', 'enter');
    if (reducedMotion()) return;
    void board.offsetWidth;
    board.classList.add(way);
    this.boardTimer = window.setTimeout(() => { board.classList.remove(way); if (way === 'leave') board.hidden = this.phase !== 'shop'; }, way === 'leave' ? 420 : 360);
  }

  private togglePause() {
    const b = this.battle;
    if (!b || this.phase !== 'battle') return;
    b.paused = !b.paused;
    this.drawBar();
  }

  /**
   * The whole battle so far in words, by turn (all of it once it's over). The battle pauses
   * while it's open and goes on when it's closed.
   */
  private openLog() {
    const b = this.battle;
    if (!b || (this.phase !== 'battle' && this.phase !== 'result')) return;
    const frames = b.res.frames;
    const upTo = this.phase === 'result' ? frames.length - 1 : b.i;
    const wasPaused = b.paused;
    if (this.phase === 'battle' && !wasPaused) { b.paused = true; this.drawBar(); }
    const list = h('div', { className: 'battle-log' });
    let stage: string | null = null;
    let ol: HTMLOListElement | null = null;
    let last: HTMLElement | null = null;
    for (let i = 0; i <= upTo; i++) {
      const f = frames[i]!;
      const text = f.note || (f.hits.length ? hitsSentence(f, frames[i - 1] ?? f, true) : '');
      if (!text) continue;
      const head = f.last ? 'Result' : f.turn === 0 ? 'Start of battle' : `Turn ${f.turn}`;
      if (head !== stage || !ol) {
        stage = head;
        ol = h('ol');
        list.append(h('h3', { textContent: head }), ol);
      }
      last = h('li', { textContent: text });
      ol.append(last);
    }
    if (last && this.phase === 'battle') last.className = 'now';
    if (!last) list.append(h('p', { className: 'muted', textContent: 'Nothing has happened yet.' }));
    const d = paperDialog(this.phase === 'battle' ? 'Battle log so far' : 'Battle log', list);
    d.classList.add('log-dialog');
    last?.scrollIntoView({ block: 'end' });
    d.addEventListener('close', () => {
      if (this.battle === b && this.phase === 'battle' && !wasPaused) { b.paused = false; this.drawBar(); }
    });
  }

  /** Skip, from the button or the keyboard: not in the first moments, so a double tap on End turn can't. */
  private skip() {
    if (!this.battle || performance.now() < this.battle.armedAt) return;
    if (this.battle.lineup) { this.closeLineup(); return; }
    this.endBattle();
  }

  /**
   * Before the first blow: both lines stand still while both cards show in full with the
   * team names large, and the announcer calls them ("Cozy Frogs! Versus! Feral Yees!").
   */
  private showLineup(left: VodProfile, right: VodProfile) {
    const b = this.battle;
    if (!b) return;
    const side = (p: VodProfile, cls: string) => {
      const card = h('aside', { className: `vod-foe ${cls}` });
      fillCard(card, p);
      // Their taunt: an emote in a speech bubble off the card's corner.
      const taunt = p.looks?.taunt;
      const bubble = taunt ? h('span', { className: 'taunt-bubble' }, fitIcon(taunt, null, 40, 56)) : null;
      if (bubble) bubble.setAttribute('aria-label', `${taunt}!`);
      return h('div', { className: `side ${cls}` }, h('strong', { className: 'big-name' }, p.runName ?? p.name), h('div', { className: 'card-wrap' }, card, ...(bubble ? [bubble] : [])));
    };
    const el = this.els.lineup;
    // The field's own VS sits between them.
    el.replaceChildren(side(left, 'vod-me'), h('p', { className: 'hint' }, 'Tap to start'), side(right, 'them'));
    el.hidden = false;
    el.classList.remove('out');
    this.els.foe.hidden = true;
    this.els.mine.hidden = true;
    const call = (p: VodProfile) => { const k = p.runName ? nameIndex(p.runName) : null; return k ? `team/${k[0]}-${k[1]}` : null; };
    const ids = [call(left), 'vs', call(right)].filter((x): x is string => !!x);
    if (ids.length > 1) {
      void audio.voiceSequence(ids, 0.25, true).then((secs) => {
        // Long enough to hear both names out.
        if (this.battle === b && b.lineup && secs) b.lineup = Math.max(b.lineup, performance.now() + secs * 1000 + 700);
      });
    }
  }

  private closeLineup() {
    const b = this.battle;
    if (!b || !b.lineup) return;
    b.lineup = 0;
    b.armedAt = performance.now() + SKIP_GUARD_MS;
    const el = this.els.lineup;
    this.els.foe.hidden = false;
    this.els.mine.hidden = false;
    this.els.foe.classList.add('tag');
    this.els.mine.classList.add('tag');
    if (reducedMotion()) { el.hidden = true; return; }
    el.classList.add('out');
    window.setTimeout(() => { if (el.classList.contains('out')) el.hidden = true; }, 260);
  }

  /** Continue after the result; ignored for a moment after the result shows. */
  private leaveResult() {
    if (!this.battle || this.phase !== 'result' || performance.now() < this.battle.armedAt || this.replayOf) return;
    this.continueRun();
  }

  /**
   * The opponent's card in the corner while the battle plays: picture, name, sub tier,
   * how long they've been around, bio and signature, like a destiny.gg profile. A real
   * player's name opens their profile in a new tab; a CPU's says CPU and links nowhere.
   */
  private showFoe(p: VodProfile) {
    const card = this.els.foe;
    fillCard(card, p);
    card.setAttribute('aria-label', `Opponent: ${p.name}`);
    card.classList.remove('tag', 'peek');
  }

  private endBattle() {
    const b = this.battle;
    if (!b || this.phase !== 'battle') return;
    if (b.lineup) this.closeLineup();
    const n = b.res.frames.length;
    b.i = n - 1;
    b.vt = b.starts[n]!;
    b.impacted = true;
    b.paused = false;
    b.fx = [];
    // The winner's mark stays on the page with the result (stars only fly during the battle).
    const wonBy = b.res.winner;
    if ((wonBy === 0 || wonBy === 1) && b.looks[wonBy].win !== 'stars' && !reducedMotion()) {
      const kind = b.looks[wonBy].win;
      const size = this.w < 700 ? 24 : 32;
      b.fx.push({ k: 'mark', kind, ...this.markAt(b, wonBy, kind), t0: b.vt - 300, size, color: wonBy === 0 ? COLORS.me : COLORS.them });
    }
    b.armedAt = performance.now() + CONTINUE_GUARD_MS;
    this.phase = 'result';
    { this.els.foe.classList.add('tag'); this.els.mine.classList.add('tag'); }
    this.logEl.textContent = b.res.frames[n - 1]!.note;
    seeDuos([...b.res.duos[0], ...b.res.duos[1]]);
    const r = b.result;
    const run = this.run;
    if (this.replayOf) {
      const rep = this.replayOf;
      const won = (p: VodProfile) => `${p.runName ?? p.name} win`;
      const res = this.els.result;
      res.className = `vod-result ${r.outcome}`;
      res.replaceChildren(h('strong', {}, r.outcome === 'win' ? won(rep.left) : r.outcome === 'loss' ? won(rep.right) : 'Draw'),
        h('span', { className: 'more' }, `Round ${rep.round}`));
      res.hidden = false;
      if (r.outcome !== 'draw') audio.sfx('victory');
      this.draw();
      return;
    }
    let head = run.over === 'won' ? 'Highlight run!' : run.over === 'lost' ? 'Run over' : r.outcome === 'win' ? 'Win' : r.outcome === 'loss' ? 'Loss' : 'Draw';
    let more = r.outcome === 'win' ? `${run.wins}/${VOD_WINS} wins` : r.outcome === 'loss' ? `${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left` : 'nobody loses a life';
    if (run.over === 'won') more = `${VOD_WINS} wins`;
    else if (run.over === 'lost') more = `out of lives, ${run.wins} ${run.wins === 1 ? 'win' : 'wins'}`;
    if (this.tour) {
      const place = this.tour.place;
      head = place === 1 ? 'Tournament won!' : place !== null ? `Out in ${ordinal(place)} place` : head;
      more = place !== null ? `${run.wins} ${run.wins === 1 ? 'win' : 'wins'} in ${run.history.length} rounds`
        : r.outcome === 'win' ? `${run.wins} ${run.wins === 1 ? 'win' : 'wins'}` : r.outcome === 'loss' ? `${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left` : 'nobody loses a life';
    }
    const era = ERA_ROUND.includes(run.round) && !run.over ? `the ${AGES[topEra(run.round)]!.name} era opens` : '';
    const res = this.els.result;
    res.className = `vod-result ${r.outcome}`;
    // Lives as marks with the one just lost crossed out; wins as a tally with the new stroke drawn in.
    const marks = r.outcome === 'loss' ? lifeMarks(run.lives, b.before.lives) : r.outcome === 'win' ? tallyMarks(run.wins, b.before.wins) : null;
    res.replaceChildren(
      h('strong', {}, head),
      ...(marks ? [marks] : []),
      h('span', { className: 'more' }, more),
      ...(era ? [h('span', { className: 'era-note' }, era)] : []),
      ...(this.daily && run.over ? [h('span', { className: 'daily-note' }, this.dailyPlace
        ? `#${this.dailyPlace.rank} of ${this.dailyPlace.of} today`
        : this.online ? 'On today\u2019s board' : 'Played signed out: not on the board')] : []),
      ...(run.over && !this.tour ? [this.runSummary(run)] : []),
      ...(b.unlocked.length ? [h('button', {
        type: 'button', className: 'unlock-chip', onclick: () => openCardEditor(),
        title: b.unlocked.map(unlockName).join(', '),
        ariaLabel: `${b.unlocked.length} new card ${b.unlocked.length === 1 ? 'piece' : 'pieces'}: ${b.unlocked.map(unlockName).join(', ')}. Open your card`,
      }, `${b.unlocked.length} new card ${b.unlocked.length === 1 ? 'piece' : 'pieces'}`)] : []),
    );
    res.hidden = false;
    if (r.outcome === 'loss') this.throwAtLife(b);
    // The tally stroke for a win is drawn as a pen stroke (the .marks .new animation, 380 ms in).
    if (r.outcome === 'win') window.setTimeout(() => { if (this.battle === b && this.phase === 'result') audio.sfx('pen'); }, 380);
    // The opponent has the last word, on its name tag.
    const line = b.profile.taunt && r.outcome !== 'draw' ? (r.outcome === 'loss' ? b.profile.taunt.win : b.profile.taunt.lose) : null;
    this.els.foe.querySelector('.taunt')?.remove();
    if (line && line.replace(/\W/g, '')) this.els.foe.append(h('p', { className: 'taunt' }, shortLine(line)));
    if (r.outcome !== 'draw') audio.sfx(r.outcome === 'win' ? 'victory' : 'defeat');
    // A voice line (content/voice-lines.md) once a round, not again on replays: a new era
    // opening in the shop gets its own; the end of a run always gets one; a plain round sometimes.
    if (this.spoke !== b) {
      this.spoke = b;
      const pick = (ids: string[]) => ids[Math.floor(Math.random() * ids.length)]!;
      const said = r.outcome === 'win' ? pick(['win-1', 'win-2']) : r.outcome === 'loss' ? pick(['lose-1', 'lose-2']) : null;
      const voice = run.over ? said : era ? `era-${AGES[topEra(run.round)]!.name.toLowerCase()}` : Math.random() < 0.4 ? said : null;
      if (voice) window.setTimeout(() => audio.voice(voice, true), 900);
    }
    this.draw();
    this.els.bar.querySelector<HTMLButtonElement>('.end')?.focus({ preventScroll: true });
  }

  /**
   * A loss lands on you: the enemies still standing throw themselves at the life you lose,
   * one after another, and the heart is crossed out when the last one hits.
   */
  private throwAtLife(b: Watching) {
    const heart = this.els.result.querySelector<SVGGElement>(`.marks.lives > g:nth-child(${this.run.lives + 1})`);
    const crosses = heart ? [...heart.querySelectorAll<SVGLineElement>('.cross.new')] : [];
    const last = b.res.frames[b.res.frames.length - 1]!;
    const L = this.layout(b);
    const box = this.els.canvas.getBoundingClientRect();
    const throwers = this.positions(last, L).filter((q) => q.side === 1).slice(0, 6);
    if (!heart || !throwers.length || reducedMotion()) return;
    const to = heart.getBoundingClientRect();
    const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
    const size = Math.max(26, Math.min(40, L.unitH * 0.4));
    const FLY = 460, GAP = 120, START = 250;
    const landAt = (i: number) => START + i * GAP + FLY;
    throwers.forEach((q, i) => {
      const x0 = box.left + q.x, y0 = box.top + L.ground - L.unitH * 0.5;
      const n = h('span', { className: 'life-throw' }, emoteIcon(q.v.emote, q.v.look, size));
      n.style.opacity = '0';
      this.root.append(n);
      // A low arc: the heart sits near the top of the screen.
      const mid = { x: (x0 + x1) / 2, y: Math.max(size, Math.min(y0, y1) - 30) };
      n.animate([
        { translate: `${x0}px ${y0}px`, scale: '1', rotate: '0deg', opacity: 1 },
        { translate: `${mid.x}px ${mid.y}px`, scale: '0.85', rotate: '-200deg', opacity: 1, offset: 0.5 },
        { translate: `${x1}px ${y1}px`, scale: '0.45', rotate: '-400deg', opacity: 1 },
      ], { duration: FLY, delay: START + i * GAP, easing: 'cubic-bezier(.4,0,.8,.6)' }).finished.then(() => n.remove(), () => n.remove());
      window.setTimeout(() => {
        if (this.battle !== b || this.phase !== 'result') return;
        audio.sfx('hit', { power: heft(q.v.atk), pan: ((x1 / window.innerWidth) * 2 - 1) * 0.7 });
        heart.animate([
          { transform: heart.getAttribute('transform')! + ' translate(0 0)' },
          { transform: heart.getAttribute('transform')! + ` translate(${i % 2 ? -3 : 3} 1)` },
          { transform: heart.getAttribute('transform')! + ' translate(0 0)' },
        ], { duration: 140 });
      }, landAt(i));
    });
    // The crosses wait for the last hit.
    const end = landAt(throwers.length - 1);
    crosses.forEach((c, k) => { c.style.animationDelay = `${end + k * 220}ms`; });
    window.setTimeout(() => { if (this.battle === b && this.phase === 'result') audio.sfx('pen'); }, end);
  }

  /** Plays the round just fought again from the walk-in; the result is already counted. */
  private replay() {
    const b = this.battle;
    if (!b || this.phase !== 'result') return;
    const now = performance.now();
    Object.assign(b, { i: 0, vt: 0, last: now, paused: false, holdUntil: 0, lineup: 0, shakeAt: -1e9, armedAt: now + SKIP_GUARD_MS, impacted: false, fx: [] });
    this.phase = 'battle';
    this.els.result.hidden = true;
    this.logEl.textContent = '';
    this.els.foe.querySelector('.taunt')?.remove();
    this.els.foe.classList.remove('tag', 'peek');
    this.els.mine.classList.remove('tag', 'peek');
    this.draw();
  }

  /**
   * Name the team before its first battle: a word from each list (a suggestion from the
   * seed to start), or a shuffle. Sent with the turn's moves. Closing it stays in the shop.
   */
  private nameTeam() {
    // Like Super Auto Pets: three words offered for each half, not the whole list, and no
    // reroll. The seed's own name is in the offer and picked to start with.
    const OFFER = 3;
    const [a0, b0] = this.run.name ?? seedName(this.run.seed);
    const draw = (count: number, keep: number) => {
      const out = [keep];
      while (out.length < OFFER) {
        const i = Math.floor(Math.random() * count);
        if (!out.includes(i)) out.push(i);
      }
      return out.sort(() => Math.random() - 0.5);
    };
    let chosen: [number, number] = [a0, b0];
    const pickers = [h('div', { className: 'words' }), h('div', { className: 'words' })] as const;
    pickers[0].setAttribute('role', 'group'); pickers[0].setAttribute('aria-label', 'First word');
    pickers[1].setAttribute('role', 'group'); pickers[1].setAttribute('aria-label', 'Second word');
    const preview = h('p', { className: 'name-preview' });
    const show = () => { preview.textContent = nameText(chosen); };
    const fill = (half: 0 | 1, offer: number[]) => {
      const words = half === 0 ? RUN_FIRST : RUN_SECOND;
      pickers[half].replaceChildren(...offer.map((i) => {
        const b = h('button', { type: 'button', className: 'word', textContent: words[i]! });
        b.setAttribute('aria-pressed', String(i === chosen[half]));
        b.onclick = () => {
          chosen[half] = i;
          for (const x of pickers[half].children) x.setAttribute('aria-pressed', String(x === b));
          show();
        };
        return b;
      }));
    };
    fill(0, draw(RUN_FIRST.length, a0));
    fill(1, draw(RUN_SECOND.length, b0));
    show();
    const save = h('button', { type: 'submit', className: 'primary', textContent: 'Fight!' });
    const form = document.createElement('form');
    form.className = 'rename';
    const row = (...kids: HTMLElement[]) => { const r = document.createElement('div'); r.className = 'row'; r.append(...kids); return r; };
    form.append(preview, pickers[0], pickers[1], row(save), h('p', { className: 'small' }, 'It stays for the whole run. Players who meet your line see it on your card.'));
    const d = paperDialog('Name your team', form);
    // Enter fights straight away, as it does from the shop, even with a word just clicked
    // (Space still picks a word from the keyboard).
    save.focus();
    form.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); } });
    form.onsubmit = (e) => {
      e.preventDefault();
      const a: VodAction = { t: 'name', a: chosen[0], b: chosen[1] };
      d.close();
      if (vodApply(this.run, a)) return;
      this.online?.log.push(a);
      this.persist();
      audio.sfx('pen');
      this.fight();
    };
  }

  private continueRun() {
    const was = this.phase;
    this.battle = null;
    this.phase = 'shop';
    this.els.result.hidden = true;
    this.draw();
    if (was !== 'shop') this.slideBoard('enter');
    this.animateShop();
    // The round's gold counts up into the purse, like mana filling.
    if (was !== 'shop' && !this.run.over) this.countGold(0, 200);
  }

  /**
   * The gold counter ticks from `from` to the gold there is now, a step at a time, after
   * `delay` ms; a coin sound on the way up. Shown at once with reduced motion.
   */
  private countGold(from: number, delay = 0) {
    const b = this.els.top.querySelector<HTMLElement>('.stat.gold b');
    const to = this.run.gold;
    if (!b || from === to || reducedMotion()) return;
    const id = ++this.goldCount;
    b.textContent = String(from);
    const steps = Math.abs(to - from);
    const each = Math.max(28, Math.min(70, 420 / steps));
    for (let k = 1; k <= steps; k++) {
      window.setTimeout(() => {
        if (this.goldCount !== id || !b.isConnected) return;
        b.textContent = String(from + Math.sign(to - from) * k);
        if (k === steps) replay(b.parentElement!, to > from ? 'up' : 'down');
      }, delay + k * each);
    }
  }

  private async newRun() {
    // Never from a daily: that would start an ordinary run inside the daily's screen.
    if (this.daily) return;
    if (this.online) {
      if (this.busy) return;
      this.busy = true;
      try {
        const o = await startOnlineRun();
        this.run = this.adopt(o.id, o.run, []);
      } catch (e) {
        if (e instanceof VodApiError && e.update) { update(); return; }
        this.toast(e instanceof Error ? e.message : 'Could not start a run.', 4000);
        return;
      } finally {
        this.busy = false;
      }
    } else this.run = newRun((Math.random() * 2 ** 32) >>> 0);
    this.persist();
    this.continueRun();
  }

  /** A short note: next to `near` when given, else over the divider between the line and the shop. */
  private toast(msg: string, ms = 2200, near: HTMLElement | null = null) {
    const t = this.els.toast;
    t.textContent = msg;
    const sr = this.els.stage.getBoundingClientRect();
    const r = near?.isConnected ? near.getBoundingClientRect() : null;
    if (r && r.width) {
      t.style.left = `${Math.max(8 + t.offsetWidth / 2, Math.min(sr.width - 8 - t.offsetWidth / 2, r.left - sr.left + r.width / 2))}px`;
      t.style.top = `${Math.max(4, r.top - sr.top - t.offsetHeight - 6)}px`;
    } else {
      const shop = this.els.stage.querySelector<HTMLElement>('.vod-shopwrap');
      t.style.left = '50%';
      t.style.top = `${shop && !this.els.board.hidden ? Math.max(4, shop.getBoundingClientRect().top - sr.top - 16) : 8}px`;
    }
    t.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), ms);
  }

  /* ------------------------------------------------------------ pointer: drag, tap, long press */

  private bindPress(el: HTMLElement, src: Src) {
    el.addEventListener('pointerdown', (e) => {
      if (this.phase !== 'shop' || this.run.over || e.button > 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.endPress();
      const p: Press = { src, el, id: e.pointerId, x0: e.clientX, y0: e.clientY, ghost: null, timer: 0, long: false, over: null };
      if (e.pointerType !== 'mouse') {
        p.timer = window.setTimeout(() => { if (!p.ghost) { p.long = true; this.showPop(src, true); } }, LONG_PRESS_MS);
      }
      this.press = p;
      window.addEventListener('pointermove', this.onMove);
      window.addEventListener('pointerup', this.onUp);
      window.addEventListener('pointercancel', this.onCancel);
    });
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !this.press && !this.pick && this.phase === 'shop') this.showPop(src); });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.press && !this.pick) this.hidePop(); });
  }

  /** Each frame while dragging: the ghost leans into the drag and swings back when the pointer stops. */
  private leanGhost(p: Press) {
    const g = p.ghost;
    if (!g || g.hidden || this.press !== p) { p.raf = 0; return; }
    const calm = reducedMotion();
    const target = calm ? 3 : Math.max(-16, Math.min(16, 3 + (p.vx ?? 0) * 0.9));
    p.tilt = (p.tilt ?? 3) + (target - (p.tilt ?? 3)) * 0.25;
    p.vx = (p.vx ?? 0) * 0.8;
    g.style.transform = `translate(${p.gx}px, ${p.gy}px) rotate(${p.tilt.toFixed(2)}deg) scale(${p.k})`;
    p.raf = requestAnimationFrame(() => this.leanGhost(p));
  }

  private onMove = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    if (!p.ghost) {
      if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < DRAG_PX) return;
      clearTimeout(p.timer);
      this.hidePop();
      const r = p.el.getBoundingClientRect();
      const g = p.el.cloneNode(true) as HTMLElement;
      g.classList.add('ghost');
      // A shop note stays a note in flight (its look comes from .vod-shop, which the ghost is outside of).
      if (p.src.k !== 'slot') g.classList.add('offer');
      Object.assign(g.style, { width: `${r.width}px`, height: `${r.height}px` });
      // Inside the game root so it keeps the board's fonts and note colours.
      this.root.append(g);
      p.touch = e.pointerType !== 'mouse';
      p.ghost = g;
      p.el.classList.add('lifted');
      this.dragging = p.src;
      this.pick = null;
      this.draw();
    }
    const under = this.slotAt(e.clientX, e.clientY, p.src);
    // Over Sell or Freeze the ghost shrinks so the button shows; on touch it rides above the finger.
    const onBar = !!under && !under.dataset.drop!.startsWith('slot');
    const k = onBar ? 0.55 : 1;
    const gw = p.ghost.offsetWidth;
    const gh = p.ghost.offsetHeight;
    const lift = p.touch ? gh * k + 24 : gh * k * 0.35;
    p.gx = e.clientX - gw / 2;
    p.gy = e.clientY - lift - (gh - gh * k) / 2;
    p.k = k;
    p.vx = (p.vx ?? 0) * 0.5 + (e.clientX - (p.lx ?? e.clientX)) * 0.5;
    p.lx = e.clientX;
    if (!p.raf) this.leanGhost(p);
    p.ghost.classList.toggle('small', onBar);
    if (under !== p.over) {
      if (p.over) { p.over.classList.remove('hover'); delete p.over.dataset.preview; }
      under?.classList.add('hover');
      if (under?.classList.contains('merge')) under.dataset.preview = this.mergePreview(p.src, Number(under.dataset.drop!.split(':')[1]));
      p.over = under;
      this.previewShift(p.src, under);
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    // Where the finger or mouse lets go decides, not only the last move (some moves never arrive).
    const dragged = !!p.ghost;
    if (p.ghost) p.ghost.hidden = true;
    const over = (dragged ? this.slotAt(e.clientX, e.clientY, p.src) : null) ?? p.over;
    this.endPress();
    if (dragged) {
      const d = over?.dataset.drop;
      if (d) {
        const [k, n] = d.split(':');
        this.drop(p.src, k === 'slot' ? { k: 'slot', i: Number(n) } : (k as 'sell' | 'freeze') === 'sell' ? { k: 'sell' } : { k: 'freeze' });
      } else this.draw();
      return;
    }
    if (p.long) { this.pick = p.src; this.draw(); return; }
    this.tap(p.src, p.src.k === 'slot' ? p.src.i : null);
  };

  private onCancel = () => { this.endPress(); this.draw(); };

  /** What a merge onto slot i would make: "Lv2 5/6". */
  private mergePreview(src: Src, i: number) {
    const to = this.run.team[i];
    if (!to) return '';
    const copies = Math.min(MAX_COPIES, to.copies + (src.k === 'slot' ? this.run.team[src.i]?.copies ?? 1 : 1));
    const st = unitStats({ ...to, copies });
    return `Lv${levelOf(copies)} ${st.atk}/${st.hp}`;
  }

  private endPress() {
    const p = this.press;
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onCancel);
    if (!p) return;
    clearTimeout(p.timer);
    p.ghost?.remove();
    if (p.over) { p.over.classList.remove('hover'); delete p.over.dataset.preview; }
    p.el.classList.remove('lifted');
    this.press = null;
    this.dragging = null;
  }

  /* ------------------------------------------------------------ drawing the board */

  /** Redraws, keeping the keyboard focus on the same thing (a card, a spot, a bar button) when it's rebuilt. */
  private draw() {
    const was = document.activeElement as HTMLElement | null;
    const keep = was && was !== document.body && this.root.contains(was) ? focusKey(was) : null;
    this.drawAll();
    if (keep && !(document.activeElement && this.root.contains(document.activeElement) && document.activeElement !== document.body)) {
      this.root.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true });
    }
  }

  private drawAll() {
    if (this.tipFor && !this.tipFor.isConnected) this.hideTip();
    const run = this.run;
    const { top, stage, board, canvas } = this.els;
    const watching = this.phase !== 'shop' && this.battle;
    audio.music(ERA_TRACKS[topEra(watching ? this.battle!.round : run.round)]!);
    stage.dataset.era = String(topEra(watching ? this.battle!.round : run.round));
    // While the shop slides away it stays in view under the canvas.
    board.hidden = !!watching && !board.classList.contains('leave');
    board.classList.toggle('sent', !watching && !!this.tour && this.tour.sent === run.round && !this.tour.done);
    canvas.hidden = !watching;
    const lined = !!watching && !!this.battle?.lineup;
    this.els.foe.hidden = !watching || lined;
    this.els.mine.hidden = !watching || lined;
    if (!lined && !this.els.lineup.classList.contains('out')) this.els.lineup.hidden = true;

    // Top: the run.
    const shown = this.phase === 'battle' ? this.battle!.before : run;
    // In the battle the shop's gold and "?" are put away; the opponent's name is on its tag and the field.
    top.replaceChildren(
      h('button', { type: 'button', className: 'back', textContent: 'Menu', onclick: () => this.onExit() }),
      ...(this.tour ? this.tourTags() : []),
      ...(this.daily ? [tipped(h('button', { type: 'button', className: 'daily-tag' }, 'Daily'), this.online ? TIPS.daily : `${TIPS.daily} Played signed out, it isn't on the board.`)] : []),
      tipped(h('button', { type: 'button', className: 'round' }, `Round ${watching ? this.battle!.round : run.round}`), TIPS.round),
      ...(watching ? [] : [h('button', { type: 'button', className: 'help', textContent: '?', ariaLabel: 'How to play', title: 'How to play', onclick: () => openCompendium(3) }),
        h('button', { type: 'button', className: 'book', textContent: 'Compendium', title: 'Every emote, item, class and duo (C)', onclick: () => openCompendium() })]),
      ...(this.replayOf ? [h('span', { className: 'replay-tag' }, this.replayOf.label ?? 'Replay')] : [
        stat('lives', 'Lives', `${shown.lives}`, `${shown.lives} of ${VOD_LIVES} lives left`, TIPS.lives),
        this.tour ? stat('wins', 'Wins', `${shown.wins}`, `${shown.wins} wins`, 'Battles won in this tournament.')
          : stat('wins', 'Wins', `${shown.wins}/${VOD_WINS}`, `${shown.wins} of ${VOD_WINS} wins`, TIPS.wins)]),
      ...(watching ? [] : [stat('gold', 'Gold', `${shown.gold}`, `${shown.gold} gold`, TIPS.gold)]),
      // The team's name, once it's been picked before the first battle.
      ...(watching || !run.name ? [] : [h('span', { className: 'team-name' }, runName(run))]),
      h('button', { type: 'button', className: 'sound', textContent: 'Sound', title: 'Sound on or off and the volumes (M mutes)', onclick: () => openSound() }),
    );

    if (!watching) this.drawBoard();
    this.drawBar();
    if (watching) this.sizeCanvas();
    this.drawCoach();
  }

  /** The tournament's tag (it opens the standings) and its clock. */
  private tourTags(): HTMLElement[] {
    const t = this.tour!;
    const left = t.standings.filter((s) => s.out === null && s.place === null).length;
    const tag = h('button', { type: 'button', className: 'daily-tag tour-tag', title: 'Standings', onclick: () => openStandings(t.standings, t.round, t.done) },
      t.done ? 'Tournament over' : `Tournament: ${left} left`);
    t.clock = h('span', { className: 'tour-clock' });
    t.clock.setAttribute('role', 'timer');
    t.clock.title = 'Time left to shop. Your moves are sent for you just before it runs out.';
    window.setTimeout(() => this.drawTourClock());
    return [tag, t.clock];
  }

  /* ------------------------------------------------------------ first-run tips */

  private nextCoach(skip = false, stay = false) {
    if (!stay) this.coach = skip ? COACH.length : this.coach + 1;
    try { localStorage.setItem(COACH_KEY, String(this.coach)); } catch { /* private mode */ }
    this.drawCoach();
  }

  /** Whether a first-run tip is up now (the line's own hint stays away meanwhile). */
  private coachShowing() {
    const step = COACH[this.coach];
    return !!step && this.phase === 'shop' && !this.run.over && this.run.round >= step.round;
  }

  /**
   * The current tip, as a note pointing at what it's about; only in the shop, and not while
   * something is picked up. On a short screen it sits over the bar and rings its target instead.
   */
  private drawCoach() {
    const step = COACH[this.coach];
    const el = this.coachEl;
    this.root.querySelectorAll('.coach-target').forEach((x) => x.classList.remove('coach-target'));
    const target = step && this.coachShowing() && !this.pick && !this.dragging ? this.root.querySelector<HTMLElement>(COACH_TARGET[step.target]) : null;
    if (!step || !target) { el.hidden = true; return; }
    el.replaceChildren(
      h('p', {}, step.text),
      h('div', { className: 'row' },
        h('button', { type: 'button', className: 'skip', textContent: 'Skip tips', onclick: () => this.nextCoach(true) }),
        h('button', { type: 'button', className: 'ok', textContent: step.done ? 'Got it' : 'OK', onclick: () => this.nextCoach() })),
    );
    el.hidden = false;
    el.dataset.step = String(this.coach);
    const short = innerHeight <= 480;
    el.classList.toggle('docked', short);
    if (short) target.classList.add('coach-target');
    // Placed after layout, next to its target and kept on screen.
    requestAnimationFrame(() => {
      if (!target.isConnected || el.hidden) return;
      if (short) {
        // Over the bar, between Roll and End turn, which the tips don't need.
        // On a narrow phone that gap is too small: then just above the bar, wider.
        const bar = this.els.bar.getBoundingClientRect();
        const mid = bar.left + bar.width / 2;
        const kids = [...this.els.bar.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0);
        const from = Math.max(bar.left, ...kids.filter((r) => r.right < mid).map((r) => r.right)) + 8;
        const to = Math.min(bar.right, ...kids.filter((r) => r.left > mid).map((r) => r.left)) - 8;
        const fits = to - from >= 240;
        el.style.maxWidth = fits ? `${to - from}px` : `${Math.min(520, innerWidth - 24)}px`;
        const w = el.offsetWidth;
        const hh = el.offsetHeight;
        el.style.left = `${fits ? from + (to - from - w) / 2 : Math.max(6, mid - w / 2)}px`;
        el.style.top = `${fits ? Math.min(innerHeight - hh - 4, bar.top + bar.height / 2 - hh / 2) : Math.max(4, bar.top - hh - 6)}px`;
        el.classList.remove('below');
        return;
      }
      el.style.maxWidth = '';
      // Tips about the line sit under the whole line, and the shop's under the shop, so the note
      // never covers where it tells you to drop things. The rest go above their target.
      const lineTip = step.target === 'front' || step.target === 'line';
      const r = (lineTip ? this.els.line : target).getBoundingClientRect();
      const w = el.offsetWidth;
      const hh = el.offsetHeight;
      const t = target.getBoundingClientRect();
      const x = Math.max(6, Math.min(innerWidth - w - 6, t.left + t.width / 2 - w / 2));
      const fitsBelow = r.bottom + 12 + hh < innerHeight - 6;
      const fitsAbove = r.top - hh - 12 > this.els.top.getBoundingClientRect().bottom;
      const above = (lineTip || step.target === 'shop') ? !fitsBelow && fitsAbove : fitsAbove;
      el.style.left = `${x}px`;
      el.style.top = `${above ? r.top - hh - 12 : Math.min(innerHeight - hh - 6, r.bottom + 12)}px`;
      el.classList.toggle('below', !above);
    });
  }

  private drawBoard() {
    const { stage } = this.els;
    // Column width: six slots across the board, then smaller until the line and the shop fit.
    const w = stage.clientWidth || 360;
    // Room left after the paper's margin (48 px), the gaps between cards and the stickers sticking out.
    const gap = parseFloat(getComputedStyle(this.els.line).columnGap) || 12;
    this.col = Math.max(48, Math.min(144, Math.floor((w - 48 - 20 - 5 * gap) / 6)));
    for (let k = 0; k < 12; k++) {
      this.fillBoard();
      const [lw, sw] = [stage.querySelector<HTMLElement>('.vod-linewrap')!, stage.querySelector<HTMLElement>('.vod-shopwrap')!];
      if (lw.scrollHeight + sw.scrollHeight <= stage.clientHeight + 1 || this.col <= 48) break;
      this.col = Math.max(48, this.col - 8);
    }
  }

  private fillBoard() {
    const run = this.run;
    const { line, shop, classes, stage } = this.els;
    stage.style.setProperty('--col', `${this.col}px`);
    const moving = this.dragging ?? this.pick;

    // Your line, front on the right.
    const cells: HTMLElement[] = [];
    for (let i = VOD_SLOTS - 1; i >= 0; i--) {
      const u = run.team[i];
      const cell = h('div', { className: 'cell' });
      cell.dataset.drop = `slot:${i}`;
      if (moving) {
        const ok = this.fits(moving, i);
        const merge = ok && !!u && moving.k !== 'item' && (moving.k === 'offer' ? run.shop[moving.i]?.emote : run.team[moving.i]?.emote) === u.emote;
        cell.classList.toggle('ok', ok && !merge);
        cell.classList.toggle('merge', merge);
      }
      if (u) cell.append(this.unitFig(u, { k: 'slot', i }));
      else {
        cell.classList.add('empty');
        cell.addEventListener('pointerdown', (e) => { if (this.pick) { e.stopPropagation(); this.tap(null, i); } });
        // From the keyboard too: pick something in the shop or the line, then Enter on an empty spot.
        // (A child filling the spot, so the FRONT tag's button isn't inside another button.)
        const spot = h('span', { className: 'spot', tabIndex: 0 });
        spot.setAttribute('role', 'button');
        spot.setAttribute('aria-label', `Empty spot ${VOD_SLOTS - i} of ${VOD_SLOTS}${i === 0 ? ', the front' : ''}`);
        spot.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (this.pick) this.tap(null, i); } });
        cell.append(spot);
      }
      if (i === 0) cell.append(tipped(h('button', { type: 'button', className: 'front-tag' }, 'FRONT'), TIPS.front));
      cells.push(cell);
    }
    line.replaceChildren(...cells);
    if (run.team.every((u) => !u) && !moving && !this.coachShowing()) {
      line.append(h('p', { className: 'hint' }, 'Drag an emote from the shop onto your line, or tap it and then a spot. The front, on the right, fights first.'));
    }

    // Classes you have at least one of: counting toward a bonus (outlined), or on (filled, with the bonus).
    // The compendium lists them all.
    classes.replaceChildren(...CLASSES.filter((c) => c.count(run.team) > 0).map((c) => {
      const n = c.count(run.team);
      const tier = c.tiers.filter((t) => n >= t).length;
      const next = c.tiers.find((t) => t > n);
      const el = h('button', { type: 'button', className: `cls${tier ? ' on' : ''}` },
        h('b', {}, c.name), ' ', h('span', { className: 'n' }, next ? `${n}/${next}` : `${n}`),
        ...(tier ? [' ', h('span', { className: 'bonus' }, c.short[tier - 1]!)] : []));
      const have = `${n} ${c.name} ${n === 1 ? 'emote' : 'emotes'} in your line`;
      const goal = next ? `${next} switch on the ${tier ? 'next' : 'first'} bonus.` : 'All bonuses are on.';
      return tipped(el, `${c.name} class: ${have}; ${goal} ${c.text}`);
    }));

    // Shop: each offer keeps its place when another is bought (the hole stays until a roll or
    // the next round), and the item has its own place on the right.
    const key = `${run.seed}:${run.round}`;
    if (key !== this.holesFor) { this.holesFor = key; this.holes = []; }
    const places: HTMLElement[] = [];
    let next = 0;
    for (let place = 0; next < run.shop.length; place++) {
      if (this.holes.includes(place)) { places.push(h('div', { className: 'fig hole' })); continue; }
      const i = next++;
      const o = run.shop[i]!;
      const u: VodUnit = { emote: o.emote, copies: 1, look: o.look, item: null, atk: 0, hp: 0, copy: null };
      const f = this.unitFig(u, { k: 'offer', i });
      f.classList.toggle('frozen', o.frozen);
      f.classList.toggle('poor', run.gold < BUY_COST);
      f.classList.toggle('pair', run.team.some((t) => t?.emote === o.emote && t.copies < MAX_COPIES));
      places.push(f);
    }
    const item = run.item ? this.itemFig(run.item.id) : h('div', { className: 'fig item hole' });
    if (run.item) {
      item.classList.toggle('frozen', run.item.frozen);
      item.classList.toggle('poor', run.gold < ITEM_COST);
    }
    shop.replaceChildren(...places, h('span', { className: 'shop-gap' }), item);
  }

  private drawBar() {
    const run = this.run;
    const bar = this.els.bar;
    if (this.phase !== 'shop') { this.drawBattleBar(); return; }
    if (this.tour && (run.over || this.tour.done)) {
      const t = this.tour;
      bar.replaceChildren(
        h('span', { className: 'zone idle' }),
        h('button', { type: 'button', className: 'big', textContent: 'Standings', onclick: () => openStandings(t.standings, t.round, t.done) }),
        h('button', { type: 'button', className: 'big primary end', textContent: 'Menu', onclick: () => this.onExit() }));
      return;
    }
    // A tournament turn that's sent: the shop is settled until the round is played.
    if (this.tour && this.tour.sent === run.round) {
      const waiting = this.tour.standings.filter((s) => s.out === null && !s.ready && !s.you && !s.away).length;
      bar.replaceChildren(
        h('button', { type: 'button', className: 'big roll', disabled: true }, 'Roll', h('span', { className: 'coin' }, String(ROLL_COST))),
        h('span', { className: 'zone idle' }),
        h('span', { className: 'spacer pickinfo sent-note', role: 'status' }, waiting
          ? `Your turn is in. Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}.`
          : 'Your turn is in. The round starts soon.'),
        h('button', { type: 'button', className: 'big primary end', disabled: true }, 'Sent'));
      return;
    }
    const roll = h('button', { type: 'button', className: 'big roll', disabled: run.gold < ROLL_COST || !!run.over },
      'Roll', h('span', { className: 'coin' }, String(ROLL_COST)));
    roll.onclick = () => { this.pick = null; this.hidePop(); if (this.act({ t: 'roll' })) this.animateShop(); };

    // The middle spot: what you can do with what you hold, and a place to drop it.
    const p = this.dragging ?? this.pick;
    let zone: HTMLElement;
    if (p?.k === 'slot' && run.team[p.i]) {
      zone = h('button', { type: 'button', className: 'big zone sell' }, 'Sell', h('span', { className: 'coin' }, `+${levelOf(run.team[p.i]!.copies)}`));
      zone.dataset.drop = 'sell';
      zone.onclick = () => this.drop(p, { k: 'sell' });
    } else if (p && p.k !== 'slot') {
      const frozen = p.k === 'item' ? run.item?.frozen : run.shop[p.i]?.frozen;
      zone = h('button', { type: 'button', className: 'big zone freeze', textContent: frozen ? 'Unfreeze' : 'Freeze' });
      zone.dataset.drop = 'freeze';
      zone.onclick = () => { this.drop(p, { k: 'freeze' }); this.hidePop(); };
    } else zone = h('span', { className: 'zone idle' });

    // A finished daily can't be played again today: its way on is the boards.
    const end = run.over
      ? this.daily
        ? h('button', { type: 'button', className: 'big primary end', textContent: 'Boards', onclick: () => this.daily!.onBoards() })
        : h('button', { type: 'button', className: 'big primary end', textContent: 'New run', onclick: () => this.newRun() })
      : h('button', { type: 'button', className: 'big primary end', disabled: this.busy, onclick: () => this.fight() }, this.busy ? 'Waiting…' : 'End turn');
    end.title = 'Fight this round (Enter)';
    // Gold left that could still buy something: say so on the button, so a turn isn't wasted by mistake.
    if (!run.over && !this.busy && run.gold >= BUY_COST && (run.shop.length || run.item)) end.append(h('span', { className: 'left' }, `${run.gold} gold left`));
    // Nothing left to spend on: the button glows, like a card game's when no card can be played.
    if (!run.over && !this.busy && run.gold < ROLL_COST && run.team.some(Boolean)) end.classList.add('ready');
    roll.append(h('kbd', {}, 'R'));
    if (!run.over) end.append(h('kbd', {}, 'Enter'));
    bar.replaceChildren(roll, zone, this.pickInfo(), end);
  }

  /** The picked thing in a line: name, attack and health, what it does. A long press shows the whole card. */
  private pickInfo(): HTMLElement {
    const p = this.pick;
    const run = this.run;
    const box = h('span', { className: 'spacer pickinfo' });
    if (!p) return box;
    if (p.k === 'item') {
      if (!run.item) return box;
      box.append(h('b', {}, run.item.id), ' ', h('span', {}, ...numbered(itemDef(run.item.id).text)));
      return box;
    }
    const u = p.k === 'slot' ? run.team[p.i] : run.shop[p.i] && { ...run.shop[p.i]!, copies: 1, item: null, atk: 0, hp: 0, copy: null };
    if (!u) return box;
    const st = unitStats(u);
    box.append(h('b', {}, u.emote), ' ', h('span', { className: 'badge atk' }, String(st.atk)), h('span', { className: 'badge hp' }, String(st.hp)), ' ', h('span', {}, ...numbered(vodDef(u.emote).text)));
    box.title = vodDef(u.emote).text;
    return box;
  }

  /**
   * The bar in the battle: Skip, speed and pause on the left (End turn's spot on the right
   * stays empty, so a second tap there does nothing), the log in the middle. On the result:
   * Feedback on the left, Replay and Continue on the right where End turn was.
   */
  private drawBattleBar() {
    const b = this.battle!;
    const bar = this.els.bar;
    if (this.phase === 'battle') {
      const skip = h('button', { type: 'button', className: 'big skip', textContent: 'Skip', title: 'Skip to the result (Space)', onclick: () => this.skip() });
      const speeds = h('span', { className: 'speeds', role: 'group' });
      speeds.setAttribute('aria-label', 'Battle speed');
      for (const v of [1, 2, 4]) {
        const btn = h('button', { type: 'button', className: `spd${b.speed === v ? ' on' : ''}`, textContent: `${v}\u00d7`, title: `Speed ${v}\u00d7` });
        btn.setAttribute('aria-pressed', String(b.speed === v));
        btn.onclick = () => {
          b.speed = v;
          try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* private mode */ }
          this.drawBar();
        };
        speeds.append(btn);
      }
      const pause = h('button', { type: 'button', className: `pause${b.paused ? ' on' : ''}`, title: b.paused ? 'Go on (P, or tap the field)' : 'Pause (P, or tap the field)' });
      pause.append(b.paused ? playGlyph() : pauseGlyph());
      pause.setAttribute('aria-label', b.paused ? 'Go on' : 'Pause');
      pause.setAttribute('aria-pressed', String(b.paused));
      pause.onclick = () => this.togglePause();
      bar.replaceChildren(skip, speeds, pause, this.logEl);
      return;
    }
    const feedback = h('button', { type: 'button', className: 'link feedback', textContent: 'Feedback',
      onclick: () => openFeedback({ screen: 'vod', round: b.round, online: !!this.online }) });
    const replay = h('button', { type: 'button', className: 'big', textContent: 'Replay', onclick: () => this.replay() });
    if (this.replayOf) {
      bar.replaceChildren(this.logEl, replay, h('button', { type: 'button', className: 'big primary end', textContent: this.replayOf?.label === 'Test battle' ? 'Back to your card' : 'Play Age of Emotes', onclick: () => this.onExit() }));
      return;
    }
    const share = b.share ? [h('button', { type: 'button', className: 'big share', textContent: 'Share', title: 'Copy a link to watch this battle', onclick: () => void this.shareBattle() })] : [];
    const next = this.run.over
      ? [h('button', { type: 'button', className: 'big', textContent: 'Menu', onclick: () => this.onExit() }), ...share, replay,
        this.daily
          ? h('button', { type: 'button', className: 'big primary end', textContent: 'Boards', onclick: () => this.daily!.onBoards() })
          : h('button', { type: 'button', className: 'big primary end', textContent: 'New run', onclick: () => this.newRun() })]
      : [...share, replay, h('button', { type: 'button', className: 'big primary end', textContent: 'Continue', title: 'Back to the shop (Enter)', onclick: () => this.leaveResult() })];
    bar.replaceChildren(feedback, this.logEl, ...next);
  }

  /** An emote in the line or the shop: picture, attack and health, level. */
  private unitFig(u: VodUnit, src: Src) {
    const st = unitStats(u);
    const level = levelOf(u.copies);
    const f = h('div', { className: `fig${u.look ? ` look-${u.look}` : ''}` });
    f.dataset.src = srcKey(src);
    f.tabIndex = 0;
    f.setAttribute('role', 'button');
    f.setAttribute('aria-label', `${u.look ? `${lookDef(u.look).name} ` : ''}${u.emote}, ${AGES[vodDef(u.emote).era]!.name} era, ${st.atk} attack, ${st.hp} health${src.k === 'slot' ? `, level ${level}` : `, ${BUY_COST} gold`}`);
    f.classList.toggle('on', sameSrc(this.pick, src));
    f.classList.toggle('lifted', sameSrc(this.dragging, src));
    if (src.k === 'slot') {
      const next = level === 1 ? 3 : level === 2 ? 6 : MAX_COPIES;
      const from = level === 1 ? 0 : level === 2 ? 3 : MAX_COPIES;
      const pips = h('span', { className: 'xp' });
      for (let k = from; k < next; k++) pips.append(h('i', { className: k < u.copies ? 'full' : '' }));
      f.append(h('span', { className: 'lvl' }, h('b', {}, `Lv${level}`), level < 3 ? pips : ''));
    }
    const picH = Math.round(Math.min(80, this.col * 0.56));
    const pic = h('span', { className: 'pic' }, fitIcon(u.emote, u.look, picH, this.col - 10));
    if (u.item) pic.append(Object.assign(faceRight(emoteIcon(u.item, null, Math.round(picH * 0.42)), u.item, sprite(u.item)), { className: 'held' }));
    // The holiday look is a strip of patterned tape across the top (it counts toward its class).
    // A sheen sweeps across it now and then, like a golden card.
    if (u.look) f.append(h('span', { className: `tape ${u.look}`, title: `${lookDef(u.look).name} look` }), h('span', { className: 'sheen' }));
    // Your own line wears the tape you picked for your card (holiday tape comes first).
    else if (src.k === 'slot' && myCard().tape !== 'none') f.append(h('span', { className: `tape own-${myCard().tape}` }));
    f.append(pic, eraDie(vodDef(u.emote).era),
      h('span', { className: 'stats' }, h('span', { className: 'badge atk' }, String(st.atk)), h('span', { className: 'badge hp' }, String(st.hp))),
      h('span', { className: 'name' }, u.emote));
    this.bindPress(f, src);
    f.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.tap(src, src.k === 'slot' ? src.i : null); } });
    return f;
  }

  private itemFig(id: ItemId) {
    const src: Src = { k: 'item' };
    const f = h('div', { className: 'fig item' });
    f.dataset.src = 'item';
    f.tabIndex = 0;
    f.setAttribute('role', 'button');
    f.setAttribute('aria-label', `${id}, held item, ${ITEM_COST} gold: ${itemDef(id).text}`);
    f.classList.toggle('on', sameSrc(this.pick, src));
    f.classList.toggle('lifted', sameSrc(this.dragging, src));
    const picH = Math.round(Math.min(48, this.col * 0.44));
    f.append(h('span', { className: 'pic' }, fitIcon(id, null, picH, this.col - 10)), eraDie(itemDef(id).era), h('span', { className: 'tag' }, `${ITEM_COST} gold`), h('span', { className: 'name' }, id));
    this.bindPress(f, src);
    f.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.tap(src, null); } });
    return f;
  }

  /* ------------------------------------------------------------ the card */

  private showPop(src: Src, pinned = false) {
    const run = this.run;
    const pop = this.els.pop;
    let body: HTMLElement[] = [];
    if (src.k === 'item') {
      if (!run.item) return;
      body = popItem(run.item.id, ITEM_COST);
    } else {
      const u = src.k === 'slot' ? run.team[src.i] : run.shop[src.i] && { ...run.shop[src.i]!, copies: 1, item: null, atk: 0, hp: 0, copy: null };
      if (!u) return;
      body = popUnit(u, src.k === 'offer', run.round);
    }
    pop.replaceChildren(...body);
    pop.hidden = false;
    pop.classList.toggle('pinned', pinned);
    // Beside the thing, on whichever side has more room, level with it and kept inside the board.
    const el = this.els.stage.querySelector<HTMLElement>(`[data-src="${srcKey(src)}"]`);
    const sr = this.els.stage.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const right = sr.right - r.right;
    const left = r.left - sr.left;
    let x = right >= left ? r.right - sr.left + 10 : r.left - sr.left - pw - 10;
    x = Math.max(6, Math.min(sr.width - pw - 6, x));
    const y = Math.max(6, Math.min(sr.height - ph - 6, r.top - sr.top + r.height / 2 - ph / 2));
    pop.style.left = `${x}px`;
    pop.style.top = `${y}px`;
  }

  /** A note under (or over) the element, kept on screen. Pinned when tapped, so a hover doesn't take it away. */
  private showTip(el: HTMLElement, pinned: boolean) {
    const tip = this.tip;
    tip.textContent = el.dataset.tip ?? '';
    tip.hidden = false;
    this.tipFor = el;
    this.tipPinned = pinned;
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const hh = tip.offsetHeight;
    const x = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 8 + hh < innerHeight;
    tip.style.left = `${x}px`;
    tip.style.top = `${below ? r.bottom + 8 : Math.max(6, r.top - hh - 8)}px`;
  }

  private hideTip() {
    this.tip.hidden = true;
    this.tipFor = null;
    this.tipPinned = false;
  }

  private hidePop() {
    this.els.pop.hidden = true;
  }

  /* ------------------------------------------------------------ feedback */

  /**
   * After an action: what moved travels from where it was (FLIP), a sold card crumples and its
   * gold flies to the counter, merges punch, level-ups get stars, gains float up.
   */
  private animate(before: Snap, a: VodAction, rects: Map<string, DOMRect>, sold?: HTMLElement) {
    const run = this.run;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const at = (key: string) => this.els.stage.querySelector<HTMLElement>(`[data-src="${key}"]`);
    const flew = new Set<number>();
    if (!calm) {
      if (a.t === 'buy' && !before.team[a.slot]) {
        const el = at(`slot:${a.slot}`);
        const from = rects.get(`offer:${a.offer}`);
        const u = run.team[a.slot];
        const era = u ? vodDef(u.emote).era : 0;
        if (el && from && era >= 2) {
          // Later eras make an entrance: lifted high, slammed down, the line shakes.
          const w = (era - 1) / 2;
          const hitAt = slam(el, from, w);
          window.setTimeout(() => {
            audio.sfx(era >= 3 ? 'heavy' : 'hit');
            dust(el, 5 + era * 2);
            if (era >= 3) stars(el);
            this.els.line.animate(
              [0, 1, 2, 3, 4].map((k) => ({ translate: k === 4 ? '0 0' : `${(k % 2 ? -1 : 1) * (2 + 3 * w)}px ${k % 2 ? 1 : -1}px` })),
              { duration: 200 + 100 * w, easing: 'linear' });
          }, hitAt);
          flew.add(a.slot);
        } else if (el && from) { fly(el, from); flew.add(a.slot); }
      }
      if (a.t === 'move') {
        for (const [now, was] of [[a.to, a.from], [a.from, a.to]] as const) {
          const el = at(`slot:${now}`);
          const from = rects.get(`slot:${was}`);
          if (el && from && run.team[now]) { fly(el, from); flew.add(now); }
        }
      }
      if (a.t === 'buyItem') {
        const from = rects.get('item');
        const el = at(`slot:${a.slot}`);
        if (from && el) flyNote(this.root, from, el.getBoundingClientRect(), 'item-fly');
      }
      if (a.t === 'sell') {
        const from = rects.get(`slot:${a.slot}`);
        if (sold && from) crumple(this.root, sold, from);
        const gold = this.els.top.querySelector<HTMLElement>('.stat.gold b');
        if (from && gold) flyNote(this.root, from, gold.getBoundingClientRect(), 'coin-fly', `+${run.gold - before.gold}`);
      }
    }
    run.team.forEach((u, i) => {
      const was = before.team[i];
      const el = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${i}"]`);
      if (!u || !el) return;
      const st = unitStats(u);
      // The picture plays once where a card lands (bought or moved) or merges.
      if (!was || was.emote !== u.emote || u.copies > was.copies) playIcons(el);
      if (!was || (was.emote !== u.emote && a.t !== 'move')) { if (!flew.has(i)) replay(el, 'pop'); return; }
      if (was.emote !== u.emote) return;
      if (u.copies > was.copies) {
        if (levelOf(u.copies) > levelOf(was.copies)) {
          replay(el, 'levelup');
          audio.sfx('levelUp', { step: levelOf(u.copies) - 2 });
          if (!calm) stars(el);
          this.float(el, `Level ${levelOf(u.copies)}!`, 'lvl');
        } else { replay(el, 'merged'); audio.sfx('merge', { step: u.copies - 2 }); }
      }
      const da = st.atk - was.atk;
      const dh = st.hp - was.hp;
      if (da > 0 || dh > 0) this.float(el, `+${Math.max(0, da)}/+${Math.max(0, dh)}`, 'gain');
    });
    if (a.t === 'buyItem') {
      const el = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${a.slot}"]`);
      if (el) { replay(el, 'merged'); playIcons(el); }
    }
    if (run.gold !== before.gold) this.countGold(before.gold, a.t === 'sell' && !calm ? 380 : 0);
  }

  /** A new shop: fresh notes slap down one after another (frozen ones stay put). */
  private animateShop() {
    this.els.shop.querySelectorAll<HTMLElement>('.fig:not(.frozen):not(.hole)').forEach((el, k) => {
      el.style.animationDelay = `${k * 60}ms`;
      replay(el, 'slap');
      playIcons(el);
    });
  }

  private float(el: HTMLElement, text: string, kind: string) {
    const f = h('span', { className: `float ${kind}`, textContent: text });
    el.append(f);
    f.addEventListener('animationend', () => f.remove());
  }

  /* ------------------------------------------------------------ battle canvas */

  private w = 0;
  private hgt = 0;
  private sizeCanvas() {
    const c = this.els.canvas;
    if (c.hidden) return;
    const r = this.els.stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(280, r.width);
    this.hgt = Math.max(160, r.height);
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.hgt * dpr);
    c.style.width = `${this.w}px`;
    c.style.height = `${this.hgt}px`;
    c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const b = this.battle;
    if (!b || this.phase === 'shop') return;
    const now = performance.now();
    const dt = Math.min(100, Math.max(0, now - b.last));
    b.last = now;
    // Battle time runs at the chosen speed, holds while paused and for a moment on each hit.
    if (this.phase === 'result' || (!b.paused && now >= b.holdUntil)) b.vt += dt * b.speed;
    // The lineup holds the lines where they stopped walking until it's over (or tapped away).
    if (b.lineup && this.phase === 'battle') {
      if (b.vt >= INTRO_MS) b.vt = INTRO_MS;
      if (b.paused) b.lineup = Math.max(b.lineup, now + 600);
      else if (now >= b.lineup) this.closeLineup();
    }
    if (this.phase === 'battle') {
      const n = b.res.frames.length;
      if (b.vt >= b.starts[n]!) { this.paint(now); this.endBattle(); return; }
      while (b.i < n - 1 && b.vt >= b.starts[b.i + 1]!) { b.i += 1; this.enterFrame(b.i); }
      // After the walk-in the opponent's card folds down to a name tag.
      if (b.vt >= INTRO_MS && !b.lineup) for (const c of [this.els.foe, this.els.mine]) if (!c.classList.contains('peek')) c.classList.add('tag');
    }
    this.paint(now);
  };

  /** When each frame starts, in battle time at 1×: after the walk-in, one after another. */
  private frameStarts(b: Watching) {
    const out = [INTRO_MS];
    b.res.frames.forEach((_, i) => out.push(out[i]! + this.frameLen(b, i)));
    return out;
  }

  /** How long a frame of the battle shows, at 1×: by what happens in it. */
  private frameLen(b: Watching, i: number) {
    if (b.fold[i]) return 0;
    const f = b.res.frames[i]!;
    const base = f.last ? 900 : f.clash ? 600 : f.actor !== null || isClassNote(f.note) ? 450 : i === 0 ? 200 : f.note ? 400 : 260;
    // A heavy blow takes up to half as long again: a longer wind-up and a longer follow-through.
    const heavy = f.clash || f.actor !== null ? 1 + 0.5 * heft(maxDmg(f)) : 1;
    return base * PACE * heavy * (i === b.finisher ? 2 : 1) + this.leadMs(b, i);
  }

  /** A new stage (start of battle, a new turn) gets its banner before the action. */
  private stageOf(b: Watching, i: number): string | null {
    const frames = b.res.frames;
    const f = frames[i]!;
    if (i === 0 || f.last || b.fold[i]) return null;
    if (f.turn === 0) {
      let k = 1;
      while (k < i && b.fold[k]) k++;
      return k === i ? 'Start of battle' : null;
    }
    return f.turn !== frames[i - 1]!.turn ? `Turn ${f.turn}` : null;
  }

  private leadMs(b: Watching, i: number) {
    return this.stageOf(b, i) ? 380 * PACE : 0;
  }

  /** The frame shown before frame i; frames folded into i show with it. -1 for none. */
  private baseOf(b: Watching, i: number) {
    let p = i - 1;
    while (p >= 0 && b.fold[p]) p--;
    return p;
  }

  /** A frame starts: the log line, sounds, and the knocked out thrown off the page. */
  private enterFrame(i: number) {
    const b = this.battle!;
    b.impacted = false;
    if (b.fold[i]) return;
    const frames = b.res.frames;
    const f = frames[i]!;
    const p = this.baseOf(b, i);
    const prev = p >= 0 ? frames[p]! : null;
    const said = frames.slice(p + 1, i + 1).map((x) => x.note || (x.hits.length ? hitsSentence(x, prev ?? x) : '')).filter(Boolean);
    if (said.length) this.logEl.textContent = said.join(' ');
    if (prev) {
      const here = new Set(f.lines.flat().map((v) => v.id));
      const gone = prev.lines.flat().filter((v) => !here.has(v.id));
      if (gone.length) {
        const L = this.layout(b);
        const at = new Map(this.positions(prev, L).map((q) => [q.v.id, q]));
        const kos = b.kos.get(i) ?? [];
        // A knockout streak climbs: each one by the same emote a step higher.
        const streak = Math.max(0, ...kos.map((k) => k.combo - 1));
        const q0 = at.get(gone[0]!.id);
        audio.sfx('death', { step: streak, pan: q0 ? ((q0.x / this.w) * 2 - 1) * 0.7 : 0 });
        for (const v of gone) {
          const q = at.get(v.id);
          if (!q) continue;
          // How it leaves is its player's pick: thrown off (the X and KO! after), crossed
          // out where it stood, crumpled, rubbed out, deleted like a chat line, or banned.
          const t0 = b.starts[i]!;
          const style = b.looks[q.side].ko;
          const size = Math.max(18, Math.min(L.slotW * 0.42, L.unitH * 0.45));
          const combo = kos.find((k) => k.id === v.id)?.combo ?? 0;
          if (style === 'fly') b.fx.push({ k: 'fly', v, side: q.side, x: q.x, y: q.y, t0 });
          else if (style === 'crumple') b.fx.push({ k: 'crumple', side: q.side, x: q.x, y: q.y, t0, size: L.unitH * 0.42 });
          else if (style === 'erase') b.fx.push({ k: 'erase', v, side: q.side, x: q.x, y: q.y, t0, seed: v.id * 13 + i });
          else if (style === 'deleted' || style === 'banned') b.fx.push({ k: 'label', kind: style, x: q.x, y: q.y, t0, size: L.unitH * 0.9 });
          // The X goes on a crossed-out or thrown one; the others keep only the KO! words.
          b.fx.push({ k: 'x', x: q.x, y: q.y, t0, size: style === 'cross' ? size * 1.4 : size, combo, bare: style !== 'fly' && style !== 'cross' });
        }
      }
    }
    if (f.actor !== null) {
      // An ability goes off: a chime from where it fires, then the throw if it throws.
      const qa = this.positions(f, this.layout(b)).find((q) => q.v.id === f.actor);
      audio.sfx('trigger', { power: heft(maxDmg(f)), pan: qa ? ((qa.x / this.w) * 2 - 1) * 0.7 : 0 });
      if (f.hits.some((x) => x.from === f.actor)) window.setTimeout(() => audio.sfx('throw'), 90);
    }
    // A win leaves the winner's mark by the banner: ink stars thrown around it, or a
    // sticker, an A+, a stamp or confetti.
    const wonBy = f.last ? b.res.winner : null;
    if ((wonBy === 0 || wonBy === 1) && !reducedMotion()) {
      const cy = this.bannerY(this.layout(b));
      const kind = b.looks[wonBy].win;
      const own = wonBy === 0 ? COLORS.me : COLORS.them;
      if (kind === 'stars') {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const v = 0.12 + (k % 3) * 0.05;
          b.fx.push({ k: 'star', x: this.w / 2, y: cy - 14, t0: b.starts[i]!, size: 7 + (k % 4) * 2, vx: Math.cos(a) * v * 1.6, vy: Math.sin(a) * v - 0.05, color: k % 2 ? own : COLORS.gold });
        }
      } else {
        const size = this.w < 700 ? 24 : 32;
        b.fx.push({ k: 'mark', kind, ...this.markAt(b, wonBy, kind), t0: b.starts[i]! + 250, size, color: own });
      }
    }
  }

  /**
   * Sizes for this battle on this canvas: slots by the longest line fighting (3 at least),
   * a gap of more than a slot in the middle, emotes up to about 45% of the height.
   */
  private layout(b: Watching): Layout {
    const { w, hgt } = this;
    const n = b.longest;
    const margin = w < 700 ? 40 : 46;
    const slotW = Math.min(170, (w / 2 - margin) / (n + 0.6));
    const gapHalf = slotW * 0.6;
    const r = Math.round(Math.max(8, Math.min(17, slotW * 0.16, hgt * 0.035)));
    const lab = w < 700 ? 17 : 20;
    const below = 2 * r + 14 + lab + 8;
    const maxGround = hgt - below;
    // A little taller than a slot is wide: neighbours in a long line overlap a bit, front on top.
    const unitH = Math.max(20, Math.min(hgt * 0.45, slotW * (n >= 5 ? 1.15 : 0.95), maxGround - hgt * 0.17));
    const ground = Math.round(Math.min(maxGround, Math.max(hgt * 0.17 + unitH + 10, hgt * 0.52 + unitH * 0.5)));
    return { n, margin, slotW, gapHalf, r, lab, unitH, ground };
  }

  /** Where the banners go: high, clear of the heads where there's room. */
  /** Where a win mark goes: over the winning line, clear of the banner and the result card; confetti over the whole page. */
  private markAt(b: Watching, side: 0 | 1, kind: Looks['win']) {
    const L = this.layout(b);
    if (kind === 'confetti') return { x: this.w / 2, y: this.bannerY(L) };
    const mid = L.gapHalf + (L.n * L.slotW) / 2;
    return { x: this.w / 2 + (side === 0 ? -mid : mid), y: L.ground - L.unitH * 1.45 };
  }

  private bannerY(L: Layout) {
    return Math.max(this.w < 700 ? 40 : 52, Math.min(this.hgt * 0.17, L.ground - L.unitH - 46));
  }

  /** Where each fighter of a frame stands (x, and y of the ground under it): yours left of the middle, front nearest it. */
  private positions(f: { lines: [FighterView[], FighterView[]] }, L: Layout) {
    const out: { v: FighterView; side: 0 | 1; i: number; x: number; y: number }[] = [];
    f.lines.forEach((line, side) => line.forEach((v, i) => {
      const off = L.gapHalf + L.slotW / 2 + i * L.slotW;
      out.push({ v, side: side as 0 | 1, i, x: side === 0 ? this.w / 2 - off : this.w / 2 + off, y: L.ground });
    }));
    return out;
  }

  private paint(now: number) {
    const b = this.battle!;
    const c = this.els.canvas.getContext('2d')!;
    const { w, hgt } = this;
    const L = this.layout(b);
    const { slotW, unitH, ground } = L;
    const frames = b.res.frames;
    const f: Frame = frames[b.i]!;
    const p = this.baseOf(b, b.i);
    const prev = p >= 0 ? frames[p]! : null;
    const settled = this.phase === 'result';
    const intro = !settled && b.vt < INTRO_MS;
    const introT = clamp01(b.vt / INTRO_MS);
    const lead = this.leadMs(b, b.i);
    const len = this.frameLen(b, b.i);
    const el = intro ? 0 : Math.max(0, b.vt - b.starts[b.i]!);
    // t: how far the frame's action is, 0 to 1, after its stage banner.
    const t = settled ? 1 : clamp01((el - lead) / Math.max(1, len - lead));
    const impactAt = f.clash ? 0.42 : f.actor !== null ? 0.45 : 0.25;
    const tm = b.vt;
    const reduced = reducedMotion();

    const pos = this.positions(f, L);
    const byId = new Map(pos.map((q) => [q.v.id, q]));
    const prevPos = prev ? new Map(this.positions(prev, L).map((q) => [q.v.id, q])) : new Map<number, ReturnType<VodScreen['positions']>[number]>();

    // The moment things land: a hit-stop, a shake, ink, damage stickers, the hit sound. Once per frame.
    if (!intro && !settled && !b.impacted && t >= impactAt && (f.hits.length || f.clash)) {
      b.impacted = true;
      if (f.hits.some((x) => x.dmg > 0) || f.clash) {
        // The sound follows the blow: its weight (the finishing blow is as heavy as it gets),
        // where it lands, and the era.
        const hv = b.i === b.finisher ? 1 : heft(maxDmg(f));
        const big = f.hits.reduce((m, x) => (x.dmg > (m?.dmg ?? -1) ? x : m), null as Frame['hits'][number] | null);
        const at = big ? byId.get(big.id) ?? prevPos.get(big.id) : null;
        const pan = at ? ((at.x / w) * 2 - 1) * 0.7 : 0;
        const age = topEra(b.round);
        audio.sfx('hit', { power: hv, pan, age });
        // A heavy blow lands with a deep thud under the hit.
        if (hv >= 0.5) audio.sfx('heavy', { power: (hv - 0.5) * 2, pan });
        b.shakeAt = now;
        b.shakeAmp = 4 + 10 * hv;
        b.shakeMs = 220 + 220 * hv;
        b.holdUntil = now + (HIT_STOP_MS + 160 * hv) / Math.sqrt(b.speed);
      }
      const stacked = new Map<number, number>();
      for (const hit of f.hits) {
        const q = byId.get(hit.id) ?? prevPos.get(hit.id);
        if (!q) continue;
        const from = hit.from !== null ? byId.get(hit.from) ?? prevPos.get(hit.from) : null;
        const dir = from && from.x !== q.x ? Math.sign(from.x - q.x) : q.side === 0 ? 1 : -1;
        const fronts = f.clash && q.i === 0 && from?.i === 0;
        const hv = heft(hit.dmg);
        if (hit.dmg > 0 && !fronts) {
          // The ink is the hitter's pen: their side's pick (an ability with no thrower: the other side's).
          const by: 0 | 1 = from ? from.side : q.side === 0 ? 1 : 0;
          b.fx.push({ k: 'splat', x: q.x + dir * unitH * 0.28, y: ground - unitH * 0.55, t0: b.vt, size: Math.max(9, unitH * 0.2) * (1 + 0.8 * hv), seed: hit.id * 7 + b.i, color: inkColor(b.looks[by].ink, COLORS.ink) });
        }
        // A big hit gets impact lines on whoever took it.
        if (hv >= 0.5 && !fronts) b.fx.push({ k: 'lines', x: q.x, y: ground - unitH * 0.5, t0: b.vt, size: Math.max(36, unitH * (0.6 + 0.5 * hv)) });
        const n = stacked.get(hit.id) ?? 0;
        stacked.set(hit.id, n + 1);
        const size = Math.max(20, L.r * 1.77) * (1 + 0.6 * hv);
        b.fx.push({ k: 'dmg', x: q.x + (n % 2 ? size * 0.7 : 0), y: ground - unitH - size * 0.9 - n * size * 1.1, t0: b.vt, size, text: hit.dmg > 0 ? `\u2212${hit.dmg}` : 'blocked', blocked: hit.dmg <= 0, seed: hit.id + b.i * 13 });
      }
      if (f.clash) b.fx.push({ k: 'lines', x: w / 2, y: ground - unitH * 0.5, t0: b.vt, size: Math.max(44, unitH * 0.95) * (1 + 0.5 * heft(maxDmg(f))) });
    }
    const shakeMs = b.shakeMs ?? 220;
    const shake = reduced ? 0 : now - b.shakeAt < shakeMs ? (1 - (now - b.shakeAt) / shakeMs) * (b.shakeAmp ?? 6) : 0;

    // The paper is the stage's own background; the canvas only draws in ink on top.
    c.save();
    c.clearRect(0, 0, w, hgt);
    if (shake) c.translate(Math.sin(now * 0.09) * shake, Math.cos(now * 0.11) * shake * 0.6);
    // The blow that settles it: the camera leans in on the middle and back out.
    if (!intro && !settled && b.i === b.finisher && !reduced) {
      const z = 1 + 0.14 * Math.sin(Math.PI * clamp01(t));
      c.translate(w / 2, ground - unitH * 0.5);
      c.scale(z, z);
      c.translate(-w / 2, -(ground - unitH * 0.5));
    }
    this.drawField(c, b, L, intro ? easeOut(introT) : 1);
    // A win mark stays while the result is up; everything else goes when its time is over.
    b.fx = b.fx.filter((x) => tm - x.t0 < FX_LIFE[x.k] || (settled && x.k === 'mark'));
    for (const x of b.fx) if (x.k === 'x') xMark(c, x, tm - x.t0);
    for (const x of b.fx) if (x.k === 'label') koLabel(c, x.kind, x.x, x.y, x.size, tm - x.t0, FX_LIFE.label);

    // Who gets knocked back in a clash: the front that took more (or fell).
    const knocked = new Map<number, number>();
    if (f.clash) {
      const [a, z] = [f.lines[0][0], f.lines[1][0]];
      const took = (v: FighterView) => f.hits.filter((x) => x.id === v.id).reduce((n, x) => n + x.dmg, 0);
      if (a && z) {
        const [ta, tz] = [took(a), took(z)];
        if (a.hp <= 0 || ta > tz) knocked.set(a.id, a.hp <= 0 ? 1 : 0.8);
        if (z.hp <= 0 || tz > ta) knocked.set(z.id, z.hp <= 0 ? 1 : 0.8);
        if (!knocked.size && ta) { knocked.set(a.id, 0.35); knocked.set(z.id, 0.35); }
      }
    }

    // Everyone in place: sliding up after a knockout, lunging in a clash, hopping when acting.
    const move = settled ? 1 : easeInOut(clamp01(t / 0.4));
    const winner = f.last ? b.res.winner : undefined;
    // Back to front, so where a long line overlaps the one nearer the middle is on top.
    for (const q of [...pos].sort((m, n) => n.i - m.i)) {
      const from = prevPos.get(q.v.id) ?? q;
      let x = from.x + (q.x - from.x) * move;
      let y = q.y;
      let walking = move < 1 && Math.abs(q.x - from.x) > 1;
      let squash = 0;
      let rot = 0;
      // The walk-in is each player's pick of entrance.
      let enter: { alpha?: number; scale?: number; clip?: { k: number; top: boolean }; strip?: number } | null = null;
      if (intro) {
        const back = q.side === 0 ? -1 : 1;
        const kk = clamp01(introT * 1.15 - q.i * 0.06);
        switch (b.looks[q.side].entrance) {
          case 'drop':
            y = q.y - (1 - bounceOut(kk)) * (q.y + unitH * 1.2);
            break;
          case 'stamp': {
            const k2 = clamp01(kk / 0.7);
            enter = { scale: kk < 0.7 ? 1.8 - 0.8 * easeIn(k2) : 1, alpha: Math.min(1, k2 * 2) };
            if (kk >= 0.7 && kk < 0.85) squash = -0.6 * (1 - (kk - 0.7) / 0.15);
            break;
          }
          case 'drawn':
            enter = { clip: { k: kk, top: false } };
            break;
          case 'print':
            enter = { clip: { k: Math.floor(kk * 10) / 10, top: true } };
            break;
          case 'chat':
            x = q.x + back * (w / 2 + 60) * (1 - easeOut(kk)) * (1 - easeOut(kk));
            enter = { alpha: Math.min(1, kk * 2.5), strip: 1 - kk };
            break;
          default:
            x = q.x + back * (w / 2 + 60) * (1 - easeOut(kk));
            walking = introT < 0.98;
        }
      }
      if (f.clash && q.i === 0 && !intro && !settled) {
        const toward = q.side === 0 ? 1 : -1;
        // Wind up, lunge to the middle, spring back.
        // A heavier blow pulls further back first.
        const wind = 0.25 + 0.2 * heft(maxDmg(f));
        const k = t < 0.25 ? -wind * (t / 0.25) : t < impactAt ? -wind + (1 + wind) * easeIn((t - 0.25) / (impactAt - 0.25)) : 1 - easeOut((t - impactAt) / (1 - impactAt));
        x += toward * k * Math.max(8, Math.abs(w / 2 - q.x) - unitH * 0.45);
        // Squashed into each other on contact.
        squash = t < impactAt * 0.85 ? 0 : t < impactAt ? (t - impactAt * 0.85) / (impactAt * 0.15) : Math.max(0, 1 - (t - impactAt) / 0.16);
        // The one that lost the exchange is knocked back half a slot.
        const kb = knocked.get(q.v.id);
        if (kb && t > impactAt) {
          const u = Math.sin(Math.PI * Math.min(1, ((t - impactAt) / (1 - impactAt)) * 1.15));
          x -= toward * slotW * 0.5 * kb * u;
          rot = -toward * 0.2 * kb * u;
        }
      }
      const acting = f.actor === q.v.id && !intro && !settled;
      if (acting) y -= Math.sin(clamp01(t / 0.5) * Math.PI) * Math.min(18, unitH * 0.15);
      if (winner !== undefined && winner !== null && q.side === winner) {
        const s = el / 1000;
        if (s < 3.2) {
          if (winner === 0) {
            // A win: high hops, squashed on each landing.
            const hop = Math.abs(Math.sin(s * Math.PI * 2.2 + q.i * 0.6));
            y -= hop * Math.min(28, unitH * 0.3);
            if (hop < 0.2) squash = -(0.2 - hop) * 3;
          } else rot = Math.sin(s * Math.PI * 1.6 + q.i) * 0.09; // A loss: they sway, pleased with themselves.
        }
      }
      if (acting) {
        // A highlighter mark under the one whose ability fires, like a card triggering.
        c.save();
        c.globalAlpha = 0.3 + 0.35 * Math.sin(clamp01(t) * Math.PI);
        c.fillStyle = COLORS.glow;
        c.beginPath();
        c.ellipse(x, q.y, unitH * 0.6, unitH * 0.15, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
        if (!reduced) triggerBurst(c, x, y - unitH * 0.5, unitH, t, heft(maxDmg(f)), q.side === 0 ? COLORS.me : COLORS.them);
      }
      const hit = f.hits.find((hh) => hh.id === q.v.id);
      const was = prevPos.get(q.v.id)?.v;
      const pulse = (changed: boolean) => (changed && t > impactAt * 0.8 ? 1 + 0.4 * Math.sin(clamp01((t - impactAt * 0.8) * 4) * Math.PI) : 1);
      c.save();
      if (enter?.strip) {
        // Sent in chat: it arrives on a chat line that fades as it lands.
        c.save();
        c.globalAlpha = enter.strip * 0.5;
        c.fillStyle = COLORS.ink;
        c.fillRect(x - slotW * 0.6, y - unitH * 0.62, slotW * 1.2, unitH * 0.28);
        c.restore();
      }
      if (enter?.scale && enter.scale !== 1) {
        c.translate(x, y - unitH * 0.5);
        c.scale(enter.scale, enter.scale);
        c.translate(-x, -(y - unitH * 0.5));
      }
      if (enter?.clip) {
        // Drawn in from the ground up, or printed from the top down.
        const top = y - unitH * 1.4;
        const span = unitH * 1.4 + L.r * 2 + 8;
        c.beginPath();
        if (enter.clip.top) c.rect(x - slotW, top, slotW * 2, span * enter.clip.k);
        else c.rect(x - slotW, top + span * (1 - enter.clip.k), slotW * 2, span * enter.clip.k);
        c.clip();
      }
      this.drawFighter(c, q.v, x, y, L, q.side, tm, {
        alpha: enter?.alpha,
        flash: !settled && !!hit && hit.dmg > 0 && t >= impactAt && t < impactAt + 0.14,
        acting, walking, squash, rot, calm: reduced,
        // Fighting: an ability firing or the front pair's clash.
        busy: acting || (f.clash && q.i === 0 && !intro && !settled),
        pulse: [pulse(!!was && was.atk !== q.v.atk), pulse(!!was && was.hp !== q.v.hp)],
        // Until the hit lands, show the numbers from before it.
        shown: was && t < impactAt && !settled ? { atk: was.atk, hp: was.hp } : undefined,
      });
      c.restore();
      if (enter?.clip && enter.clip.k > 0 && enter.clip.k < 1 && !enter.clip.top) {
        // The pen at the line being drawn.
        const top = y - unitH * 1.4;
        const span = unitH * 1.4 + L.r * 2 + 8;
        const ey = top + span * (1 - enter.clip.k);
        c.save();
        c.strokeStyle = inkColor(b.looks[q.side].ink, COLORS.ink);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x - unitH * 0.4, ey);
        for (let k = 1; k <= 6; k++) c.lineTo(x - unitH * 0.4 + (unitH * 0.8 * k) / 6, ey + (k % 2 ? -3 : 3));
        c.stroke();
        c.restore();
      }
      // Gains float up in green.
      if (!intro && !settled && was && !hit && t > 0.15) {
        const da = q.v.atk - was.atk;
        const dh = q.v.hp - was.hp;
        if (da > 0 || dh > 0) {
          const ft = clamp01((t - 0.15) / 0.85);
          floatText(c, `+${Math.max(0, da)}/+${Math.max(0, dh)}`, x, y - unitH - 20 - ft * 20, COLORS.me, 1 - ft * 0.5, Math.max(18, unitH * 0.22));
        }
      }
    }

    // The knocked out, thrown off the edge of the page in an arc.
    for (const x of b.fx) {
      if (x.k !== 'fly') continue;
      const k = clamp01((tm - x.t0) / FX_LIFE.fly);
      const back = x.side === 0 ? -1 : 1;
      const dist = x.side === 0 ? x.x + unitH * 1.5 : w - x.x + unitH * 1.5;
      const fx = x.x + back * dist * (easeIn(k) * 0.4 + k * 0.6);
      const fy = x.y - 4 * unitH * 1.3 * k * (1 - k) + k * k * unitH * 0.6;
      this.drawFighter(c, x.v, fx, fy, L, x.side, tm, { rot: back * k * 8, flash: k < 0.18, bare: true, calm: reduced });
    }
    // Crumpled into a ball and rolled off; or rubbed out, leaving crumbs.
    for (const x of b.fx) {
      const age = tm - x.t0;
      if (x.k === 'crumple') crumpleBall(c, x.x, x.y, x.size, clamp01(age / FX_LIFE.crumple), x.side, COLORS.ink, COLORS.card);
      else if (x.k === 'erase') {
        const k = clamp01(age / FX_LIFE.erase);
        if (k < 1) this.drawFighter(c, x.v, x.x + Math.sin(age * 0.06) * 3 * (1 - k), x.y, L, x.side, tm, { alpha: 1 - k, bare: true, calm: true });
        eraserCrumbs(c, x.x, x.y - unitH * 0.4, unitH * 0.8, age, x.seed);
      }
    }

    // Shots in flight: a paper ball or an ink blot with a short trail (Klappa still throws the mascot).
    if (!intro && !settled) {
      const launch = f.clash ? 0.08 : 0.1;
      if (t > launch && t < impactAt) {
        const k = (t - launch) / (impactAt - launch);
        for (const hit of f.hits) {
          if (hit.from === null) continue;
          const src = byId.get(hit.from) ?? prevPos.get(hit.from);
          const dst = byId.get(hit.id) ?? prevPos.get(hit.id);
          if (!src || !dst || (f.clash && src.i === 0)) continue;
          const sx = src.x;
          const sy = src.y - unitH * 0.6;
          const dx = dst.x;
          const dy = dst.y - unitH * 0.5;
          const arc = Math.min(110, Math.abs(dx - sx) * 0.35 + 30);
          const at = (kk: number) => ({ x: sx + (dx - sx) * kk, y: sy + (dy - sy) * kk - Math.sin(kk * Math.PI) * arc });
          const kind = src.v.emote === 'Klappa' ? 'face' : SHOOTERS.has(src.v.emote) || /shoots|fires|SoyPoint/.test(f.note) ? 'blot' : 'ball';
          this.drawProjectile(c, kind, src.v, at, k, Math.max(14, unitH * 0.3), tm, hit.id);
        }
      }
    }

    for (const x of b.fx) {
      const age = tm - x.t0;
      if (x.k === 'splat') splat(c, x, age);
      else if (x.k === 'lines') impactLines(c, x, age);
    }
    for (const x of b.fx) if (x.k === 'dmg') dmgSticker(c, x, tm - x.t0, w);
    for (const x of b.fx) if (x.k === 'star') inkStar(c, x, tm - x.t0);

    // What the ability did, in a word or two on a sticker over whoever did it; the log has the sentence.
    if (!intro && !settled) {
      const a = clamp01(t * 8);
      const k = t < 0.12 ? 0.75 + 0.25 * easeOut(t / 0.12) : 1;
      const size = Math.max(18, Math.min(26, unitH * 0.2));
      for (const s of beatStickers(frames, p, b.i)) {
        let sx: number;
        let top: number;
        if (s.actor !== null) {
          const q = byId.get(s.actor) ?? prevPos.get(s.actor);
          if (!q) continue;
          sx = q.x;
          top = ground - unitH * 1.15 - (q.v.level > 1 || q.v.status ? 26 : 8);
        } else {
          sx = w / 2 + (s.side === 0 ? -1 : 1) * (L.gapHalf + (L.n * slotW) / 2);
          top = ground - unitH * 1.15 - 8;
        }
        sticker(c, s.text, sx, top - size * 0.8, size, a, k, w, s.actor ?? s.side);
      }
    }

    // Banners: the round on the walk-in, then each stage, then the outcome.
    const by = this.bannerY(L);
    const stage = intro ? `Round ${b.round}` : settled ? null : this.stageOf(b, b.i);
    if (stage) banner(c, stage, w / 2, by, intro ? introT : clamp01(el / (lead + 520)), w < 700 ? 36 : 48);
    if (f.last && !intro && !settled) {
      const mood = b.res.winner === 0 ? 'win' : b.res.winner === 1 ? 'loss' : 'draw';
      const text = mood === 'win' ? 'You win!' : mood === 'loss' ? 'They win' : 'Draw';
      const col = mood === 'win' ? COLORS.me : mood === 'loss' ? COLORS.them : COLORS.text;
      banner(c, text, w / 2, by, clamp01(el / len) * 0.78, w < 700 ? 40 : 56, col, mood);
    }
    for (const x of b.fx) {
      if (x.k !== 'mark' || tm < x.t0) continue;
      // Held, not faded, once the result is up (confetti keeps falling until then).
      if (settled && x.kind === 'confetti') continue;
      const age = settled ? Math.min(tm - x.t0, FX_LIFE.mark - 700) : tm - x.t0;
      winMark(c, x.kind, x.x, x.y, x.size, age, FX_LIFE.mark, x.color);
    }
    c.restore();
    // Paused: a sticker at the foot of the page, between the two names.
    if (b.paused && this.phase === 'battle') {
      const size = w < 700 ? 17 : 20;
      sticker(c, 'Paused \u00b7 tap to go on', w / 2, Math.min(hgt - size, ground + 2 * L.r + 14 + L.lab), size, 1, 1, w, 3);
    }
  }

  /** The ground, a highlighter wash under each line (green yours, red theirs), a torn seam and VS between, and who's who at the outer ends. */
  private drawField(c: CanvasRenderingContext2D, b: Watching, L: Layout, alpha: number) {
    const { w, hgt } = this;
    const { ground, r, slotW, gapHalf, n, unitH, lab } = L;
    const outer = gapHalf + n * slotW;
    const bandTop = ground - 4;
    const bandBot = ground + 2 * r + 14;
    const dark = document.documentElement.dataset.theme === 'dark';
    c.save();
    // Each player's half of the page, under everything: the arena they picked.
    c.globalAlpha = alpha;
    drawArena(c, b.looks[0].arena, 0, w / 2, hgt, 0, dark, b.vt);
    drawArena(c, b.looks[1].arena, w / 2, w, hgt, 1, dark, b.vt);
    for (const side of [0, 1] as const) {
      const x0 = side === 0 ? Math.max(L.margin - 4, w / 2 - outer - 8) : w / 2 + gapHalf * 0.3;
      const x1 = side === 0 ? w / 2 - gapHalf * 0.3 : Math.min(w - 6, w / 2 + outer + 8);
      c.globalAlpha = alpha * (dark ? 0.3 : 0.2);
      c.fillStyle = side === 0 ? COLORS.me : COLORS.them;
      highlighter(c, x0, bandTop, x1, bandBot);
    }
    c.globalAlpha = alpha;
    // The ground: a hand-drawn line.
    c.strokeStyle = COLORS.ink;
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.beginPath();
    for (let gx = L.margin; gx <= w - 10; gx += 12) {
      const gy = ground + 3 + Math.sin(gx * 0.05) * 1.2 + Math.sin(gx * 0.013) * 1.5;
      if (gx === L.margin) c.moveTo(gx, gy); else c.lineTo(gx, gy);
    }
    c.stroke();
    // The seam down the middle, torn, broken by a scribbled VS.
    const vs = Math.round(Math.max(22, Math.min(56, gapHalf * 1.1)));
    const vsY = ground - unitH * 0.5;
    c.globalAlpha = alpha * 0.45;
    c.lineWidth = 1.8;
    c.beginPath();
    const seam = (y0: number, y1: number) => {
      for (let y = y0, k = 0; y <= y1; y += 9, k++) {
        const x = w / 2 + (k % 2 ? 3.5 : -3.5) + Math.sin(y * 0.07) * 1.5;
        if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
    };
    seam(Math.max(10, hgt * 0.05), vsY - vs * 0.75);
    seam(vsY + vs * 0.45, bandBot + 6);
    c.stroke();
    c.globalAlpha = alpha * 0.9;
    c.save();
    c.translate(w / 2, vsY);
    c.rotate(-0.1);
    c.font = `${vs}px ${HAND}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = COLORS.ink;
    c.fillText('VS', 0, 0);
    // Gone over twice, like a doodle in the margin.
    c.lineWidth = Math.max(1.5, vs * 0.045);
    c.strokeStyle = COLORS.ink;
    c.strokeText('VS', 1.5, 1);
    c.restore();
    // Who's who, at the outer end of each line.
    c.globalAlpha = alpha;
    c.font = `${lab}px ${HAND}`;
    c.textBaseline = 'alphabetic';
    const ly = bandBot + lab + 2;
    c.fillStyle = COLORS.me;
    c.textAlign = 'left';
    c.fillText(this.replayOf ? fitText(c, this.replayOf.left.runName ?? this.replayOf.left.name, w / 2 - gapHalf - 16) : 'you', Math.max(L.margin, w / 2 - outer), ly);
    c.fillStyle = COLORS.them;
    c.textAlign = 'right';
    c.fillText(fitText(c, b.name, w / 2 - gapHalf - 16), Math.min(w - 10, w / 2 + outer), ly);
    c.restore();
  }

  private drawProjectile(c: CanvasRenderingContext2D, kind: 'face' | 'blot' | 'ball', v: FighterView, at: (k: number) => { x: number; y: number }, k: number, size: number, tm: number, seed: number) {
    const head = at(k);
    c.save();
    // A short trail of ink behind it.
    c.fillStyle = COLORS.ink;
    for (let j = 1; j <= 4; j++) {
      const kk = k - j * 0.06;
      if (kk <= 0) break;
      const q = at(kk);
      c.globalAlpha = 0.45 * (1 - j / 5);
      c.beginPath();
      c.arc(q.x, q.y, Math.max(1.5, size * (kind === 'blot' ? 0.16 : 0.12) * (1 - j * 0.15)), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.translate(head.x, head.y);
    if (kind === 'face') {
      const s = sprite(v.emote, v.look);
      c.rotate(tm / 90);
      if (s?.ready) {
        const ww = size * s.frameW / s.h;
        c.drawImage(s.img, (s.still ?? 0) * s.frameW, 0, s.frameW, s.h, -ww / 2, -size / 2, ww, size);
      }
    } else if (kind === 'blot') {
      // An ink blot, stretched along its flight.
      const ahead = at(Math.min(1, k + 0.02));
      c.rotate(Math.atan2(ahead.y - head.y, ahead.x - head.x));
      c.fillStyle = COLORS.ink;
      c.beginPath();
      c.ellipse(0, 0, size * 0.36, size * 0.22, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(-size * 0.3, size * 0.12, size * 0.08, 0, Math.PI * 2);
      c.arc(-size * 0.42, -size * 0.1, size * 0.05, 0, Math.PI * 2);
      c.fill();
    } else {
      // A crumpled paper ball.
      c.rotate(tm / 120 + seed);
      const rr = size * 0.42;
      c.fillStyle = COLORS.card;
      c.strokeStyle = COLORS.ink;
      c.lineWidth = Math.max(1.5, size * 0.07);
      c.lineJoin = 'round';
      c.beginPath();
      for (let a = 0; a < 9; a++) {
        const ang = (a / 9) * Math.PI * 2;
        const rad = rr * (0.82 + 0.2 * rand(seed * 31 + a));
        if (a === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      c.closePath();
      c.fill();
      c.stroke();
      c.lineWidth = Math.max(1, size * 0.045);
      c.beginPath();
      c.moveTo(-rr * 0.5, -rr * 0.2); c.lineTo(rr * 0.05, rr * 0.1); c.lineTo(rr * 0.35, -rr * 0.35);
      c.moveTo(-rr * 0.1, rr * 0.5); c.lineTo(rr * 0.1, rr * 0.1);
      c.stroke();
    }
    c.restore();
  }

  /** The emote's picture filled with one colour: its outline (grown by `pad`) or a tint. Cached by frame and size. */
  private inkCache = new Map<string, { cv: HTMLCanvasElement; pad: number }>();
  private inked(s: Sprite, fx: number, ww: number, hh: number, color: string, outline: boolean) {
    const W = Math.max(1, Math.round(ww));
    const H = Math.max(1, Math.round(hh));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pad = outline ? Math.max(1.5, Math.min(3, H * 0.028)) : 0;
    const key = `${s.file}|${fx}|${W}|${H}|${color}|${pad}|${dpr}`;
    const got = this.inkCache.get(key);
    if (got) return got;
    if (this.inkCache.size > 400) this.inkCache.clear();
    const P = Math.ceil(pad);
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((W + 2 * P) * dpr);
    cv.height = Math.ceil((H + 2 * P) * dpr);
    const g = cv.getContext('2d')!;
    g.scale(dpr, dpr);
    if (outline) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        g.drawImage(s.img, fx, 0, s.frameW, s.h, P + Math.cos(a) * pad, P + Math.sin(a) * pad, W, H);
      }
    } else g.drawImage(s.img, fx, 0, s.frameW, s.h, P, P, W, H);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, W + 2 * P, H + 2 * P);
    const made = { cv, pad: P };
    this.inkCache.set(key, made);
    return made;
  }

  private drawFighter(c: CanvasRenderingContext2D, v: FighterView, x: number, ground: number, L: Layout, side: 0 | 1, tm: number,
    o: { alpha?: number; flash?: boolean; acting?: boolean; busy?: boolean; calm?: boolean; walking?: boolean; rot?: number; squash?: number; bare?: boolean; pulse?: [number, number]; shown?: { atk: number; hp: number } } = {}) {
    const { unitH, slotW } = L;
    const alpha = o.alpha ?? 1;
    const s = sprite(v.emote, v.look);
    let hh = v.role === 'heavy' ? unitH * 1.15 : unitH;
    // Wide pictures are kept to about one slot, so neighbours don't pile on each other.
    if (s?.ready) { const maxW = slotW * 1.2; if (hh * s.frameW / s.h > maxW) hh = maxW * s.h / s.frameW; }
    c.save();
    c.globalAlpha = alpha;
    if (s?.ready) {
      const ww = hh * s.frameW / s.h;
      c.save();
      c.translate(x, ground);
      if (o.rot) { c.translate(0, -hh / 2); c.rotate(o.rot); c.translate(0, hh / 2); }
      // Squash: pressed sideways on a hit (positive), flattened on a landing (negative).
      const sq = o.squash ?? 0;
      if (sq > 0) c.scale(1 - 0.2 * sq, 1 + 0.1 * sq);
      else if (sq < 0) c.scale(1 - 0.15 * sq, 1 + 0.18 * sq);
      // Yours face right (toward the enemy), theirs left.
      if (mirrorFor(v.emote, side === 1, s)) c.scale(-1, 1);
      // Attacks play the whole strip; strips that also hold a walk loop it while sliding forward;
      // standing, a strip loops slowly (each fighter at its own place in it).
      const walk = WALK_FRAMES[v.emote];
      const fx = o.acting ? frameX(s, tm, v.id)
        : o.walking && walk ? (walk[0] + (Math.floor(tm / 100 + v.id) % (walk[1] - walk[0]))) * s.frameW
          : o.calm ? (s.still ?? 0) * s.frameW : idleFrameX(s, tm, v.id, walk);
      // A little bob while walking.
      const bob = o.walking ? -Math.abs(Math.sin(tm / 90 + v.id)) * hh * 0.06 : 0;
      // destiny.gg's CSS motion: its hover loop while fighting, and for a few emotes all the time.
      const mo = o.calm ? null : cssMotion(v.emote, o.busy ? 'loop' : 'play', tm + v.id * 137);
      if (mo && (o.busy || CSS_IDLE.has(v.emote))) {
        // The matrix is about the top left of the picture's box, in units of its height.
        c.translate(-ww / 2, -hh + bob);
        c.transform(mo.m[0], mo.m[1], mo.m[2], mo.m[3], mo.m[4] * hh, mo.m[5] * hh);
        c.translate(ww / 2, hh - bob);
        c.globalAlpha = alpha * mo.o;
      }
      // An ink outline, so pale emotes show on cream paper and dark ones on black.
      const line = this.inked(s, fx, ww, hh, COLORS.ink, true);
      c.drawImage(line.cv, -ww / 2 - line.pad, -hh + bob - line.pad, ww + 2 * line.pad, hh + 2 * line.pad);
      c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh + bob, ww, hh);
      if (o.flash) {
        // Hit: a red ink tint over the picture (not a white flash, which bleaches it into the paper).
        const tint = this.inked(s, fx, ww, hh, HIT_RED, false);
        c.globalAlpha = alpha * 0.42;
        c.drawImage(tint.cv, -ww / 2, -hh + bob, ww, hh);
      }
      c.restore();
    } else {
      c.fillStyle = side === 0 ? COLORS.me : COLORS.them;
      c.fillRect(x - hh / 3, ground - hh, hh * 0.66, hh);
    }
    if (o.bare) { c.restore(); return; }
    // The held item, in front of it at hand height, facing the same way it does.
    if (v.item && !o.rot) {
      const is = sprite(v.item);
      if (is?.ready) {
        const ih = Math.max(12, unitH * 0.36);
        const iw = ih * is.frameW / is.h;
        const ix = x + (side === 0 ? 1 : -1) * (Math.min(hh, 40) / 2 + iw / 4);
        c.save();
        c.translate(ix, ground - hh * 0.25);
        if (mirrorFor(v.item, side === 1, is)) c.scale(-1, 1);
        const line = this.inked(is, 0, iw, ih, COLORS.ink, true);
        c.drawImage(line.cv, -iw / 2 - line.pad, -ih - line.pad, iw + 2 * line.pad, ih + 2 * line.pad);
        c.drawImage(is.img, 0, 0, is.frameW, is.h, -iw / 2, -ih, iw, ih);
        c.restore();
      }
    }
    // Attack and health under it (they pulse when they change), level and status over it.
    // Attack on an orange starburst, health on a red heart, both outlined in ink: the board's stickers.
    const r = L.r;
    const badge = (bx: number, by: number, text: string, color: string, k: number) => {
      const rr = r * k;
      c.fillStyle = color;
      c.strokeStyle = COLORS.ink;
      c.lineWidth = Math.max(1.5, rr * 0.18);
      c.lineJoin = 'round';
      c.beginPath();
      if (color === COLORS.hp) heartPath(c, bx, by, rr * 1.12);
      else burstPath(c, bx, by, rr * 1.18);
      c.fill();
      c.stroke();
      c.fillStyle = COLORS.num;
      c.font = `800 ${Math.round(rr * 1.15)}px ${NUM}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, bx, by + (color === COLORS.hp ? -rr * 0.08 : 1));
      c.textBaseline = 'alphabetic';
    };
    const shown = o.shown ?? { atk: v.atk, hp: v.hp };
    if (!o.rot) {
      badge(x - r - 2, ground + r + 8, String(shown.atk), COLORS.atk, o.pulse?.[0] ?? 1);
      badge(x + r + 2, ground + r + 8, String(Math.max(0, shown.hp)), COLORS.hp, o.pulse?.[1] ?? 1);
    }
    // Level as on the cards ("Lv2" in the number font), status on a purple sticker.
    let y = ground - hh - 8;
    if (v.level > 1) {
      const fs = Math.max(12, Math.round(r * 0.95));
      tab(c, `Lv${v.level}`, x, y, `800 ${fs}px ${NUM}`, fs, COLORS.card, COLORS.ink);
      y -= fs + 12;
    }
    if (v.status) {
      const fs = unitH < 50 ? 16 : 18;
      tab(c, STATUS_TAG[v.status]!, x, y, `${fs}px ${HAND}`, fs, COLORS.status, COLORS.card);
    }
    c.restore();
  }
}

/* ------------------------------------------------------------ helpers */

function stat(cls: string, label: string, value: string, aria: string, tip: string) {
  const el = h('button', { type: 'button', className: `stat ${cls}` }, h('span', { className: 'label' }, label), ' ', h('b', {}, value));
  // The name starts with what's shown ("Lives 5"), so voice control can say it.
  el.setAttribute('aria-label', `${label} ${value}: ${aria}. ${tip}`);
  el.dataset.tip = tip;
  return el;
}

/** The emote's era as a die in the card's corner, like Super Auto Pets' tiers: one pip for Ancient, four for PRSEK. */
const DIE_PIPS = [[[2, 2]], [[1, 1], [3, 3]], [[1, 1], [2, 2], [3, 3]], [[1, 1], [1, 3], [3, 1], [3, 3]]];
export function eraDie(era: number) {
  const die = h('span', { className: `die era-${era}` });
  die.title = `Era ${era + 1} of ${AGES.length}: ${AGES[era]!.name}`;
  for (const [r, c] of DIE_PIPS[era] ?? []) {
    const pip = h('i', {});
    pip.style.gridArea = `${r} / ${c}`;
    die.append(pip);
  }
  return die;
}

/** Marks an element as explained by a note on tap or hover. */
function tipped<T extends HTMLElement>(el: T, tip: string, label?: string) {
  el.dataset.tip = tip;
  if (label) el.setAttribute('aria-label', label);
  return el;
}

/** Plain-words notes for the parts of the board, shown when you tap or hover them. */
const TIPS = {
  daily: `Today's daily challenge: everyone starts from the same shop and meets the same CPU lines, round by round. One go a day, ranked by wins, then lives left, then fewer rounds. A new one opens at midnight US Eastern time.`,
  round: `Each round you shop, then your line fights someone else's line from the same round. New eras open in the shop on rounds ${ERA_ROUND.join(', ')}.`,
  lives: `Lose a battle and you lose a life. At 0 the run ends. A draw costs nothing.`,
  wins: `Win ${VOD_WINS} battles and the run is a highlight.`,
  gold: `You get ${VOD_GOLD} gold every round, and what you don't spend is gone. An emote costs ${BUY_COST}, an item ${ITEM_COST}, a roll ${ROLL_COST}. Selling an emote gives back 1 gold per level.`,
  front: 'The emote on the right fights first, against the enemy front. When it falls, the next one steps up. Drag emotes to change the order.',
  shop: `Emotes (${BUY_COST} gold) and an item (${ITEM_COST} gold) for sale this round. Drag one onto your line to buy it, or onto the same emote to merge. Freeze one to keep it for next round.`,
};

/** Restart a one-shot CSS animation. */
/** FLIP: the element is drawn where it now is; it travels there from `from`, then lands with a squash. */
function fly(el: HTMLElement, from: DOMRect) {
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const k = from.width / to.width;
  el.animate([
    { translate: `${dx}px ${dy}px`, scale: `${k}` },
    { translate: '0 0', scale: '1.08 0.92', offset: 0.75 },
    { translate: '0 0', scale: '1' },
  ], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
}

/**
 * A heavy card's landing: it rises from the shop, hangs a moment and slams into its spot,
 * squashed on impact. `w` 0 to 1 is how heavy. Returns when it lands, in ms.
 */
function slam(el: HTMLElement, from: DOMRect, w: number) {
  const to = el.getBoundingClientRect();
  if (!to.width) return 0;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const k = from.width / to.width;
  const lift = 40 + 40 * w;
  const big = 1.12 + 0.1 * w;
  const duration = 420 + 160 * w;
  el.animate([
    { translate: `${dx}px ${dy}px`, scale: `${k}`, rotate: '0deg' },
    { translate: `${dx * 0.25}px ${-lift}px`, scale: `${big}`, rotate: '-4deg', offset: 0.55, easing: 'cubic-bezier(.6,0,1,.6)' },
    { translate: '0 0', scale: `${big + 0.06} ${0.8 - 0.06 * w}`, rotate: '0deg', offset: 0.78 },
    { translate: '0 0', scale: '0.97 1.03', offset: 0.9 },
    { translate: '0 0', scale: '1' },
  ], { duration, easing: 'cubic-bezier(.2,.7,.3,1)' });
  return duration * 0.78;
}

/** Puffs of dust kicked out from under a card that landed hard. */
function dust(el: HTMLElement, n: number) {
  for (let k = 0; k < n; k++) {
    const side = k % 2 ? 1 : -1;
    const s = h('span', { className: 'dust' });
    s.style.left = `${50 + side * (20 + (k * 7) % 25)}%`;
    el.append(s);
    s.animate([
      { translate: '0 0', scale: '0.5', opacity: 0.8 },
      { translate: `${side * (30 + (k * 13) % 30)}px ${-8 - (k * 5) % 14}px`, scale: `${1.2 + (k % 3) * 0.3}`, opacity: 0 },
    ], { duration: 520, easing: 'cubic-bezier(.2,.8,.4,1)' }).finished.then(() => s.remove(), () => s.remove());
  }
}

/** A small thing flying from one box to another and gone: a coin to the gold counter, an item note to its holder. */
function flyNote(root: HTMLElement, from: DOMRect, to: DOMRect, cls: string, text = '') {
  const n = h('span', { className: cls, textContent: text });
  root.append(n);
  const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
  const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
  const mid = { x: (x0 + x1) / 2, y: Math.min(y0, y1) - 60 };
  n.animate([
    { translate: `${x0}px ${y0}px`, scale: '1' },
    { translate: `${mid.x}px ${mid.y}px`, scale: '1.2', offset: 0.5 },
    { translate: `${x1}px ${y1}px`, scale: '0.8' },
  ], { duration: 420, easing: 'ease-in-out' }).finished.then(() => n.remove(), () => n.remove());
}

/** A sold card, crumpled and dropped. */
function crumple(root: HTMLElement, card: HTMLElement, at: DOMRect) {
  card.classList.add('crumple');
  card.classList.remove('on', 'lifted');
  Object.assign(card.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` });
  root.append(card);
  card.animate([
    { transform: 'rotate(0) scale(1)', opacity: 1 },
    { transform: 'rotate(-14deg) scale(0.75, 0.6)', opacity: 1, offset: 0.4 },
    { transform: 'translateY(40px) rotate(-40deg) scale(0.2)', opacity: 0 },
  ], { duration: 380, easing: 'ease-in' }).finished.then(() => card.remove(), () => card.remove());
}

/** Ink stars bursting round a card that just levelled up. */
function stars(el: HTMLElement) {
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    const s = h('span', { className: 'star', textContent: '\u2736' });
    el.append(s);
    s.animate([
      { translate: '0 0', scale: '0.4', opacity: 1 },
      { translate: `${Math.cos(a) * 70}px ${Math.sin(a) * 60}px`, scale: '1.3', opacity: 0 },
    ], { duration: 600, easing: 'cubic-bezier(.2,.8,.4,1)' }).finished.then(() => s.remove(), () => s.remove());
  }
}

function replay(el: HTMLElement, cls: string) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

type Snap = { gold: number; team: ({ emote: string; copies: number; atk: number; hp: number } | null)[] };
/** The free slot nearest to i (either side, the front side first on a tie), or -1 when the line is full. */
function nearestFree(team: VodRun['team'], i: number) {
  for (let d = 0; d < team.length; d++) {
    if (i - d >= 0 && !team[i - d]) return i - d;
    if (i + d < team.length && !team[i + d]) return i + d;
  }
  return -1;
}

function snapshot(run: VodRun): Snap {
  return { gold: run.gold, team: run.team.map((u) => (u ? { emote: u.emote, copies: u.copies, ...unitStats(u) } : null)) };
}

/** An ability's text with its trigger in bold, plus what the keywords in it mean. */
export function abilityText(text: string): HTMLElement[] {
  const m = /^([^:]{2,40}):\s*(.*)$/.exec(text);
  const p = h('p', { className: 'ability' });
  if (m) p.append(h('b', {}, `${m[1]}:`), ' ', ...numbered(m[2]!));
  else p.append(...numbered(text));
  const words = KEYWORDS.filter(([re]) => re.test(text));
  if (!words.length) return [p];
  return [p, h('ul', { className: 'gloss' }, ...words.map(([, name, mean]) => h('li', {}, h('b', {}, name), `: ${mean}.`)))];
}

function popUnit(u: VodUnit, offer: boolean, round = 1): HTMLElement[] {
  const d = vodDef(u.emote);
  const st = unitStats(u);
  const level = levelOf(u.copies);
  const tags = [AGES[d.era]!.name, ROLE_NAME[d.role], teamName(d.team), u.look ? lookDef(u.look).name : null].filter(Boolean).join(' · ');
  const out: HTMLElement[] = [
    h('div', { className: 'head' }, fitIcon(u.emote, u.look, 44, 72),
      h('div', {}, h('b', { className: 'title' }, u.emote), h('span', { className: 'tags' }, tags)),
      h('span', { className: 'stats' }, h('span', { className: 'badge atk' }, String(st.atk)), h('span', { className: 'badge hp' }, String(st.hp)))),
    ...abilityText(d.text),
  ];
  if (u.copy) out.push(h('p', { className: 'extra' }, h('b', {}, `Copying ${u.copy}: `), vodDef(u.copy).text));
  if (u.item) out.push(h('p', { className: 'extra' }, h('b', {}, `Holding ${u.item}: `), itemDef(u.item).text));
  const seen = seenDuos();
  for (const d of duosOf(u.emote)) {
    const other = d.a === u.emote ? d.b : d.a;
    out.push(seen.has(duoName(d))
      ? h('p', { className: 'extra' }, h('b', {}, `Duo with ${other}: `), d.text)
      : h('p', { className: 'extra' }, h('b', {}, 'Duo: '), 'stands stronger next to one other emote. Find out which in a battle.'));
  }
  const next = level === 1 ? 3 : level === 2 ? 6 : null;
  // How merging works is said in the first two rounds; after that the shop card is just the emote.
  if (offer && round <= 2) out.push(h('p', { className: 'foot' }, `${BUY_COST} gold. Put it on the same emote to merge: 3 copies make level 2, 6 make level 3.`));
  else if (!offer) out.push(h('p', { className: 'foot' }, next ? `Level ${level}: ${u.copies}/${next} copies to level ${level + 1}. Sells for ${level}.` : `Level 3, the most. Sells for 3.`));
  return out;
}

function popItem(id: ItemId, cost: number): HTMLElement[] {
  return [
    h('div', { className: 'head' }, fitIcon(id, null, 40, 64), h('div', {}, h('b', { className: 'title' }, id), h('span', { className: 'tags' }, 'Held item'))),
    ...abilityText(itemDef(id).text),
    h('p', { className: 'foot' }, `${cost} gold. Give it to an emote in your line; it replaces what that emote held.`),
  ];
}

/**
 * An emote picture at most `maxH` high and `maxW` wide, so wide ones fit, turned to face
 * right: toward the enemy, the way your line faces in battle.
 */
export function fitIcon(emote: string, look: Holiday | null, maxH: number, maxW: number) {
  const s = sprite(emote, look);
  const height = s ? Math.max(12, Math.min(maxH, Math.floor(maxW * s.h / s.frameW))) : maxH;
  return faceRight(emoteIcon(emote, look, height), emote, s);
}

/** A signature as an SVG of our own: only numbers and plain path commands go in. */
/**
 * A player card's insides, for the opponent's, your own and the card editor: picture,
 * name, tags, bio and signature on the background the player picked.
 */
export function fillCard(card: HTMLElement, p: VodProfile) {
  const name = p.url
    ? h('a', { className: 'name', href: p.url, target: '_blank', rel: 'noopener noreferrer', textContent: p.name })
    : h('span', { className: 'name' }, p.name);
  const tags = [p.cpu ? (p.style ? `CPU, ${p.style}` : 'CPU') : 'Player', p.tier, p.team, p.since ? `Since ${p.since}` : null].filter(Boolean).join(' \u00b7 ');
  const pattern = p.bg === 'emote' ? [h('span', { className: 'pattern' }, ...Array.from({ length: 8 }, () => fitIcon(p.photo, null, 26, 30)))] : [];
  card.replaceChildren(
    ...pattern,
    h('span', { className: 'photo' }, fitIcon(p.photo, null, 40, 48)),
    h('div', { className: 'who' }, name, ...(p.runName ? [h('span', { className: 'run-name' }, p.runName)] : []), h('span', { className: 'tags' }, tags)),
    ...(p.bio ? [h('p', { className: 'bio' }, p.bio)] : []),
    ...(p.signature ? [signature(p.signature)] : []),
  );
  for (const c of [...card.classList]) if (c.startsWith('bg-')) card.classList.remove(c);
  card.classList.add(`bg-${p.bg ?? 'plain'}`);
}

function signature(sig: NonNullable<VodProfile['signature']>) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  if (/^[\d. ]+$/.test(sig.viewBox)) svg.setAttribute('viewBox', sig.viewBox);
  svg.setAttribute('class', 'sig');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of sig.paths) {
    if (!/^[MLHVCSQTAZmlhvcsqtaz0-9 .,eE-]+$/.test(d)) continue;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
  }
  return svg;
}

function faceRight(el: HTMLElement, emote: string, s: { file: string } | null) {
  if (mirrorFor(emote, false, s)) el.style.transform = 'scaleX(-1)';
  return el;
}

const DUOS_KEY = 'aoe.duos';
/** The duos this browser has seen go off in a battle (on either side); the card names their partner. */
export function seenDuos(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DUOS_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}
function seeDuos(names: string[]) {
  if (!names.length) return;
  const all = seenDuos();
  for (const n of names) all.add(n);
  try { localStorage.setItem(DUOS_KEY, JSON.stringify([...all])); } catch { /* private mode */ }
}

const COACH_KEY = 'aoe.coach';
/**
 * First-run tips, one at a time, each next to what it's about. A tip with `done` also
 * moves on when you do that; End turn moves the End turn tip on. Kept in the browser.
 */
const COACH: { round: number; target: keyof typeof COACH_TARGET; text: string; done?: (a: VodAction) => boolean }[] = [
  { round: 1, target: 'shop', text: `Drag an emote from the shop onto your line, or tap it and then a spot. Each costs ${BUY_COST} gold.`, done: (a) => a.t === 'buy' },
  { round: 1, target: 'front', text: 'The emote on the right is your front: it fights first. Drag emotes along the line to change the order.', done: (a) => a.t === 'move' || a.t === 'insert' || a.t === 'buy' },
  { round: 1, target: 'roll', text: `Roll for a new shop (${ROLL_COST} gold). Freeze an offer to keep it for next round, or drag one of yours to Sell.`, done: (a) => a.t === 'roll' || a.t === 'freeze' || a.t === 'sell' },
  { round: 1, target: 'end', text: `End turn when you're ready: your line fights another one from the same round. ${VOD_WINS} wins finish the run; ${VOD_LIVES} losses end it.` },
  { round: 2, target: 'line', text: 'Three copies of an emote make level 2, six make level 3. Drop a copy from the shop onto it. Tap anything to see what it does, or hold it for the whole card.', done: (a) => a.t === 'buy' },
];
const COACH_TARGET = {
  shop: '.vod-shop .fig', front: '.vod-line .front-tag', roll: '.vod-bar .roll', end: '.vod-bar .end', line: '.vod-line .fig',
} as const;

function loadCoach() {
  try { return Math.min(COACH.length, Number(localStorage.getItem(COACH_KEY)) || 0); } catch { return COACH.length; }
}

function save(run: VodRun) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(run)); } catch { /* private mode */ }
}

function load(): VodRun | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    // A run saved under other rules (or emotes that have since changed) starts fresh.
    const parsed = VodRunSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function saveDaily(day: string, run: VodRun) {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify({ day, run })); } catch { /* private mode */ }
}

/** The signed-out daily run saved for `day`, or none (another day's, or other rules). */
function loadDaily(day: string): VodRun | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_KEY) ?? 'null') as { day?: string; run?: unknown } | null;
    if (!raw || raw.day !== day) return null;
    const parsed = VodRunSchema.safeParse(raw.run);
    return parsed.success && parsed.data.seed === dailySeed(day) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The signed-out daily for the menu: today's record, if started. */
export function savedDaily(day: string): { round: number; wins: number; lives: number; over: boolean } | null {
  const run = loadDaily(day);
  return run ? { round: run.round, wins: run.wins, lives: run.lives, over: !!run.over } : null;
}

/** A saved run to continue, for the menu. */
export function savedRun(): { round: number; wins: number; lives: number } | null {
  const run = load();
  return run && !run.over ? { round: run.round, wins: run.wins, lives: run.lives } : null;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeIn = (x: number) => x ** 3;
/** Falls and bounces twice before it settles. */
const bounceOut = (x: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

function floatText(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, alpha: number, size: number) {
  c.save();
  c.globalAlpha = Math.max(0, alpha);
  c.font = `800 ${Math.round(size * 1.1)}px ${NUM}`;
  c.textAlign = 'center';
  c.lineWidth = 5;
  c.lineJoin = 'round';
  c.strokeStyle = COLORS.paper;
  c.strokeText(text, x, y);
  c.fillStyle = color;
  c.fillText(text, x, y);
  c.restore();
}

/** The speed battles last played at, so 2× stays 2×. */
function savedSpeed() {
  try { const v = Number(localStorage.getItem(SPEED_KEY)); return v === 2 || v === 4 ? v : 1; } catch { return 1; }
}

/**
 * Who falls in which frame, who knocked them out (from the hit that took them, in
 * that frame or the one before), and the frame of the last knock-out before the end:
 * the one that settles the battle.
 */
function knockouts(res: BattleResult) {
  const kos = new Map<number, { id: number; combo: number }[]>();
  const kills = new Map<number, number>();
  let finisher = -1;
  res.frames.forEach((f, i) => {
    if (i === 0) return;
    const here = new Set(f.lines.flat().map((v) => v.id));
    const gone = res.frames[i - 1]!.lines.flat().filter((v) => !here.has(v.id));
    if (!gone.length) return;
    finisher = i;
    kos.set(i, gone.map((v) => {
      const hit = f.hits.find((x) => x.id === v.id) ?? res.frames[i - 1]!.hits.find((x) => x.id === v.id);
      const by = hit?.from ?? null;
      const combo = by === null ? 0 : (kills.get(by) ?? 0) + 1;
      if (by !== null) kills.set(by, combo);
      return { id: v.id, combo };
    }));
  });
  return { kos, finisher };
}

/** A ten-point starburst around (x, y), r to its tips, as the current path. */
function burstPath(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (let k = 0; k < 20; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 10;
    const rr = k % 2 ? r * 0.7 : r;
    if (k === 0) c.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    else c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  c.closePath();
}

/** A heart around (x, y), about 2r wide, as the current path. */
function heartPath(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.moveTo(x, y + r * 0.9);
  c.bezierCurveTo(x - r * 1.3, y + r * 0.1, x - r * 1.05, y - r * 1.05, x - r * 0.45, y - r * 0.95);
  c.bezierCurveTo(x - r * 0.15, y - r * 0.9, x, y - r * 0.65, x, y - r * 0.45);
  c.bezierCurveTo(x, y - r * 0.65, x + r * 0.15, y - r * 0.9, x + r * 0.45, y - r * 0.95);
  c.bezierCurveTo(x + r * 1.05, y - r * 1.05, x + r * 1.3, y + r * 0.1, x, y + r * 0.9);
  c.closePath();
}

/* ------------------------------------------------------------ battle drawing helpers */

/** Sizes of the battle field for one battle on one canvas (VodScreen.layout). */
type Layout = { n: number; margin: number; slotW: number; gapHalf: number; r: number; lab: number; unitH: number; ground: number };
/** How long each kind of battle effect lasts, in battle time. */
const FX_LIFE: Record<Fx['k'], number> = { lines: 300, splat: 520, dmg: 750, fly: 650, x: 2000, star: 900, crumple: 900, erase: 800, label: 2000, mark: 2800 };
/** Red ink for hits: the tint on a struck emote and the damage sticker. */
const HIT_RED = '#e0312a';
/** Emotes that shoot: their shots are ink blots, everyone else's paper balls. */
const SHOOTERS = new Set(['YEEHAW', 'PARDNER', 'monkaGun', 'BLICKY']);

const isClassNote = (note: string) => /^(Your|Their) classes: /.test(note);
/** A number from 0 to 1 that is always the same for the same seed. */
function rand(n: number) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** A sentence for a frame that has hits but no words of its own (a clash), for the log. */
/** What a frame's hits were, in words; the first three unless `all`. */
function hitsSentence(f: Frame, prev: Frame, all = false): string {
  const who = new Map<number, string>();
  for (const fr of [prev, f]) fr.lines.forEach((l, side) => l.forEach((v) => who.set(v.id, `${side === 0 ? 'your' : 'their'} ${v.emote}`)));
  const name = (id: number | null) => (id === null ? 'something' : who.get(id) ?? 'someone');
  const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const shown = all ? f.hits : f.hits.slice(0, 3);
  const parts = shown.map((x) => (x.from === null ? `${name(x.id)} takes ${x.dmg}`
    : x.dmg > 0 ? `${name(x.from)} hits ${name(x.id)} for ${x.dmg}` : `${name(x.id)} blocks ${name(x.from)}`));
  return up(`${parts.join(', ')}${f.hits.length > shown.length ? `, and ${f.hits.length - shown.length} more` : ''}.`);
}

/** The biggest single hit in a frame. */
function maxDmg(f: Frame) {
  return f.hits.reduce((m, x) => Math.max(m, x.dmg), 0);
}

function gainText(a: number, hp: number) {
  return a > 0 && hp > 0 ? `+${a}/+${hp}` : a > 0 ? `+${a} attack` : `+${hp} health`;
}

/**
 * Things to fiddle with on the shop page while thinking, like the toys in the corners of
 * a Hearthstone board: a die to roll and a ballpoint to click. They do nothing to the
 * game, so they're left out of the keyboard order and hidden from screen readers.
 */
/** The volumes, from the shop or a battle. One set of controls, made once and reused. */
let soundPanel: HTMLElement | null = null;
export function openSound() {
  soundPanel ??= audioControls();
  paperDialog('Sound', soundPanel).classList.add('sound-dialog');
}

/** The die (or your earned toy) and the pen on the shop page; the card editor shows them too. */
export function deskToys(pick: Card['toy'] = myCard().toy) {
  // Pips on a 3x3 grid, drawn in an SVG so they sit exactly where a die has them.
  const PIPS = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '36');
  svg.innerHTML = '<rect class="face" x="1.5" y="1.5" width="33" height="33" rx="7"/>';
  const pips = Array.from({ length: 9 }, (_, k) => {
    const c = document.createElementNS(SVG, 'circle');
    c.setAttribute('cx', String(9.5 + (k % 3) * 8.5));
    c.setAttribute('cy', String(9.5 + Math.floor(k / 3) * 8.5));
    c.setAttribute('r', '3');
    svg.append(c);
    return c;
  });
  let shown = 5;
  const face = (n: number) => {
    shown = n;
    pips.forEach((c, k) => c.classList.toggle('on', PIPS[n - 1]!.includes(k)));
  };
  face(5);
  const cube = h('span', { className: 'cube' });
  cube.append(svg);
  const die = h('button', { type: 'button', className: 'toy toy-die', tabIndex: -1 }, h('span', { className: 'ground' }), cube);
  // A new face each time, never the one it shows now, so a roll always reads as one.
  const another = () => { let n = shown; while (n === shown) n = 1 + Math.floor(Math.random() * 6); return n; };
  let rolling = false;
  die.addEventListener('click', () => {
    if (rolling) return;
    audio.sfx('dice', { pan: 0.6 });
    if (reducedMotion()) { face(another()); return; }
    rolling = true;
    replay(die, 'tumble');
    // Faces flip while it is in the air and the last one shows as it lands.
    const flips = [90, 180, 270];
    for (const t of flips) window.setTimeout(() => face(another()), t);
    window.setTimeout(() => { face(another()); }, 380);
    die.addEventListener('animationend', () => { rolling = false; }, { once: true });
  });
  // The die is the toy everyone starts with; the others are earned (your card's Desk toy).
  const toy = pick === 'die' ? die : otherToy(pick);
  const pen = h('button', { type: 'button', className: 'toy toy-pen', tabIndex: -1 });
  pen.innerHTML = `<svg viewBox="0 0 120 24" width="120" height="24" aria-hidden="true">
    <path class="tip" d="M3 12 L14 9 L14 15 Z"/><rect class="grip" x="14" y="7" width="22" height="10" rx="2"/>
    <rect class="body" x="35" y="6" width="70" height="12" rx="4"/><rect class="clip" x="62" y="2" width="38" height="4" rx="2"/>
    <rect class="button" x="104" y="8" width="12" height="8" rx="2"/></svg>`;
  let clicks: number[] = [];
  pen.addEventListener('click', () => {
    pen.classList.toggle('out');
    audio.sfx('penClick', { pan: 0.7 });
    // Clicked over and over: it spins once in the fingers.
    const now = performance.now();
    clicks = [...clicks.filter((t) => now - t < 1500), now];
    if (clicks.length >= 6 && !reducedMotion()) { clicks = []; replay(pen, 'spin'); }
  });
  const toys = h('div', { className: 'vod-toys' }, toy, pen);
  toys.setAttribute('aria-hidden', 'true');
  return toys;
}

/** A desk toy other than the die: a rubber duck to squeeze, a mug to tap, a stapler to snap. */
function otherToy(kind: 'duck' | 'mug' | 'stapler') {
  const b = h('button', { type: 'button', className: `toy toy-${kind}`, tabIndex: -1 });
  b.innerHTML = kind === 'duck'
    ? `<svg viewBox="0 0 48 40" width="48" height="40" aria-hidden="true"><ellipse class="body" cx="22" cy="27" rx="18" ry="11"/><circle class="body" cx="31" cy="13" r="9"/>
      <path class="beak" d="M39 12 L47 15 L39 18 Z"/><circle class="eye" cx="33" cy="11" r="1.8"/><path class="wing" d="M12 25 Q20 19 26 27"/></svg>`
    : kind === 'mug'
      ? `<svg viewBox="0 0 44 46" width="44" height="46" aria-hidden="true"><path class="steam" d="M15 10 Q11 6 15 2 M23 11 Q19 6 23 1"/>
        <path class="cup" d="M6 14 H32 V38 Q32 44 26 44 H12 Q6 44 6 38 Z"/><path class="handle" d="M32 20 Q42 20 42 28 Q42 35 32 35"/><path class="coffee" d="M8 17 H30"/></svg>`
      : `<svg viewBox="0 0 70 30" width="70" height="30" aria-hidden="true"><rect class="base" x="2" y="20" width="64" height="8" rx="3"/>
        <g class="top"><rect class="arm" x="4" y="9" width="60" height="9" rx="4"/></g><circle class="hinge" cx="60" cy="19" r="3"/></svg>`;
  b.addEventListener('click', () => {
    audio.sfx(kind === 'duck' ? 'squeak' : kind === 'mug' ? 'clink' : 'staple', { pan: 0.6 });
    if (!reducedMotion()) replay(b, 'poke');
  });
  return b;
}

/**
 * An ability going off, like a card triggering: an ink ring snaps out from the emote and
 * short pen strokes fly off it, wider for a bigger effect. Over in the first third of the beat.
 */
function triggerBurst(c: CanvasRenderingContext2D, x: number, y: number, unitH: number, t: number, hv: number, color: string) {
  const k = clamp01(t / (0.3 + 0.1 * hv));
  if (k >= 1) return;
  const e = easeOut(k);
  const r = unitH * (0.45 + (0.5 + 0.3 * hv) * e);
  c.save();
  c.globalAlpha = (1 - k) * 0.9;
  c.strokeStyle = color;
  c.lineCap = 'round';
  c.lineWidth = Math.max(3, unitH * (0.045 + 0.02 * hv)) * (1 - 0.6 * k);
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.stroke();
  const n = 8;
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2 + 0.3;
    const r0 = r * 1.08;
    const len = unitH * (0.12 + 0.1 * hv) * (1 - k);
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    c.lineTo(x + Math.cos(a) * (r0 + len), y + Math.sin(a) * (r0 + len));
    c.stroke();
  }
  c.restore();
}

/** An ability's frame in a word or two ("Throws 4", "+2 health"), for the sticker over whoever did it. */
function keyword(f: Frame, prev: Frame | null): string | null {
  const note = f.note;
  const mine = f.hits.filter((x) => x.from === f.actor);
  const total = mine.reduce((n, x) => n + Math.max(0, x.dmg), 0);
  let m: RegExpExecArray | null;
  if ((m = /throws (\d+) mascots/.exec(note))) return `Throws ${m[1]}`;
  if (/\bbans\b/.test(note)) return 'Banned!';
  if (/runs to the back/.test(note)) return 'Runs!';
  if (/\bmuted\b/.test(note)) return 'Mute!';
  if (/asking questions/.test(note)) return "JAQ'd!";
  if (/\bsus\b/.test(note)) return 'Sus!';
  if (/\bskips\b/.test(note)) return 'Skip!';
  if ((m = /[\u2212-](\d+) attack/.exec(note))) return `\u2212${m[1]} attack`;
  if (/\bpulls\b/.test(note)) return total ? `Pulls, ${total}` : 'Pulls';
  if (/\bcopies\b/.test(note)) return 'Copies';
  if (mine.length) {
    const verb = /throws/.test(note) ? 'Throws' : /shoots|fires|SoyPoint/.test(note) ? 'Shoots' : 'Hits';
    if (!total) return 'Blocked';
    const each = mine[0]!.dmg;
    if (mine.length > 2 && mine.every((x) => x.dmg === each)) return `${verb} ${each} \u00d7${mine.length}`;
    return `${verb} ${total}`;
  }
  if (prev) {
    const was = new Map(prev.lines.flat().map((v) => [v.id, v]));
    const gains: [number, number][] = [];
    for (const v of f.lines.flat()) {
      const p = was.get(v.id);
      if (p && (v.atk > p.atk || v.hp > p.hp)) gains.push([Math.max(0, v.atk - p.atk), Math.max(0, v.hp - p.hp)]);
    }
    if (gains.length) {
      const [a, hp] = gains[0]!;
      const same = gains.every(([x, y]) => x === a && y === hp);
      if (!same) return 'Buffs';
      return gains.length > 1 ? `${gainText(a, hp)} \u00d7${gains.length}` : gainText(a, hp);
    }
  }
  // Otherwise the note itself, without the emote's name, in a few words.
  const self = f.lines.flat().find((v) => v.id === f.actor)?.emote;
  // Notes name the side first ("Your PARDNER shoots…"): the sticker sits on the emote, so neither is needed.
  let rest = note.replace(/^(Your|Their) /, '');
  if (self && rest.startsWith(self)) rest = rest.slice(self.length).replace(/^('s)?[:!]?\s*/, '');
  rest = rest.replace(/[.!]+$/, '');
  if (!rest) return null;
  const words = rest.split(' ');
  return (words.length > 3 ? `${words.slice(0, 3).join(' ')}\u2026` : rest).replace(/^./, (ch) => ch.toUpperCase());
}

/** The stickers for one beat (frame i and those folded into it): an ability's keyword, or the classes each line switched on. */
function beatStickers(frames: Frame[], p: number, i: number) {
  const out: { text: string; actor: number | null; side: 0 | 1 }[] = [];
  for (let k = p + 1; k <= i; k++) {
    const f = frames[k]!;
    const cls = /^(Your|Their) classes: (.*)\.$/.exec(f.note);
    if (cls) {
      out.push({ text: cls[2]!.replace(/ \(duo\)/g, ' duo').split(', ').join(' \u00b7 '), actor: null, side: cls[1] === 'Your' ? 0 : 1 });
      continue;
    }
    if (f.actor === null) continue;
    const text = keyword(f, k > 0 ? frames[k - 1]! : null);
    if (text) out.push({ text, actor: f.actor, side: 0 });
  }
  return out;
}

/** A taunt kept to one short line. */
function shortLine(s: string, max = 34) {
  if (s.length <= max) return s;
  const first = /^[^.!?]{6,}[.!?]/.exec(s)?.[0];
  if (first && first.length <= max) return first;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(10, cut.lastIndexOf(' ')))}\u2026`;
}

/** Text cut to fit a width, ending in an ellipsis. */
function fitText(c: CanvasRenderingContext2D, text: string, maxW: number) {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}\u2026`).width > maxW) t = t.slice(0, -1);
  return `${t}\u2026`;
}

/** A highlighter wash: two marker passes with slanted ends, as the current fill. */
function highlighter(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  c.beginPath();
  c.moveTo(x0 + 5, y0 + 1);
  c.lineTo(x1, y0 - 1);
  c.lineTo(x1 - 7, y1 + 1);
  c.lineTo(x0, y1);
  c.closePath();
  c.fill();
  c.beginPath();
  c.moveTo(x0 + 12, y0 + (y1 - y0) * 0.35);
  c.lineTo(x1 - 6, y0 + (y1 - y0) * 0.3);
  c.lineTo(x1 - 2, y1 - 3);
  c.lineTo(x0 + 4, y1 - 2);
  c.closePath();
  c.fill();
}

/** A word or two on a sticker: card, ink outline, number font. Centred on x, its middle at y, kept on the canvas. */
function sticker(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, alpha: number, k: number, w: number, seed: number) {
  if (alpha <= 0) return;
  c.save();
  c.font = `800 ${Math.round(size)}px ${NUM}`;
  const pw = c.measureText(text).width + size * 0.9;
  const ph = size * 1.45;
  const cx = Math.max(pw / 2 + 6, Math.min(w - pw / 2 - 6, x));
  const cy = Math.max(ph / 2 + 4, y);
  c.globalAlpha = alpha;
  c.translate(cx, cy);
  c.rotate((rand(seed) - 0.5) * 0.12);
  c.scale(k, k);
  c.lineJoin = 'round';
  // A hard offset shadow, like the cards'.
  c.fillStyle = COLORS.ink;
  c.globalAlpha = alpha * 0.18;
  c.beginPath();
  c.roundRect(-pw / 2 + 2, -ph / 2 + 3, pw, ph, [8, 5, 9, 6]);
  c.fill();
  c.globalAlpha = alpha;
  c.fillStyle = COLORS.card;
  c.strokeStyle = COLORS.ink;
  c.lineWidth = 2.5;
  c.beginPath();
  c.roundRect(-pw / 2, -ph / 2, pw, ph, [8, 5, 9, 6]);
  c.fill();
  c.stroke();
  c.fillStyle = COLORS.ink;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 0, size * 0.05);
  c.restore();
}

/** A small label over a fighter, its bottom edge at y: the level as on the cards, or a status. */
function tab(c: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, fs: number, fill: string, ink: string) {
  c.save();
  c.font = font;
  const pw = c.measureText(text).width + 10;
  const ph = fs + 6;
  c.fillStyle = fill;
  c.strokeStyle = COLORS.ink;
  c.lineWidth = 1.8;
  c.beginPath();
  c.roundRect(x - pw / 2, y - ph, pw, ph, [5, 3, 6, 4]);
  c.fill();
  c.stroke();
  c.fillStyle = ink;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x, y - ph / 2 + 1);
  c.restore();
}

/** An ink splat where a shot lands: a blob and a few drops. */
function splat(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'splat' }>, age: number) {
  const a = age < 260 ? 0.9 : 0.9 * (1 - (age - 260) / (FX_LIFE.splat - 260));
  if (a <= 0) return;
  const k = age < 60 ? 0.4 + 0.6 * (age / 60) : 1;
  c.save();
  c.globalAlpha = a;
  c.fillStyle = s.color;
  c.translate(s.x, s.y);
  c.scale(k, k);
  c.beginPath();
  const n = 11;
  for (let j = 0; j < n; j++) {
    const ang = (j / n) * Math.PI * 2;
    const rr = s.size * (0.65 + 0.5 * rand(s.seed * 17 + j));
    if (j === 0) c.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else c.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  c.closePath();
  c.fill();
  for (let d = 0; d < 5; d++) {
    const ang = rand(s.seed * 5 + d) * Math.PI * 2;
    const dist = s.size * (1.15 + 0.6 * rand(s.seed * 3 + d));
    c.beginPath();
    c.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, s.size * (0.1 + 0.1 * rand(s.seed + d * 7)), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Comic impact lines in marker weight where the fronts meet. */
function impactLines(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'lines' }>, age: number) {
  const u = clamp01(age / FX_LIFE.lines);
  c.save();
  c.globalAlpha = 1 - u * u;
  c.strokeStyle = COLORS.ink;
  c.lineCap = 'round';
  c.lineWidth = Math.max(2.5, 4.5 * (1 - u * 0.5));
  c.beginPath();
  for (let j = 0; j < 12; j++) {
    const ang = (j / 12) * Math.PI * 2 + 0.13;
    const r0 = s.size * (0.32 + 0.25 * u);
    const r1 = s.size * (0.62 + 0.35 * u) * (j % 2 ? 0.78 : 1);
    c.moveTo(s.x + Math.cos(ang) * r0, s.y + Math.sin(ang) * r0 * 0.85);
    c.lineTo(s.x + Math.cos(ang) * r1, s.y + Math.sin(ang) * r1 * 0.85);
  }
  c.stroke();
  c.restore();
}

/** Damage on a torn red starburst in the number font: pops on, holds, then drifts up and fades. */
function dmgSticker(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'dmg' }>, age: number, w: number) {
  const hold = 300;
  const u = age < hold ? 0 : (age - hold) / (FX_LIFE.dmg - hold);
  const a = 1 - u * u;
  if (a <= 0) return;
  const k = age < 60 ? 0.6 + 0.55 * (age / 60) : age < 120 ? 1.15 - 0.15 * ((age - 60) / 60) : 1;
  c.save();
  c.globalAlpha = a;
  c.translate(Math.max(s.size + 4, Math.min(w - s.size - 4, s.x)), Math.max(s.size + 4, s.y - u * 26));
  c.rotate((rand(s.seed) - 0.5) * 0.4);
  c.scale(k, k);
  c.lineJoin = 'round';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (s.blocked) {
    c.font = `800 ${Math.round(Math.max(16, s.size * 0.6))}px ${NUM}`;
    const pw = c.measureText(s.text).width + 14;
    c.fillStyle = COLORS.card;
    c.strokeStyle = COLORS.blue;
    c.lineWidth = 2.5;
    c.beginPath();
    c.roundRect(-pw / 2, -s.size * 0.45, pw, s.size * 0.9, 6);
    c.fill();
    c.stroke();
    c.fillStyle = COLORS.blue;
    c.fillText(s.text, 0, 1);
  } else {
    c.beginPath();
    const n = 14;
    for (let j = 0; j < n * 2; j++) {
      const ang = -Math.PI / 2 + (j * Math.PI) / n;
      const rr = s.size * (j % 2 ? 0.68 + 0.1 * rand(s.seed * 7 + j) : 0.92 + 0.16 * rand(s.seed * 11 + j));
      if (j === 0) c.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else c.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    c.closePath();
    c.fillStyle = HIT_RED;
    c.strokeStyle = COLORS.ink;
    c.lineWidth = 2.5;
    c.fill();
    c.stroke();
    c.font = `800 ${Math.round(Math.max(18, s.size * 0.85))}px ${NUM}`;
    c.lineWidth = 3.5;
    c.strokeStyle = '#161616';
    c.strokeText(s.text, 0, 1);
    c.fillStyle = '#ffffff';
    c.fillText(s.text, 0, 1);
  }
  c.restore();
}

/** An X in red marker where a knocked-out emote stood, drawn in two strokes, with "KO!" over it for a moment. */
function xMark(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'x' }>, age: number) {
  const a = age < 1500 ? 1 : 1 - (age - 1500) / (FX_LIFE.x - 1500);
  if (a <= 0) return;
  const z = s.size * 0.5;
  const cy = s.y - z - 4;
  c.save();
  c.globalAlpha = a * 0.9;
  c.strokeStyle = COLORS.them;
  c.lineCap = 'round';
  c.lineWidth = Math.max(3, s.size * 0.13);
  const stroke = (x0: number, y0: number, x1: number, y1: number, p: number) => {
    if (p <= 0) return;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x0 + (x1 - x0) * p, y0 + (y1 - y0) * p);
    c.stroke();
  };
  if (!s.bare) {
    stroke(s.x - z, cy - z, s.x + z, cy + z, clamp01(age / 90));
    stroke(s.x + z * 0.9, cy - z * 1.05, s.x - z * 0.95, cy + z, clamp01((age - 90) / 90));
  }
  if (age < 900) {
    const ka = 1 - clamp01((age - 600) / 300);
    c.globalAlpha = ka;
    c.translate(s.x, cy - z - 12 - age * 0.012);
    c.rotate(-0.12);
    c.font = `28px ${HAND}`;
    c.textAlign = 'center';
    c.lineWidth = 5;
    c.lineJoin = 'round';
    c.strokeStyle = COLORS.paper;
    c.strokeText('KO!', 0, 0);
    c.fillStyle = COLORS.them;
    c.fillText('KO!', 0, 0);
    if (s.combo >= 2) {
      const word = s.combo === 2 ? 'double' : s.combo === 3 ? 'triple' : `${s.combo}x`;
      c.font = `20px ${HAND}`;
      c.strokeText(`${word} KO!`, 0, -28);
      c.fillStyle = COLORS.gold;
      c.fillText(`${word} KO!`, 0, -28);
    }
  }
  c.restore();
}

/** A scribbled star thrown out on a win. */
function inkStar(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'star' }>, age: number) {
  const u = age / FX_LIFE.star;
  c.save();
  c.globalAlpha = 1 - u * u;
  c.translate(s.x + s.vx * age, s.y + s.vy * age + 0.00022 * age * age);
  c.rotate(age * 0.008);
  c.strokeStyle = s.color;
  c.lineWidth = 2.4;
  c.lineJoin = 'round';
  c.beginPath();
  for (let j = 0; j < 10; j++) {
    const ang = -Math.PI / 2 + (j * Math.PI) / 5;
    const rr = j % 2 ? s.size * 0.45 : s.size;
    if (j === 0) c.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else c.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  c.closePath();
  c.stroke();
  c.restore();
}

/**
 * A stage of the battle in big letters: pops in, holds, fades. `t` runs 0 to 1. A win
 * punches in and tilts up; a loss drops in heavily and gets underlined twice.
 */
function banner(c: CanvasRenderingContext2D, text: string, x: number, y: number, t: number, size: number, color: string = COLORS.ink, mood?: 'win' | 'loss' | 'draw') {
  const a = t < 0.15 ? t / 0.15 : t > 0.8 ? (1 - t) / 0.2 : 1;
  if (a <= 0) return;
  let k = t < 0.15 ? 0.7 + 0.3 * easeOut(t / 0.15) : 1;
  let dy = 0;
  let rot = -0.03;
  if (mood === 'win') {
    k = t < 0.12 ? 0.5 + 0.75 * easeOut(t / 0.12) : t < 0.22 ? 1.25 - 0.25 * ((t - 0.12) / 0.1) : 1;
    rot = -0.07;
  } else if (mood === 'loss') {
    const u = clamp01(t / 0.2);
    dy = -48 * (1 - u) * (1 - u) + (u < 1 ? Math.sin(u * Math.PI) * 6 : 0);
    k = 1;
    rot = 0.045;
  }
  c.save();
  c.globalAlpha = Math.min(1, a);
  c.translate(x, y + dy);
  c.rotate(rot);
  c.scale(k, k);
  c.font = `${size}px ${HAND}`;
  c.textAlign = 'center';
  // A highlighter swipe behind the words, then the words in marker.
  const tw = c.measureText(text).width;
  c.fillStyle = COLORS.mark;
  c.beginPath();
  c.roundRect(-tw / 2 - 12, -size * 0.54, tw + 24, size * 0.62, 6);
  c.fill();
  c.fillStyle = color;
  c.fillText(text, 0, 0);
  if (mood === 'loss') {
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.beginPath();
    for (const uy of [size * 0.16, size * 0.28]) {
      c.moveTo(-tw / 2, uy);
      c.quadraticCurveTo(0, uy + 4, tw / 2, uy - 2);
    }
    c.stroke();
  }
  c.restore();
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Lives as hearts, the lost ones crossed out; the one just lost is crossed out as you watch. */
function lifeMarks(after: number, before: number) {
  const svg = svgEl('svg', { viewBox: `0 0 ${VOD_LIVES * 27} 26`, class: 'marks lives', role: 'img', 'aria-label': `${after} of ${VOD_LIVES} lives left` });
  for (let i = 0; i < VOD_LIVES; i++) {
    const g = svgEl('g', { transform: `translate(${i * 27 + 1.5} 1.5)` });
    g.append(svgEl('path', { class: `heart${i < after ? ' full' : ''}`, d: 'M11.5 21 C4 15.5 1 11.5 1 7 C1 3.5 3.6 1 6.8 1 C9 1 10.7 2.3 11.5 4 C12.3 2.3 14 1 16.2 1 C19.4 1 22 3.5 22 7 C22 11.5 19 15.5 11.5 21Z' }));
    if (i >= after) {
      const fresh = i < before ? ' new' : '';
      g.append(svgEl('line', { class: `cross${fresh}`, x1: 1, y1: 1, x2: 22, y2: 21, pathLength: 1 }));
      g.append(svgEl('line', { class: `cross second${fresh}`, x1: 21, y1: 0, x2: 2, y2: 22, pathLength: 1 }));
    }
    svg.append(g);
  }
  return svg;
}

/** Wins as a tally in fives; the newest stroke is drawn as you watch. */
function tallyMarks(after: number, before: number) {
  const groups = Math.max(1, Math.ceil(after / 5));
  const svg = svgEl('svg', { viewBox: `0 0 ${groups * 36} 26`, class: 'marks tally', role: 'img', 'aria-label': `${after} of ${VOD_WINS} wins` });
  for (let k = 0; k < after; k++) {
    const g = Math.floor(k / 5);
    const j = k % 5;
    const fresh = k >= before ? ' new' : '';
    const at = j < 4
      ? { x1: g * 36 + 5 + j * 7, y1: 3 + (j % 2), x2: g * 36 + 4 + j * 7, y2: 23 }
      : { x1: g * 36 + 1, y1: 20, x2: g * 36 + 29, y2: 6 };
    svg.append(svgEl('line', { class: `stroke${fresh}`, ...at, pathLength: 1 }));
  }
  return svg;
}

function pauseGlyph() {
  const svg = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'glyph' });
  svg.append(svgEl('rect', { x: 3, y: 2.5, width: 3.6, height: 11, rx: 1 }), svgEl('rect', { x: 9.4, y: 2.5, width: 3.6, height: 11, rx: 1 }));
  return svg;
}

function playGlyph() {
  const svg = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'glyph' });
  svg.append(svgEl('path', { d: 'M4 2.5 L13.5 8 L4 13.5Z' }));
  return svg;
}
