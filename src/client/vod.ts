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
  battleSeed, BUY_COST, cpuShop, cpuTeam, runBattle, duoName, duosOf, ERA_ROUND, VOD_GOLD, opponentSeed, finishRound,
  ITEM_COST, levelOf, MAX_COPIES, newRun, ROLL_COST, STATUS_TEXT, topEra, unitStats, runName, vodApply, vodRefusal,
  VodRunSchema, VOD_LIVES, VOD_SLOTS, VOD_WINS, type Team, type VodAction, type VodProfile, type VodRun, type VodUnit,
} from '../sim/vod';
import { ITEMS, VOD_ROSTER, vodDef, type ItemId } from '../sim/vod-roster';
import type { Holiday } from '../sim/schema';
import { emoteIcon, playIcons } from './hud';
import { numbered } from './numbers';
import { preload, sprite } from './sprites';
import { mirrorFor } from './facing';
import { audio, audioControls, ERA_TRACKS } from './audio';
import { reportError } from './errors';
import { openFeedback, paperDialog } from './dialogs';
import { updateForServer } from './update';
import {
  pendingFor, playTurn, savePending, sendTournamentTurn, shareBattle, startOnlineRun, tournamentState, VodApiError,
  type DailyPlace, type OnlineRun, type TourMine, type TourStanding, type TourView, type TurnReply,
} from './vod-online';
import { openStandings, ordinal } from './tournament';
import { dailySeed } from '../sim/daily';
import { nameIndex, nameText, RUN_FIRST, RUN_SECOND, seedName } from '../sim/run-names';
import { DEFAULT_LOOKS } from './looks';
import type { Card } from '../sim/card';
import { countOfflineBattle, loadMyCard, myCard, myProfile, openCardEditor, unlockName } from './card';
import { offlineLink, onlineLink, type Replay } from './replay';
import { openCompendium } from './compendium';
import { loginUrl } from './online';
import { BattleCanvas } from './vod-battle';
import { load, loadDaily, save, saveDaily, savedSpeed, saveSpeed, seeDuos, seenDuos } from './vod-store';
import { COACH, COACH_TARGET, loadCoach, saveCoach } from './vod-coach';
export { savedDaily, savedRun, seenDuos } from './vod-store';
import {
  COLORS, HAND, NUM, hitsSentence, isClassNote, knockouts, lifeMarks, maxDmg, pauseGlyph, playGlyph, readPalette,
  shortLine, tallyMarks, INTRO_MS, heft, reducedMotion, type Watching,
} from './vod-draw';

/** A daily challenge run (online when `start.online` is given too); `onBoards` opens the boards. */
export type DailyOpts = { day: string; onBoards: () => void };
/** A tournament being played: the server's view when the screen opened, and its clock then. */
export type TourOpts = { mine: TourMine; now: number };
/** How long the lineup holds before the first blow at 1× (longer while the names are called). */
const LINEUP_MS = 3200;
/** Skip and Continue ignore presses this soon after they appear, so a double tap on End turn doesn't throw the fight away. */
const SKIP_GUARD_MS = 600;
const CONTINUE_GUARD_MS = 450;
/** A press this long without moving shows the card (touch has no hover). */
const LONG_PRESS_MS = 420;
/** Moving this far turns a press into a drag. */
const DRAG_PX = 8;

/** What the words that start an ability mean, for the card. */
export const KEYWORDS: [RegExp, string, string][] = [
  [/^shoots\b/i, 'Shoots', 'every turn, from anywhere behind the front, it deals 1 damage to the enemy front'],
  [/start of battle/i, 'Start of battle', 'once, before the first clash, front to back'],
  [/\bhurt\b/i, 'Hurt', 'when it takes damage and lives'],
  [/faint/i, 'Faint', 'when it is knocked out'],
  [/end of shop turn/i, 'End of shop turn', 'when you press End turn, before the battle starts'],
  [/knocks? out/i, 'Knock out', 'when a hit knocks out an enemy'],
  [/level-up/i, 'Level-up', 'when merging takes it to level 2 or 3'],
  [/^sell/i, 'Sell', 'when you sell it'],
  [/^buy/i, 'Buy', 'when you buy it, or buy a copy to merge'],
  [/before attack/i, 'Before attack', 'just before it hits in a clash'],
  [/for good/i, 'For good', 'stays after the battle. Other gains last one battle'],
  [/\bmuted?\b/i, 'Muted', STATUS_TEXT.muted.replace(/^Muted: /, '')],
  [/jaq/i, "JAQ'd", STATUS_TEXT.jaq.replace(/^JAQ'd: /, '')],
  [/\bsus\b/i, 'Sus', STATUS_TEXT.sus.replace(/^Sus: /, '')],
  [/cooked/i, 'Cooked', STATUS_TEXT.cooked.replace(/^Cooked: /, '')],
];

/** The classes, as the battle applies them (src/sim/vod.ts, classes() and endTurn()). */
export const CLASSES: { name: string; tiers: number[]; count: (t: Team) => number; text: string; short: string[] }[] = [
  { name: 'Yee', tiers: [2, 4], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'yee').length, text: '2: Yee emotes +1/+1 at the start of battle. 4: +2/+2, and +1 attack for each enemy Pepe.', short: ['+1/+1', '+2/+2'] },
  { name: 'Pepe', tiers: [2, 4, 6], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'pepe').length, text: '2: Pepe emotes +1 health at the start of battle. 4: +2/+3. 6: +3/+5.', short: ['+0/+1', '+2/+3', '+3/+5'] },
  { name: 'Christmas', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'christmas').length, text: '2: when you end your shop turn, a random Christmas emote gets +1 health for good. 4: they all do.', short: ['one +1 health', 'all +1 health'] },
  { name: 'Halloween', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'halloween').length, text: '2: when a Halloween emote faints, it deals 1 damage to the enemy front. 4: 2 damage.', short: ['faint: 1 dmg', 'faint: 2 dmg'] },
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
  /** The battle on the canvas: its layout and drawing (vod-battle.ts). */
  private view!: BattleCanvas;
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
  private resize = () => { this.view.sizeCanvas(); this.draw(); };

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
    const self = this;
    this.view = new BattleCanvas(canvas, stage, {
      get battle() { return self.battle; }, get phase() { return self.phase; }, get replayOf() { return self.replayOf; },
    });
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
    this.view.sizeCanvas();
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
    line.setAttribute('aria-label', `Final squad: ${run.team.filter(Boolean).map((u) => u!.emote).join(', ')}`);
    line.setAttribute('role', 'img');
    const record = `${w} ${w === 1 ? 'win' : 'wins'}, ${l} ${l === 1 ? 'loss' : 'losses'}${d ? `, ${d} ${d === 1 ? 'draw' : 'draws'}` : ''}`;
    return h('div', { className: 'run-summary' },
      h('span', { className: 'team-name' }, runName(run)), line, h('span', { className: 'record' }, record),
      ...(this.online || this.replayOf ? [] : [h('a', { className: 'link sign-in', href: loginUrl() }, 'Sign in to fight other players and get on the boards')]));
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
        this.refuse('Your squad is full. Drag one to Sell, or drop a copy onto a matching emote to merge.', this.els.line.querySelector<HTMLElement>(`[data-drop="slot:${slot}"]`));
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
    if (this.run.team.every((u) => !u)) { this.toast('Put at least one emote in your squad first.'); return; }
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
      if (e instanceof VodApiError && e.update) { void updateForServer((m) => { this.toast(m, 4000); this.draw(); }); return; }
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
      if (sent !== t.sentLog || t.sent !== this.run.round) this.toast('Time ran out. Your squad fought as it was at the start of the round.', 4000);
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
    this.toast('Finding a squad to fight…', 8000);
    let reply: TurnReply;
    try {
      reply = await playTurn(o.id, this.run.round, o.log);
    } catch (e) {
      this.busy = false;
      if (e instanceof VodApiError && e.update) {
        // This turn's moves are saved; they come back after the reload.
        void updateForServer((m) => { this.toast(m, 4000); this.draw(); });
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
    // An online battle is fought on the seed the server dealt, and the next shop comes from its
    // random state; a tournament battle is the pair's one battle, from this player's side.
    const opts = server ? { seed: server.seed, reseed: server.reseed, mirror: server.mirror, endless: !!this.tour } : {};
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
    this.battle.starts = this.view.frameStarts(this.battle);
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
    this.battle.starts = this.view.frameStarts(this.battle);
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
      this.toast(e instanceof Error ? e.message : 'Couldn\u2019t make a link.', 4000);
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
    if (this.tour && (this.run.over || this.tour.done)) return;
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
      const size = this.view.w < 700 ? 24 : 32;
      b.fx.push({ k: 'mark', kind, ...this.view.markAt(b, wonBy, kind), t0: b.vt - 300, size, color: wonBy === 0 ? COLORS.me : COLORS.them });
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
        : this.online ? 'On today\u2019s board' : 'Signed out, so not on the board')] : []),
      ...(run.over || this.tour?.done ? [this.runSummary(run)] : []),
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
    const L = this.view.layout(b);
    const box = this.els.canvas.getBoundingClientRect();
    const throwers = this.view.positions(last, L).filter((q) => q.side === 1).slice(0, 6);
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
        // `translate` adds to the heart's place (its transform attribute) instead of replacing it.
        heart.animate([{ translate: '0px 0px' }, { translate: `${i % 2 ? -3 : 3}px 1px` }, { translate: '0px 0px' }], { duration: 140 });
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
    form.append(preview, pickers[0], pickers[1], row(save), h('p', { className: 'small' }, 'It stays for the whole run. Players who fight your squad see it on your card.'));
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
    // Never from a daily or a tournament: that would start an ordinary run inside its screen.
    if (this.daily || this.tour) return;
    if (this.online) {
      if (this.busy) return;
      this.busy = true;
      try {
        const o = await startOnlineRun();
        this.run = this.adopt(o.id, o.run, []);
      } catch (e) {
        if (e instanceof VodApiError && e.update) { void updateForServer((m) => this.toast(m, 4000)); return; }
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
      ...(this.daily ? [tipped(h('button', { type: 'button', className: 'daily-tag' }, 'Daily'), this.online ? TIPS.daily : `${TIPS.daily} You're signed out, so it won't go on the board.`)] : []),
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
    if (watching) this.view.sizeCanvas();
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
    t.clock.title = 'Time left to shop. Your moves are sent for you just before time runs out.';
    window.setTimeout(() => this.drawTourClock());
    return [tag, t.clock];
  }

  /* ------------------------------------------------------------ first-run tips */

  private nextCoach(skip = false, stay = false) {
    if (!stay) this.coach = skip ? COACH.length : this.coach + 1;
    saveCoach(this.coach);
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
      line.append(h('p', { className: 'hint' }, 'Drag an emote from the shop into your squad, or tap it and then a spot. The emote on the right fights first.'));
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
      const have = `${n} ${c.name} ${n === 1 ? 'emote' : 'emotes'} in your squad`;
      const goal = next ? `${next} switch on the ${tier ? 'next' : 'first'} bonus.` : 'All bonuses are on.';
      return tipped(el, `${c.name} class. ${have}. ${goal} ${c.text}`);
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
          saveSpeed(v);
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
    // A finished run's way on: the boards for a daily, the standings for a tournament (out or
    // over, the winner included), else a new run. Never back to the shop.
    const t = this.tour;
    const next = this.run.over || t?.done
      ? [h('button', { type: 'button', className: 'big', textContent: 'Menu', onclick: () => this.onExit() }), ...share, replay,
        this.daily
          ? h('button', { type: 'button', className: 'big primary end', textContent: 'Boards', onclick: () => this.daily!.onBoards() })
          : t
            ? h('button', { type: 'button', className: 'big primary end', textContent: 'Standings', onclick: () => openStandings(t.standings, t.round, t.done) })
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
      if (b.vt >= b.starts[n]!) { this.view.paint(now); this.endBattle(); return; }
      while (b.i < n - 1 && b.vt >= b.starts[b.i + 1]!) { b.i += 1; this.enterFrame(b.i); }
      // After the walk-in the opponent's card folds down to a name tag.
      if (b.vt >= INTRO_MS && !b.lineup) for (const c of [this.els.foe, this.els.mine]) if (!c.classList.contains('peek')) c.classList.add('tag');
    }
    this.view.paint(now);
  };

  /** A frame starts: the log line, sounds, and the knocked out thrown off the page. */
  private enterFrame(i: number) {
    const b = this.battle!;
    b.impacted = false;
    if (b.fold[i]) return;
    const frames = b.res.frames;
    const f = frames[i]!;
    const p = this.view.baseOf(b, i);
    const prev = p >= 0 ? frames[p]! : null;
    const said = frames.slice(p + 1, i + 1).map((x) => x.note || (x.hits.length ? hitsSentence(x, prev ?? x) : '')).filter(Boolean);
    if (said.length) this.logEl.textContent = said.join(' ');
    if (prev) {
      const here = new Set(f.lines.flat().map((v) => v.id));
      const gone = prev.lines.flat().filter((v) => !here.has(v.id));
      if (gone.length) {
        const L = this.view.layout(b);
        const at = new Map(this.view.positions(prev, L).map((q) => [q.v.id, q]));
        const kos = b.kos.get(i) ?? [];
        // A knockout streak climbs: each one by the same emote a step higher.
        const streak = Math.max(0, ...kos.map((k) => k.combo - 1));
        const q0 = at.get(gone[0]!.id);
        audio.sfx('death', { step: streak, pan: q0 ? ((q0.x / this.view.w) * 2 - 1) * 0.7 : 0 });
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
      const qa = this.view.positions(f, this.view.layout(b)).find((q) => q.v.id === f.actor);
      audio.sfx('trigger', { power: heft(maxDmg(f)), pan: qa ? ((qa.x / this.view.w) * 2 - 1) * 0.7 : 0 });
      if (f.hits.some((x) => x.from === f.actor)) window.setTimeout(() => audio.sfx('throw'), 90);
    }
    // A win leaves the winner's mark by the banner: ink stars thrown around it, or a
    // sticker, an A+, a stamp or confetti.
    const wonBy = f.last ? b.res.winner : null;
    if ((wonBy === 0 || wonBy === 1) && !reducedMotion()) {
      const cy = this.view.bannerY(this.view.layout(b));
      const kind = b.looks[wonBy].win;
      const own = wonBy === 0 ? COLORS.me : COLORS.them;
      if (kind === 'stars') {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const v = 0.12 + (k % 3) * 0.05;
          b.fx.push({ k: 'star', x: this.view.w / 2, y: cy - 14, t0: b.starts[i]!, size: 7 + (k % 4) * 2, vx: Math.cos(a) * v * 1.6, vy: Math.sin(a) * v - 0.05, color: k % 2 ? own : COLORS.gold });
        }
      } else {
        const size = this.view.w < 700 ? 24 : 32;
        b.fx.push({ k: 'mark', kind, ...this.view.markAt(b, wonBy, kind), t0: b.starts[i]! + 250, size, color: own });
      }
    }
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
  daily: `Today's daily challenge. Everyone gets the same shops and fights the same CPU squads, round by round. One go a day. Ranked by wins, then lives left, then fewest rounds. A new one opens at midnight US Eastern time.`,
  round: `Each round you shop, then your squad fights another squad from the same round. New eras open in the shop on rounds ${ERA_ROUND.join(', ')}.`,
  lives: `Lose a battle and you lose a life. At 0 the run ends. A draw costs nothing.`,
  wins: `Win ${VOD_WINS} battles for a highlight run.`,
  gold: `You get ${VOD_GOLD} gold every round. Gold you don't spend is gone. An emote costs ${BUY_COST}, an item ${ITEM_COST}, a roll ${ROLL_COST}. Selling an emote gives back 1 gold per level.`,
  front: 'The emote on the right fights first, against the enemy front. When it falls, the next one steps up. Drag emotes to change the order.',
  shop: `This round's emotes cost ${BUY_COST} gold and the item costs ${ITEM_COST}. Drag one into your squad to buy it, or onto the same emote to merge. Freeze one to keep it for next round.`,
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
  const p = h('p', { className: 'ability' });
  // "Shoots." leads a shooter's text, before its own trigger.
  const shoots = /^Shoots\.\s*/.exec(text);
  if (shoots) p.append(h('b', {}, 'Shoots.'), ' ');
  const rest = shoots ? text.slice(shoots[0].length) : text;
  const m = /^([^:]{2,40}):\s*(.*)$/.exec(rest);
  if (m) p.append(h('b', {}, `${m[1]}:`), ' ', ...numbered(m[2]!));
  else p.append(...numbered(rest));
  const words = KEYWORDS.filter(([re]) => re.test(text));
  if (!words.length) return [p];
  return [p, h('ul', { className: 'gloss' }, ...words.map(([, name, mean]) => h('li', {}, h('b', {}, name), `: ${mean}.`)))];
}

function popUnit(u: VodUnit, offer: boolean, round = 1): HTMLElement[] {
  const d = vodDef(u.emote);
  const st = unitStats(u);
  const level = levelOf(u.copies);
  const tags = [AGES[d.era]!.name, teamName(d.team), u.look ? lookDef(u.look).name : null].filter(Boolean).join(' · ');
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
      : h('p', { className: 'extra' }, h('b', {}, 'Duo: '), 'gets stronger next to one other emote. Find out which in a battle.'));
  }
  const next = level === 1 ? 3 : level === 2 ? 6 : null;
  // How merging works is said in the first two rounds; after that the shop card is just the emote.
  if (offer && round <= 2) out.push(h('p', { className: 'foot' }, `${BUY_COST} gold. Drop it on the same emote to merge. 3 copies make level 2, 6 make level 3.`));
  else if (!offer) out.push(h('p', { className: 'foot' }, next ? `Level ${level}: ${u.copies}/${next} copies to level ${level + 1}. Sells for ${level}.` : `Level 3, the max. Sells for 3.`));
  return out;
}

function popItem(id: ItemId, cost: number): HTMLElement[] {
  return [
    h('div', { className: 'head' }, fitIcon(id, null, 40, 64), h('div', {}, h('b', { className: 'title' }, id), h('span', { className: 'tags' }, 'Held item'))),
    ...abilityText(itemDef(id).text),
    h('p', { className: 'foot' }, `${cost} gold. Give it to an emote in your squad. It replaces whatever that emote held.`),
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
