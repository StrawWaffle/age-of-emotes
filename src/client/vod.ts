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
  BUY_COST, cpuShop, cpuTeam, duoName, duosOf, ERA_ROUND, VOD_GOLD, opponentSeed, finishRound, ITEM_COST, levelOf, MAX_COPIES, newRun, ROLL_COST, STATUS_TEXT, topEra, unitStats,
  vodApply, vodRefusal, VodRunSchema, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type BattleResult, type FighterView, type Frame, type RoundResult, type Team, type VodAction, type VodProfile, type VodRun, type VodUnit,
} from '../sim/vod';
import { ITEMS, VOD_ROSTER, vodDef, type ItemId } from '../sim/vod-roster';
import type { Holiday } from '../sim/schema';
import { emoteIcon } from './hud';
import { frameX, preload, sprite } from './sprites';
import { mirrorFor } from './facing';
import { TREMBLE, tremble, WALK_FRAMES } from './visuals';
import { audio, ERA_TRACKS } from './audio';
import { reportError } from './errors';
import { openFeedback } from './dialogs';
import { update } from './update';
import { pendingFor, playTurn, savePending, startOnlineRun, VodApiError, type OnlineRun, type TurnReply } from './vod-online';

const SAVE_KEY = 'aoe-vod-run-v2';
const ROLE_NAME = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' } as const;
/** Marker colours on paper, the same as the board's CSS. */
const COLORS = {
  me: '#2b8a3e', them: '#d9342b', gold: '#b07400', text: '#161616', atk: '#ffcf3d', hp: '#ff6b5e', ink: '#161616', blue: '#2a77c0',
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
/** The lines walking in before a battle, at 1×. */
const INTRO_MS = 1300;
/** A press this long without moving shows the card (touch has no hover). */
const LONG_PRESS_MS = 420;
/** Moving this far turns a press into a drag. */
const DRAG_PX = 8;

/** What the words that start an ability mean, for the card. */
const KEYWORDS: [RegExp, string, string][] = [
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
const CLASSES: { name: string; tiers: number[]; count: (t: Team) => number; text: string; short: string[] }[] = [
  { name: 'Yee', tiers: [2, 4], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'yee').length, text: '2: Yee emotes +1/+1 at the start of battle. 4: +2/+2, and +1 attack for each enemy Pepe.', short: ['+1/+1', '+2/+2'] },
  { name: 'Pepe', tiers: [2, 4, 6], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'pepe').length, text: '2: Pepe emotes +1 health at the start of battle. 4: +1/+2. 6: +2/+3.', short: ['+0/+1', '+1/+2', '+2/+3'] },
  { name: 'Christmas', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'christmas').length, text: '2: at the end of the shop turn a random Christmas emote gets +1 health for good. 4: every one does.', short: ['one +1 health', 'all +1 health'] },
  { name: 'Halloween', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'halloween').length, text: '2: when a Halloween emote faints, 1 damage to the enemy front. 4: 2 damage.', short: ['faint: 1 dmg', 'faint: 2 dmg'] },
  { name: 'Pride', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'pride').length, text: '2: Pride emotes +2 attack at the start of battle. 4: +3/+3.', short: ['+2/+0', '+3/+3'] },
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

type Watching = {
  res: BattleResult; result: RoundResult; name: string; profile: VodProfile; round: number;
  /** Lives, wins and gold from before the round, so the top bar doesn't give the result away. */
  before: { lives: number; wins: number; gold: number };
  i: number; t0: number; speed: number; prevX: Map<number, { x: number; y: number }>;
  /** When the walk-in ends; the first frame starts then. */
  introEnd: number;
  /** Whether this frame's hits have landed yet, when the last one shook the board, and sparks in the air. */
  impacted: boolean; shakeAt: number; parts: Particle[];
  /** Knock-outs by the frame they show in: who fell, and how many the one who did it has by then. */
  kos: Map<number, { id: number; combo: number }[]>;
  /** The frame with the blow that settles the battle, played slower and closer. */
  finisher: number;
};
const SPEED_KEY = 'aoe.vod-speed';
type Particle = { x: number; y: number; vx: number; vy: number; t0: number; life: number; color: string; r: number };
type Press = {
  src: Src; el: HTMLElement; id: number; x0: number; y0: number;
  ghost: HTMLElement | null; timer: number; long: boolean; over: HTMLElement | null; touch?: boolean;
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
  /** The battle whose voice line has been said, so replays stay quiet. */
  private spoke: Watching | null = null;
  /** First-run tips (COACH): the step showing, or COACH.length when done or skipped. */
  private coach = loadCoach();
  private coachEl = h('div', { className: 'vod-coach', hidden: true });
  /** Waiting on the server for the opponent and the battle. */
  private busy = false;
  private els: {
    top: HTMLElement; stage: HTMLElement; board: HTMLElement; classes: HTMLElement; line: HTMLElement; shop: HTMLElement;
    canvas: HTMLCanvasElement; foe: HTMLElement; result: HTMLElement; toast: HTMLElement; pop: HTMLElement; bar: HTMLElement;
  };

  private tip!: HTMLElement;
  private tipFor: HTMLElement | null = null;
  private tipPinned = false;
  private onTheme = () => readPalette();

  private keyHandler = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (this.phase === 'battle') {
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); this.endBattle(); }
      return;
    }
    if (this.phase === 'result') {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.continueRun(); }
      return;
    }
    const p = this.pick;
    if (e.key === 'r') this.act({ t: 'roll' });
    else if (e.key === 'f' && p && p.k !== 'slot') this.drop(p, { k: 'freeze' });
    else if (e.key === 's' && p?.k === 'slot') this.drop(p, { k: 'sell' });
    else if (e.key === 'Enter') this.fight();
    else if (e.key === 'Escape') this.select(null);
  };
  private resize = () => { this.sizeCanvas(); this.draw(); };

  constructor(private root: HTMLElement, private onExit: () => void, start: { fresh?: boolean; online?: OnlineRun; round?: number } = {}) {
    if (start.online) {
      this.run = this.adopt(start.online.id, start.online.run, pendingFor(start.online.id, start.online.run));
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
      h('div', { className: 'vod-shopwrap' }, tipped(h('button', { type: 'button', className: 'label' }, `Shop \u00b7 ${BUY_COST} gold each`), TIPS.shop), shop));
    const canvas = h('canvas', { className: 'vod-field' });
    canvas.setAttribute('aria-label', 'The battle');
    const result = h('div', { className: 'vod-result', hidden: true });
    result.setAttribute('role', 'status');
    const toast = h('p', { className: 'vod-toast' });
    toast.setAttribute('role', 'status');
    const pop = h('div', { className: 'vod-pop', hidden: true });
    this.tip = h('p', { className: 'vod-tip', hidden: true });
    this.tip.setAttribute('role', 'tooltip');
    const foe = h('aside', { className: 'vod-foe', hidden: true });
    const stage = h('div', { className: 'vod-stage' }, board, canvas, foe, result, toast, pop);
    const bar = h('div', { className: 'vod-bar' });
    // Like Super Auto Pets there is no portrait layout: an upright phone is asked to turn.
    const turn = h('div', { className: 'vod-turn' }, h('p', {}, 'Turn your phone sideways to play.'));
    this.coachEl.setAttribute('role', 'note');
    root.append(top, stage, bar, turn, this.tip, this.coachEl);
    // Notes: tap (or hover with a mouse) anything with data-tip to see what it means.
    root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
      // A click pins the note (even one a hover just opened); a click on a pinned note closes it.
      if (t && !(t === this.tipFor && !this.tip.hidden && this.tipPinned)) this.showTip(t, true);
      else this.hideTip();
    });
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse' || this.tipPinned) return;
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
      if (t) this.showTip(t, false); else this.hideTip();
    });
    this.els = { top, stage, board, classes, line, shop, canvas, foe, result, toast, pop, bar };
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
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.endPress();
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('aoe-theme', this.onTheme);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /* ------------------------------------------------------------ actions */

  private act(a: VodAction, at?: HTMLElement | null) {
    const before = snapshot(this.run);
    const rects = this.rects();
    // A sold card is gone after the redraw: keep a copy to crumple.
    const sold = a.t === 'sell' ? this.els.line.querySelector<HTMLElement>(`[data-src="slot:${a.slot}"]`)?.cloneNode(true) as HTMLElement | undefined : undefined;
    const offerPlace = a.t === 'buy' ? this.placeOf(a.offer) : -1;
    const why = vodApply(this.run, a);
    if (why) { this.refuse(why, at ?? null); this.draw(); return false; }
    if (a.t === 'buy') this.holes.push(offerPlace);
    if (a.t === 'roll') this.holes = [];
    audio.sfx('train');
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
  private refuse(why: string, at: HTMLElement | null) {
    audio.sfx('deny');
    if (at?.isConnected) replay(at, 'nope');
    this.toast(why, 2200, at);
  }

  /** The action for putting `src` on `dest`, or null when it makes no sense. */
  private actionFor(src: Src, dest: Dest): VodAction | null {
    if (dest.k === 'sell') return src.k === 'slot' ? { t: 'sell', slot: src.i } : null;
    if (dest.k === 'freeze') return src.k === 'offer' ? { t: 'freeze', offer: src.i } : src.k === 'item' ? { t: 'freezeItem' } : null;
    if (src.k === 'offer') return { t: 'buy', offer: src.i, slot: dest.i };
    if (src.k === 'item') return { t: 'buyItem', slot: dest.i };
    return src.i === dest.i ? null : { t: 'move', from: src.i, to: dest.i };
  }

  /** Whether `src` can go to slot i right now (lights the slot up). */
  private fits(src: Src, i: number) {
    const a = this.actionFor(src, { k: 'slot', i });
    return !!a && !vodRefusal(this.run, a);
  }

  private drop(src: Src, dest: Dest) {
    const a = this.actionFor(src, dest);
    this.pick = null;
    if (a) this.act(a, this.els.stage.querySelector<HTMLElement>(`[data-src="${srcKey(src)}"]`));
    else this.draw();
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
    if (this.online) savePending({ id: this.online.id, base: this.online.base, log: this.online.log });
    else save(this.run);
  }

  private fight() {
    if (this.phase !== 'shop' || this.run.over || this.busy) return;
    if (this.run.team.every((u) => !u)) { this.toast('Put at least one emote in your line first.'); return; }
    this.pick = null;
    this.hidePop();
    // Ending the turn finishes this round's tips, read or not.
    if (COACH[this.coach] && COACH[this.coach]!.round <= this.run.round) {
      while (COACH[this.coach] && COACH[this.coach]!.round <= this.run.round) this.coach++;
      this.nextCoach(false, true);
    }
    if (this.online) { void this.fightOnline(this.online); return; }
    const { team: them, name, profile } = cpuTeam(opponentSeed(this.run), this.run.round);
    this.watch(them as Team, name, profile, null);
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
    // The round is scored now (so a reload can't undo it); the board then plays it back.
    let { result, battle } = finishRound(this.run, them, name);
    if (server) {
      // Both through the schema, so key order can't make equal runs look different.
      if (JSON.stringify(VodRunSchema.parse(this.run)) !== JSON.stringify(server.run)) {
        // Same rules on both sides, so this means the browser's copy drifted; the server's stands.
        reportError(new Error('VOD online run differs from the server'), { round, local: result.outcome, server: server.result.outcome });
        result = server.result;
      }
      this.run = this.adopt(this.online!.id, server.run, []);
    }
    this.persist();
    const speed = this.battle?.speed ?? savedSpeed();
    const now = performance.now();
    this.battle = {
      res: battle, result, name, profile, round, before, i: 0, speed, prevX: new Map(),
      introEnd: now + INTRO_MS / speed, t0: now + INTRO_MS / speed, impacted: false, shakeAt: 0, parts: [], ...knockouts(battle),
    };
    this.phase = 'battle';
    this.els.result.hidden = true;
    this.showFoe(profile);
    this.draw();
  }

  /**
   * The opponent's card in the corner while the battle plays: picture, name, sub tier,
   * how long they've been around, bio and signature, like a destiny.gg profile. A real
   * player's name opens their profile in a new tab; a CPU's says CPU and links nowhere.
   */
  private showFoe(p: VodProfile) {
    const name = p.url
      ? h('a', { className: 'name', href: p.url, target: '_blank', rel: 'noopener noreferrer', textContent: p.name })
      : h('span', { className: 'name' }, p.name);
    const tags = [p.cpu ? 'CPU' : 'Player', p.tier, p.team, p.since ? `Since ${p.since}` : null].filter(Boolean).join(' · ');
    const card = this.els.foe;
    card.replaceChildren(
      h('span', { className: 'photo' }, fitIcon(p.photo, null, 40, 48)),
      h('div', { className: 'who' }, name, h('span', { className: 'tags' }, tags)),
      ...(p.bio ? [h('p', { className: 'bio' }, p.bio)] : []),
      ...(p.signature ? [signature(p.signature)] : []),
    );
    card.setAttribute('aria-label', `Opponent: ${p.name}`);
  }

  private endBattle() {
    const b = this.battle;
    if (!b || this.phase !== 'battle') return;
    b.i = b.res.frames.length - 1;
    b.t0 = performance.now() - 10_000;
    b.introEnd = 0;
    b.prevX = new Map();
    this.phase = 'result';
    seeDuos([...b.res.duos[0], ...b.res.duos[1]]);
    const r = b.result;
    const head = r.outcome === 'win' ? 'Win' : r.outcome === 'loss' ? 'Loss' : 'Draw';
    let more = r.outcome === 'win' ? `${this.run.wins}/${VOD_WINS} wins` : r.outcome === 'loss' ? `${this.run.lives} ${this.run.lives === 1 ? 'life' : 'lives'} left` : 'Nobody loses a life';
    if (this.run.over === 'won') more = `${VOD_WINS} wins: the run is a highlight.`;
    else if (this.run.over === 'lost') more = `Out of lives after ${this.run.wins} wins.`;
    const era = ERA_ROUND.includes(this.run.round) && !this.run.over ? `The ${AGES[topEra(this.run.round)]!.name} era opens in the shop.` : '';
    const res = this.els.result;
    res.className = `vod-result ${r.outcome}`;
    const buttons = this.run.over
      ? [h('button', { type: 'button', className: 'primary big', textContent: 'New run', onclick: () => this.newRun() }),
        h('button', { type: 'button', className: 'big', textContent: 'Menu', onclick: () => this.onExit() })]
      : [h('button', { type: 'button', className: 'primary big', textContent: 'Continue', onclick: () => this.continueRun() })];
    buttons.push(h('button', { type: 'button', className: 'big', textContent: 'Replay', onclick: () => this.replay() }));
    buttons.push(h('button', { type: 'button', className: 'link feedback', textContent: 'Feedback',
      onclick: () => openFeedback({ screen: 'vod', round: b.round, online: !!this.online }) }));
    res.replaceChildren(
      h('strong', {}, head),
      h('span', {}, `against ${b.name}`),
      h('span', { className: 'more' }, more),
      ...(era ? [h('span', { className: 'era-note' }, era)] : []),
      h('div', { className: 'row' }, ...buttons),
    );
    res.hidden = false;
    // The opponent has the last word, on its card.
    const line = b.profile.taunt && r.outcome !== 'draw' ? (r.outcome === 'loss' ? b.profile.taunt.win : b.profile.taunt.lose) : null;
    this.els.foe.querySelector('.taunt')?.remove();
    if (line) this.els.foe.append(h('p', { className: 'taunt' }, line));
    if (r.outcome !== 'draw') audio.sfx(r.outcome === 'win' ? 'victory' : 'defeat');
    // A voice line (content/voice-lines.md) once a round, not again on replays: a new era
    // opening in the shop gets its own; the end of a run always gets one; a plain round sometimes.
    if (this.spoke !== b) {
      this.spoke = b;
      const pick = (ids: string[]) => ids[Math.floor(Math.random() * ids.length)]!;
      const said = r.outcome === 'win' ? pick(['win-1', 'win-2']) : r.outcome === 'loss' ? pick(['lose-1', 'lose-2']) : null;
      const line = this.run.over ? said : era ? `era-${AGES[topEra(this.run.round)]!.name.toLowerCase()}` : Math.random() < 0.4 ? said : null;
      if (line) window.setTimeout(() => audio.voice(line, true), 900);
    }
    this.draw();
    (buttons[0] as HTMLButtonElement).focus();
  }

  /** Plays the round just fought again from the walk-in; the result is already counted. */
  private replay() {
    const b = this.battle;
    if (!b || this.phase !== 'result') return;
    const now = performance.now();
    Object.assign(b, { i: 0, prevX: new Map(), introEnd: now + INTRO_MS / b.speed, t0: now + INTRO_MS / b.speed, impacted: false, shakeAt: 0, parts: [] });
    this.phase = 'battle';
    this.els.result.hidden = true;
    this.els.foe.querySelector('.taunt')?.remove();
    this.draw();
  }

  private continueRun() {
    this.battle = null;
    this.phase = 'shop';
    this.els.result.hidden = true;
    this.draw();
    this.animateShop();
  }

  private async newRun() {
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
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') ?? null;
    // Over Sell or Freeze the ghost shrinks so the button shows; on touch it rides above the finger.
    const onBar = !!under && !under.dataset.drop!.startsWith('slot');
    const k = onBar ? 0.55 : 1;
    const gw = p.ghost.offsetWidth;
    const gh = p.ghost.offsetHeight;
    const lift = p.touch ? gh * k + 24 : gh * k * 0.35;
    p.ghost.style.transform = `translate(${e.clientX - gw / 2}px, ${e.clientY - lift - (gh - gh * k) / 2}px) rotate(3deg) scale(${k})`;
    p.ghost.classList.toggle('small', onBar);
    if (under !== p.over) {
      if (p.over) { p.over.classList.remove('hover'); delete p.over.dataset.preview; }
      under?.classList.add('hover');
      if (under?.classList.contains('merge')) under.dataset.preview = this.mergePreview(p.src, Number(under.dataset.drop!.split(':')[1]));
      p.over = under;
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    // Where the finger or mouse lets go decides, not only the last move (some moves never arrive).
    const dragged = !!p.ghost;
    if (p.ghost) p.ghost.hidden = true;
    const over = (dragged ? document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') : null) ?? p.over;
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

  private draw() {
    if (this.tipFor && !this.tipFor.isConnected) this.hideTip();
    const run = this.run;
    const { top, stage, board, canvas } = this.els;
    const watching = this.phase !== 'shop' && this.battle;
    audio.music(ERA_TRACKS[topEra(watching ? this.battle!.round : run.round)]!);
    stage.dataset.era = String(topEra(watching ? this.battle!.round : run.round));
    board.hidden = !!watching;
    canvas.hidden = !watching;
    this.els.foe.hidden = !watching;

    // Top: the run.
    const shown = this.phase === 'battle' ? this.battle!.before : run;
    top.replaceChildren(
      h('button', { type: 'button', className: 'back', textContent: 'Menu', onclick: () => this.onExit() }),
      tipped(h('button', { type: 'button', className: 'round' }, `Round ${watching ? this.battle!.round : run.round}`), TIPS.round),
      tipped(h('button', { type: 'button', className: 'help', textContent: '?' }), TIPS.help, 'How to play'),
      stat('lives', 'Lives', `${shown.lives}`, `${shown.lives} of ${VOD_LIVES} lives left`, TIPS.lives),
      stat('wins', 'Wins', `${shown.wins}/${VOD_WINS}`, `${shown.wins} of ${VOD_WINS} wins`, TIPS.wins),
      stat('gold', 'Gold', `${shown.gold}`, `${shown.gold} gold`, TIPS.gold),
      ...(watching ? [h('span', { className: 'vs' }, `vs ${this.battle!.name}`)] : []),
    );

    if (!watching) this.drawBoard();
    this.drawBar();
    if (watching) this.sizeCanvas();
    this.drawCoach();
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
        const bar = this.els.bar.getBoundingClientRect();
        el.style.left = `${bar.left + bar.width / 2 - el.offsetWidth / 2}px`;
        el.style.top = `${bar.top + bar.height / 2 - el.offsetHeight / 2}px`;
        el.classList.remove('below');
        return;
      }
      const r = target.getBoundingClientRect();
      const w = el.offsetWidth;
      const hh = el.offsetHeight;
      const x = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
      // Above its target unless that would cover the top bar.
      const above = r.top - hh - 12 > this.els.top.getBoundingClientRect().bottom;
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
      }
      if (i === 0) cell.append(tipped(h('button', { type: 'button', className: 'front-tag' }, 'FRONT'), TIPS.front));
      cells.push(cell);
    }
    line.replaceChildren(...cells);
    if (run.team.every((u) => !u) && !moving && !this.coachShowing()) {
      line.append(h('p', { className: 'hint' }, 'Drag an emote from the shop onto your line, or tap it and then a spot. The front, on the right, fights first.'));
    }

    // Classes you have at least one of: counting toward a bonus (outlined), or on (filled, with the bonus).
    // The "?" note lists them all.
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
    if (this.phase !== 'shop') {
      const b = this.battle!;
      const speed = h('button', { type: 'button', className: 'big', textContent: `${b.speed}×`, title: 'Battle speed' });
      speed.onclick = () => {
        b.speed = b.speed === 1 ? 2 : b.speed === 2 ? 4 : 1;
        speed.textContent = `${b.speed}×`;
        try { localStorage.setItem(SPEED_KEY, String(b.speed)); } catch { /* private mode */ }
      };
      bar.replaceChildren(...(this.phase === 'battle'
        ? [speed, h('span', { className: 'spacer' }), h('button', { type: 'button', className: 'big', textContent: 'Skip', onclick: () => this.endBattle() })]
        : []));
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

    const end = run.over
      ? h('button', { type: 'button', className: 'big primary end', textContent: 'New run', onclick: () => this.newRun() })
      : h('button', { type: 'button', className: 'big primary end', disabled: this.busy, onclick: () => this.fight() }, this.busy ? 'Waiting…' : 'End turn');
    end.title = 'Fight this round (Enter)';
    // Gold left that could still buy something: say so on the button, so a turn isn't wasted by mistake.
    if (!run.over && !this.busy && run.gold >= BUY_COST && (run.shop.length || run.item)) end.append(h('span', { className: 'left' }, `${run.gold} gold left`));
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
    if (u.look) f.append(h('span', { className: `tape ${u.look}`, title: `${lookDef(u.look).name} look` }));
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
    f.append(h('span', { className: 'pic' }, fitIcon(id, null, picH, this.col - 10)), h('span', { className: 'tag' }, 'Item'), h('span', { className: 'name' }, id));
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
        if (el && from) { fly(el, from); flew.add(a.slot); }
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
      if (!was || (was.emote !== u.emote && a.t !== 'move')) { if (!flew.has(i)) replay(el, 'pop'); return; }
      if (was.emote !== u.emote) return;
      if (u.copies > was.copies) {
        if (levelOf(u.copies) > levelOf(was.copies)) {
          replay(el, 'levelup');
          if (!calm) stars(el);
          this.float(el, `Level ${levelOf(u.copies)}!`, 'lvl');
        } else replay(el, 'merged');
      }
      const da = st.atk - was.atk;
      const dh = st.hp - was.hp;
      if (da > 0 || dh > 0) this.float(el, `+${Math.max(0, da)}/+${Math.max(0, dh)}`, 'gain');
    });
    if (a.t === 'buyItem') {
      const el = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${a.slot}"]`);
      if (el) replay(el, 'merged');
    }
    if (run.gold !== before.gold) {
      const g = this.els.top.querySelector<HTMLElement>('.stat.gold');
      if (g) window.setTimeout(() => replay(g, run.gold > before.gold ? 'up' : 'down'), a.t === 'sell' && !calm ? 380 : 0);
    }
  }

  /** A new shop: fresh notes slap down one after another (frozen ones stay put). */
  private animateShop() {
    this.els.shop.querySelectorAll<HTMLElement>('.fig:not(.frozen):not(.hole)').forEach((el, k) => {
      el.style.animationDelay = `${k * 60}ms`;
      replay(el, 'slap');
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
    const now = performance.now();
    const b = this.battle;
    if (!b || this.phase === 'shop') return;
    if (this.phase === 'battle' && now >= b.introEnd) {
      if (now - b.t0 >= this.frameLen(b.i) / b.speed) {
        if (b.i >= b.res.frames.length - 1) { this.paint(now); this.endBattle(); return; }
        // Remember where everyone stood, so the next frame slides from there.
        b.prevX = new Map(this.positions(b.res.frames[b.i]!).map((p) => [p.v.id, { x: p.x, y: p.y }]));
        b.i += 1;
        b.t0 = now;
        b.impacted = false;
        const nf = b.res.frames[b.i]!;
        const prev = b.res.frames[b.i - 1]!;
        const gone = prev.lines.flat().filter((v) => !nf.lines.flat().some((x) => x.id === v.id)).length;
        if (gone) audio.sfx('death');
        if (nf.actor !== null && nf.hits.some((x) => x.from === nf.actor)) audio.sfx('throw');
      }
    }
    this.paint(now);
  };

  /** How long a frame of the battle shows, at 1×: by what happens in it. */
  private frameLen(i: number) {
    const f = this.battle!.res.frames[i]!;
    const base = f.last ? 1500 : f.clash ? 860 : f.actor !== null ? 820 : f.note ? 640 : 320;
    return base * (i === this.battle!.finisher ? 2.2 : 1) + this.leadMs(i);
  }

  /** A new stage (start of battle, a new turn) gets its banner before the action. */
  private stageOf(i: number): string | null {
    const frames = this.battle!.res.frames;
    const f = frames[i]!;
    if (i === 0 || f.last) return null;
    const prev = frames[i - 1]!;
    if (f.turn === 0) return i === 1 ? 'Start of battle' : null;
    return f.turn !== prev.turn ? `Turn ${f.turn}` : null;
  }

  private leadMs(i: number) {
    return this.stageOf(i) ? 420 : 0;
  }

  /** Room for one fighter along its line: six a side, with a gap in the middle. */
  private slotW() {
    return Math.min(130, (this.w / 2 - 30) / 6.1);
  }

  /** Where each fighter of a frame stands (x, and y of the ground under it): yours left of the middle, front nearest it. */
  private positions(f: { lines: [FighterView[], FighterView[]] }) {
    const slotW = this.slotW();
    const out: { v: FighterView; side: 0 | 1; i: number; x: number; y: number }[] = [];
    const ground = Math.round(this.hgt * 0.64);
    f.lines.forEach((line, side) => line.forEach((v, i) => {
      const off = 8 + slotW / 2 + i * slotW;
      out.push({ v, side: side as 0 | 1, i, x: side === 0 ? this.w / 2 - off : this.w / 2 + off, y: ground });
    }));
    return out;
  }

  private paint(now: number) {
    const b = this.battle!;
    const c = this.els.canvas.getContext('2d')!;
    const { w, hgt } = this;
    const frames = b.res.frames;
    const f: Frame = frames[b.i]!;
    const prev = b.i > 0 ? frames[b.i - 1]! : null;
    const intro = now < b.introEnd;
    const introT = intro ? 1 - (b.introEnd - now) / (INTRO_MS / b.speed) : 1;
    const lead = this.leadMs(b.i) / b.speed;
    const len = this.frameLen(b.i) / b.speed;
    const el = intro ? 0 : Math.max(0, now - b.t0);
    // t: how far the frame's action is, 0 to 1, after its stage banner.
    const t = clamp01((el - lead) / Math.max(1, len - lead));
    const impactAt = f.clash ? 0.42 : f.actor !== null ? 0.5 : 0.25;
    const slotW = this.slotW();
    const unitH = Math.max(20, Math.min(118, slotW * 0.9, hgt * 0.3));
    const ground = Math.round(hgt * 0.64);

    // The moment things land: sparks, a shake, the hit sound. Once per frame.
    const pos = this.positions(f);
    const byId = new Map(pos.map((p) => [p.v.id, p]));
    const prevPos = prev ? new Map(this.positions(prev).map((p) => [p.v.id, p])) : new Map<number, ReturnType<VodScreen['positions']>[number]>();
    if (!intro && !b.impacted && t >= impactAt && (f.hits.length || f.clash)) {
      b.impacted = true;
      if (f.hits.some((x) => x.dmg > 0) || f.clash) { audio.sfx('hit'); b.shakeAt = now; }
      for (const hit of f.hits) {
        const p = byId.get(hit.id) ?? prevPos.get(hit.id);
        if (p) this.burst(b, p.x, p.y - unitH * 0.5, hit.dmg > 0 ? COLORS.gold : COLORS.blue, hit.dmg > 0 ? 10 : 5, now);
      }
      if (f.clash) this.burst(b, w / 2, ground - unitH * 0.5, COLORS.ink, 14, now);
    }
    const shake = now - b.shakeAt < 200 ? (1 - (now - b.shakeAt) / 200) * 5 : 0;

    // The paper is the stage's own background; the canvas only draws in ink on top.
    c.save();
    c.clearRect(0, 0, w, hgt);
    if (shake) c.translate(Math.sin(now * 0.09) * shake, Math.cos(now * 0.11) * shake * 0.6);
    // The blow that settles it: the camera leans in on the middle and back out.
    if (!intro && b.i === b.finisher) {
      const z = 1 + 0.16 * Math.sin(Math.PI * clamp01(t));
      c.translate(w / 2, ground - unitH * 0.5);
      c.scale(z, z);
      c.translate(-w / 2, -(ground - unitH * 0.5));
    }
    // The ground: a hand-drawn line with light pencil hatching under it.
    c.strokeStyle = COLORS.ink;
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.beginPath();
    for (let gx = 44; gx <= w - 10; gx += 12) {
      const gy = ground + 3 + Math.sin(gx * 0.05) * 1.2 + Math.sin(gx * 0.013) * 1.5;
      if (gx === 44) c.moveTo(gx, gy); else c.lineTo(gx, gy);
    }
    c.stroke();
    c.strokeStyle = COLORS.ink + '22';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let gx = 50; gx < w - 10; gx += 14) { c.moveTo(gx, ground + 10); c.lineTo(gx - 8, ground + 20); }
    c.stroke();

    // Knocked out since the last frame: thrown back off the board, spinning.
    if (prev && !intro) {
      const kt = clamp01(el / (520 / b.speed));
      for (const p of prevPos.values()) {
        if (byId.has(p.v.id) || kt >= 1) continue;
        const back = p.side === 0 ? -1 : 1;
        this.drawFighter(c, { ...p.v, hp: 0 }, p.x + back * kt * slotW * 1.6, p.y - (kt * 120 - kt * kt * 60), unitH, p.side, now,
          { alpha: 1 - kt, rot: back * kt * 5, flash: kt < 0.3 });
      }
      // "KO!" scrawled where it stood, and the count when one emote takes out several.
      const mt = clamp01(el / (1100 / b.speed));
      for (const ko of b.kos.get(b.i) ?? []) {
        const p = prevPos.get(ko.id);
        if (!p || mt >= 1) continue;
        koMark(c, p.x, p.y - unitH * 0.55 - mt * 18, 1 - mt * mt, mt, ko.combo);
      }
    }

    // Everyone in place: sliding up after a knockout, lunging in a clash, hopping when acting.
    const move = easeInOut(clamp01(t / 0.4));
    const winner = f.last ? b.res.winner : undefined;
    for (const p of pos) {
      const from = b.prevX.get(p.v.id) ?? p;
      let x = from.x + (p.x - from.x) * move;
      let y = p.y;
      let walking = move < 1 && Math.abs(p.x - from.x) > 1;
      if (intro) {
        const back = p.side === 0 ? -1 : 1;
        x = p.x + back * (w / 2 + 60) * (1 - easeOut(clamp01(introT * 1.15 - p.i * 0.04)));
        walking = true;
      }
      if (f.clash && p.i === 0 && !intro) {
        const toward = p.side === 0 ? 1 : -1;
        // Wind up, lunge to the middle, spring back.
        const k = t < 0.25 ? -0.25 * (t / 0.25) : t < impactAt ? -0.25 + 1.25 * easeIn((t - 0.25) / (impactAt - 0.25)) : 1 - easeOut((t - impactAt) / (1 - impactAt));
        x += toward * k * Math.max(8, Math.abs(w / 2 - p.x) - unitH * 0.45);
      }
      const acting = f.actor === p.v.id && !intro;
      if (acting) y -= Math.sin(clamp01(t / 0.5) * Math.PI) * 14;
      if (winner !== undefined && winner !== null && p.side === winner) y -= Math.abs(Math.sin((el / 1000) * Math.PI * 2.5 + p.i * 0.6)) * 12;
      if (acting) {
        // A glow under the one whose ability fires, like a card triggering.
        c.save();
        c.globalAlpha = 0.25 + 0.35 * Math.sin(clamp01(t) * Math.PI);
        c.fillStyle = COLORS.glow;
        c.beginPath();
        c.ellipse(x, p.y, unitH * 0.65, unitH * 0.17, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      const hit = f.hits.find((hh) => hh.id === p.v.id);
      const was = prevPos.get(p.v.id)?.v;
      const pulse = (changed: boolean) => (changed && t > impactAt * 0.8 ? 1 + 0.4 * Math.sin(clamp01((t - impactAt * 0.8) * 4) * Math.PI) : 1);
      this.drawFighter(c, p.v, x, y, unitH, p.side, now, {
        flash: !!hit && hit.dmg > 0 && t >= impactAt && t < impactAt + 0.18,
        acting, walking,
        pulse: [pulse(!!was && was.atk !== p.v.atk), pulse(!!was && was.hp !== p.v.hp)],
        // Until the hit lands, show the numbers from before it.
        shown: was && t < impactAt ? { atk: was.atk, hp: was.hp } : undefined,
      });
      // Floating numbers: damage once it lands, gains in green.
      if (!intro && t >= impactAt && hit) {
        const ft = clamp01((t - impactAt) / (1 - impactAt));
        floatText(c, hit.dmg > 0 ? `-${hit.dmg}` : 'blocked', x, y - unitH - 18 - ft * 22, hit.dmg > 0 ? COLORS.them : COLORS.blue, 1 - ft * 0.7, Math.max(13, unitH * 0.3));
      } else if (!intro && was && t > 0.15) {
        const da = p.v.atk - was.atk;
        const dh = p.v.hp - was.hp;
        if (da > 0 || dh > 0) {
          const ft = clamp01((t - 0.15) / 0.85);
          floatText(c, `+${Math.max(0, da)}/+${Math.max(0, dh)}`, x, y - unitH - 18 - ft * 22, COLORS.me, 1 - ft * 0.6, Math.max(12, unitH * 0.26));
        }
      }
    }

    // Shots in flight: the shooter's own emote, spinning, from it to what it hits.
    if (!intro) {
      const launch = f.clash ? 0.08 : 0.12;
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
          const px = sx + (dx - sx) * k;
          const py = sy + (dy - sy) * k - Math.sin(k * Math.PI) * arc;
          this.drawProjectile(c, src.v.emote, src.v.look, px, py, Math.max(14, unitH * 0.34), now);
        }
      }
    }

    this.drawParticles(c, b, now);

    // Words: a speech bubble over whoever acts, a caption for the rest, banners for stages.
    if (!intro && f.note) {
      const actor = f.actor !== null ? byId.get(f.actor) ?? prevPos.get(f.actor) : null;
      const a = clamp01(t * 5) * (1 - clamp01((t - 0.85) / 0.15));
      if (actor && !f.last) bubble(c, f.note, actor.x, actor.y - unitH - 30, w, a);
      else if (!f.last) caption(c, f.note, w / 2, 34, w, a);
    }
    const stage = intro ? `Round ${b.round}` : this.stageOf(b.i);
    if (stage) {
      const st = intro ? introT : clamp01(el / (lead + 520 / b.speed));
      banner(c, stage, intro ? `vs ${b.name}` : null, w / 2, hgt * 0.2, st);
    }
    if (f.last && !intro) {
      const text = b.res.winner === 0 ? 'You win!' : b.res.winner === 1 ? 'They win' : 'Draw';
      const col = b.res.winner === 0 ? COLORS.me : b.res.winner === 1 ? COLORS.them : COLORS.text;
      banner(c, text, null, w / 2, hgt * 0.2, clamp01(el / len) * 0.75, col);
    }
    c.font = `20px ${HAND}`;
    c.fillStyle = COLORS.me;
    c.textAlign = 'left';
    c.fillText('you', 50, hgt - 12);
    c.fillStyle = COLORS.them;
    c.textAlign = 'right';
    c.fillText(b.name, w - 12, hgt - 12);
    c.restore();
  }

  private burst(b: Watching, x: number, y: number, color: string, n: number, now: number) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const v = 0.08 + Math.random() * 0.14;
      b.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.06, t0: now, life: 380 + Math.random() * 200, color, r: 1.5 + Math.random() * 2 });
    }
  }

  private drawParticles(c: CanvasRenderingContext2D, b: Watching, now: number) {
    b.parts = b.parts.filter((p) => now - p.t0 < p.life);
    for (const p of b.parts) {
      const dt = now - p.t0;
      c.globalAlpha = 1 - dt / p.life;
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x + p.vx * dt, p.y + p.vy * dt + 0.00018 * dt * dt, p.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  private drawProjectile(c: CanvasRenderingContext2D, emote: string, look: Holiday | null, x: number, y: number, size: number, now: number) {
    const s = sprite(emote, look);
    c.save();
    c.translate(x, y);
    c.rotate(now / 90);
    if (s?.ready) {
      const ww = size * s.frameW / s.h;
      c.drawImage(s.img, (s.still ?? 0) * s.frameW, 0, s.frameW, s.h, -ww / 2, -size / 2, ww, size);
    } else {
      c.fillStyle = COLORS.gold;
      c.beginPath();
      c.arc(0, 0, size / 3, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  private drawFighter(c: CanvasRenderingContext2D, v: FighterView, x: number, ground: number, unitH: number, side: 0 | 1, now: number,
    o: { alpha?: number; flash?: boolean; acting?: boolean; walking?: boolean; rot?: number; pulse?: [number, number]; shown?: { atk: number; hp: number } } = {}) {
    const alpha = o.alpha ?? 1;
    const s = sprite(v.emote, v.look);
    let hh = v.role === 'heavy' ? unitH * 1.15 : unitH;
    // Wide pictures are kept to about one slot, so neighbours don't pile on each other.
    if (s?.ready) { const maxW = this.slotW() * 1.12; if (hh * s.frameW / s.h > maxW) hh = maxW * s.h / s.frameW; }
    c.save();
    c.globalAlpha = alpha;
    if (s?.ready) {
      const ww = hh * s.frameW / s.h;
      const j = TREMBLE.has(v.emote) ? tremble(now, v.id, hh) : { dx: 0, dy: 0, rot: 0 };
      c.save();
      c.translate(x + j.dx, ground + j.dy);
      if (o.rot) { c.translate(0, -hh / 2); c.rotate(o.rot); c.translate(0, hh / 2); }
      if (j.rot) c.rotate(j.rot);
      // Yours face right (toward the enemy), theirs left.
      if (mirrorFor(v.emote, side === 1, s)) c.scale(-1, 1);
      // Attacks play the whole strip; strips that also hold a walk loop it while sliding forward.
      const walk = WALK_FRAMES[v.emote];
      const fx = o.acting ? frameX(s, now, v.id)
        : o.walking && walk ? (walk[0] + (Math.floor(now / 100 + v.id) % (walk[1] - walk[0]))) * s.frameW
          : (s.still ?? 0) * s.frameW;
      // A little bob while walking.
      const bob = o.walking ? -Math.abs(Math.sin(now / 90 + v.id)) * hh * 0.06 : 0;
      c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh + bob, ww, hh);
      if (o.flash) {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * 0.7;
        c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh + bob, ww, hh);
      }
      c.restore();
    } else {
      c.fillStyle = side === 0 ? COLORS.me : COLORS.them;
      c.fillRect(x - hh / 3, ground - hh, hh * 0.66, hh);
    }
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
        c.drawImage(is.img, 0, 0, is.frameW, is.h, -iw / 2, -ih, iw, ih);
        c.restore();
      }
    }
    // Attack and health under it (they pulse when they change), level and status over it.
    // Attack on an orange starburst, health on a red heart, both outlined in ink: the board's stickers.
    const r = Math.max(7, Math.min(14, unitH * 0.2, (this.slotW() - 4) / 4));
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
    const fs = unitH < 40 ? 13 : 16;
    c.font = `${fs}px ${HAND}`;
    c.textAlign = 'center';
    let y = ground - hh - 6;
    if (v.level > 1) { c.fillStyle = COLORS.gold; c.fillText(`lv ${v.level}`, x, y); y -= fs; }
    if (v.status) { c.fillStyle = COLORS.status; c.fillText(STATUS_TAG[v.status]!, x, y); }
    c.restore();
  }
}

/* ------------------------------------------------------------ helpers */

function stat(cls: string, label: string, value: string, aria: string, tip: string) {
  const el = h('button', { type: 'button', className: `stat ${cls}` }, h('span', { className: 'label' }, label), h('b', {}, value));
  el.setAttribute('aria-label', `${aria}. ${tip}`);
  el.dataset.tip = tip;
  return el;
}

/** The emote's era as a die in the card's corner, like Super Auto Pets' tiers: one pip for Ancient, four for PRSEK. */
const DIE_PIPS = [[[2, 2]], [[1, 1], [3, 3]], [[1, 1], [2, 2], [3, 3]], [[1, 1], [1, 3], [3, 1], [3, 3]]];
function eraDie(era: number) {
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
  round: `Each round you shop, then your line fights someone else's line from the same round. New eras open in the shop on rounds ${ERA_ROUND.join(', ')}.`,
  lives: `Lose a battle and you lose a life. At 0 the run ends. A draw costs nothing.`,
  wins: `Win ${VOD_WINS} battles and the run is a highlight.`,
  gold: `You get ${VOD_GOLD} gold every round, and what you don't spend is gone. An emote or item costs ${BUY_COST}, a roll ${ROLL_COST}. Selling an emote gives back 1 gold per level.`,
  front: 'The emote on the right fights first, against the enemy front. When it falls, the next one steps up. Drag emotes to change the order.',
  shop: `Emotes and an item for sale this round. Drag one onto your line to buy it, or onto the same emote to merge. Freeze one to keep it for next round.`,
  help: `Buy emotes from the shop (${BUY_COST} gold), put them in your line, then End turn to fight. Three copies of an emote make level 2, six make level 3. The die in a card's corner is its era, 1 to ${AGES.length} (${AGES.map((a) => a.name).join(', ')}): later eras open in later rounds and hit harder. Classes: two or more Yee, Pepe, Christmas, Halloween or Pride emotes in your line switch on a bonus; the taped stripe on a card is its holiday look. Tap or hover anything to see what it does.`,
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
function snapshot(run: VodRun): Snap {
  return { gold: run.gold, team: run.team.map((u) => (u ? { emote: u.emote, copies: u.copies, ...unitStats(u) } : null)) };
}

/** Text with its numbers ("+1/+1", "3", "1/2/3") set in the number font, whose 4 and 1 read clearly. */
export function numbered(text: string): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const m of text.matchAll(/[+\u2212-]?\d+(?:\/[+\u2212-]?\d+)*/g)) {
    if (m.index! > at) out.push(text.slice(at, m.index));
    out.push(h('span', { className: 'n' }, m[0]));
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** An ability's text with its trigger in bold, plus what the keywords in it mean. */
function abilityText(text: string): HTMLElement[] {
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
function fitIcon(emote: string, look: Holiday | null, maxH: number, maxW: number) {
  const s = sprite(emote, look);
  const height = s ? Math.max(12, Math.min(maxH, Math.floor(maxW * s.h / s.frameW))) : maxH;
  return faceRight(emoteIcon(emote, look, height), emote, s);
}

/** A signature as an SVG of our own: only numbers and plain path commands go in. */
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
function seenDuos(): Set<string> {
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
  { round: 1, target: 'front', text: 'The emote on the right is your front: it fights first. Drag emotes along the line to change the order.', done: (a) => a.t === 'move' },
  { round: 1, target: 'roll', text: `Roll for a new shop (${ROLL_COST} gold). Freeze an offer to keep it for next round, or drag one of yours to Sell.`, done: (a) => a.t === 'roll' || a.t === 'freeze' || a.t === 'sell' },
  { round: 1, target: 'end', text: `End turn when you're ready: your line fights another one from the same round. ${VOD_WINS} wins finish the run; ${VOD_LIVES} losses end it.` },
  { round: 2, target: 'line', text: 'Three copies of an emote make level 2, six make level 3. Drop a copy from the shop onto it. Tap anything to see what it does.', done: (a) => a.t === 'buy' },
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

/** A saved run to continue, for the menu. */
export function savedRun(): { round: number; wins: number; lives: number } | null {
  const run = load();
  return run && !run.over ? { round: run.round, wins: run.wins, lives: run.lives } : null;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeIn = (x: number) => x ** 3;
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

/** Lines of text no wider than maxW. */
function wrapLines(c: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (c.measureText(test).width > maxW && line) { out.push(line); line = word; } else line = test;
  }
  if (line) out.push(line);
  return out;
}

/** What an emote's ability does, in a speech bubble over it. */
function bubble(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, alpha: number) {
  if (alpha <= 0) return;
  c.save();
  c.globalAlpha = alpha;
  const size = w < 700 ? 15 : 18;
  c.font = `${size}px ${HAND}`;
  const lines = wrapLines(c, text, Math.min(220, w * 0.4));
  const lw = Math.max(...lines.map((l) => c.measureText(l).width)) + 16;
  const lh = size + 1;
  const bh = lines.length * lh + 10;
  const bx = Math.max(6, Math.min(w - lw - 6, x - lw / 2));
  const by = Math.max(6, y - bh);
  // A comic speech bubble: white, outlined in ink, with its tail drawn into the outline.
  const tipX = Math.max(bx + 12, Math.min(bx + lw - 12, x));
  c.fillStyle = COLORS.card;
  c.strokeStyle = COLORS.ink;
  c.lineWidth = 2;
  c.lineJoin = 'round';
  c.beginPath();
  c.roundRect(bx, by, lw, bh, 10);
  c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(tipX - 7, by + bh - 1);
  c.lineTo(tipX + 2, by + bh + 9);
  c.lineTo(tipX + 6, by + bh - 1);
  c.fill();
  c.beginPath();
  c.moveTo(tipX - 7, by + bh);
  c.lineTo(tipX + 2, by + bh + 9);
  c.lineTo(tipX + 6, by + bh);
  c.stroke();
  c.fillStyle = COLORS.ink;
  c.textAlign = 'center';
  lines.forEach((l, k) => c.fillText(l, bx + lw / 2, by + 5 + size + k * lh - 2));
  c.restore();
}

/** A line about the battle that isn't one emote's doing. */
function caption(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, alpha: number) {
  if (alpha <= 0) return;
  c.save();
  c.globalAlpha = alpha;
  c.font = `${w < 700 ? 17 : 20}px ${HAND}`;
  c.textAlign = 'center';
  c.fillStyle = COLORS.text;
  wrapLines(c, text, w - 120).forEach((l, k) => c.fillText(l, x, y + k * 22));
  c.restore();
}

/** A stage of the battle in big letters: pops in, holds, fades. `t` runs 0 to 1. */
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

/** "KO!" in red marker with a scribbled star; "double KO!" and up for a streak. */
function koMark(c: CanvasRenderingContext2D, x: number, y: number, alpha: number, t: number, combo: number) {
  if (alpha <= 0) return;
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.rotate(-0.12);
  const k = t < 0.15 ? 0.6 + 0.4 * easeOut(t / 0.15) : 1;
  c.scale(k, k);
  c.strokeStyle = COLORS.them;
  c.lineWidth = 2.5;
  c.lineCap = 'round';
  c.beginPath();
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    c.moveTo(Math.cos(ang) * 22, Math.sin(ang) * 14 - 8);
    c.lineTo(Math.cos(ang) * 32, Math.sin(ang) * 21 - 8);
  }
  c.stroke();
  c.font = `30px ${HAND}`;
  c.textAlign = 'center';
  c.lineWidth = 5;
  c.lineJoin = 'round';
  c.strokeStyle = COLORS.paper;
  c.strokeText('KO!', 0, 0);
  c.fillStyle = COLORS.them;
  c.fillText('KO!', 0, 0);
  if (combo >= 2) {
    const word = combo === 2 ? 'double' : combo === 3 ? 'triple' : `${combo}x`;
    c.font = `20px ${HAND}`;
    c.strokeText(`${word} KO!`, 0, -36);
    c.fillStyle = COLORS.gold;
    c.fillText(`${word} KO!`, 0, -36);
  }
  c.restore();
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

function banner(c: CanvasRenderingContext2D, text: string, sub: string | null, x: number, y: number, t: number, color: string = COLORS.ink) {
  const a = t < 0.15 ? t / 0.15 : t > 0.8 ? (1 - t) / 0.2 : 1;
  if (a <= 0) return;
  const k = t < 0.15 ? 0.7 + 0.3 * easeOut(t / 0.15) : 1;
  c.save();
  c.globalAlpha = a;
  c.translate(x, y);
  c.scale(k, k);
  c.rotate(-0.03);
  c.font = `48px ${HAND}`;
  c.textAlign = 'center';
  // A highlighter swipe behind the words, then the words in marker.
  const tw = c.measureText(text).width;
  c.fillStyle = COLORS.mark;
  c.beginPath();
  c.roundRect(-tw / 2 - 12, -26, tw + 24, 30, 6);
  c.fill();
  c.fillStyle = color;
  c.fillText(text, 0, 0);
  if (sub) {
    c.font = `24px ${HAND}`;
    c.fillStyle = COLORS.them;
    c.fillText(sub, 0, 30);
  }
  c.restore();
}
