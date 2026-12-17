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
  BUY_COST, cpuTeam, ERA_ROUND, finishRound, ITEM_COST, levelOf, MAX_COPIES, newRun, ROLL_COST, STATUS_TEXT, topEra, unitStats,
  vodApply, vodRefusal, VodRunSchema, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type BattleResult, type FighterView, type Frame, type RoundResult, type Team, type VodAction, type VodRun, type VodUnit,
} from '../sim/vod';
import { ITEMS, VOD_ROSTER, vodDef, type ItemId } from '../sim/vod-roster';
import type { Holiday } from '../sim/schema';
import { emoteIcon } from './hud';
import { frameX, preload, sprite } from './sprites';
import { mirrorFor } from './facing';
import { TREMBLE, tremble, WALK_FRAMES } from './visuals';
import { audio, ERA_TRACKS } from './audio';

const SAVE_KEY = 'aoe-vod-run-v2';
const ROLE_NAME = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' } as const;
const COLORS = { me: '#7ad67a', them: '#f06a62', gold: '#f0d36b', text: '#ece9f3', atk: '#e0a23a', hp: '#d64a4a' };
const ERA_BG = ['#241b3a', '#0f2233', '#170c2b', '#1c0a0e'];
const STATUS_TAG: Record<string, string> = { muted: 'Muted', jaq: "JAQ'd", sus: 'Sus', cooked: 'Cooked' };
/** How long one step of the battle shows, at 1×. */
const FRAME_MS = 620;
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
  [/before attack/i, 'Before attack', 'just before it hits in a clash'],
  [/for good/i, 'For good', 'stays after the battle; other gains last one battle'],
  [/\bmuted?\b/i, 'Muted', STATUS_TEXT.muted.replace(/^Muted: /, '')],
  [/jaq/i, "JAQ'd", STATUS_TEXT.jaq.replace(/^JAQ'd: /, '')],
  [/\bsus\b/i, 'Sus', STATUS_TEXT.sus.replace(/^Sus: /, '')],
  [/cooked/i, 'Cooked', STATUS_TEXT.cooked.replace(/^Cooked: /, '')],
];

/** The classes, as the battle applies them (src/sim/vod.ts, classes() and endTurn()). */
const CLASSES: { name: string; tiers: number[]; count: (t: Team) => number; text: string }[] = [
  { name: 'Yee', tiers: [2, 4], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'yee').length, text: '2: Yee emotes +1/+1 at the start of battle. 4: +2/+2, and +1 attack for each enemy Pepe.' },
  { name: 'Pepe', tiers: [2, 4, 6], count: (t) => t.filter((u) => u && vodDef(u.emote).team === 'pepe').length, text: '2: Pepe emotes +1 health at the start of battle. 4: +1/+2. 6: +2/+3.' },
  { name: 'Christmas', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'christmas').length, text: '2: at the end of the shop turn a random Christmas emote gets +1 health for good. 4: every one does.' },
  { name: 'Halloween', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'halloween').length, text: '2: when a Halloween emote faints, 1 damage to the enemy front. 4: 2 damage.' },
  { name: 'Pride', tiers: [2, 4], count: (t) => t.filter((u) => u?.look === 'pride').length, text: '2: Pride emotes +2 attack at the start of battle. 4: +3/+3.' },
];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

/** Mixes the run's seed and round into the seed of that round's CPU opponent. */
const opponentSeed = (run: VodRun) => (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.round * 7919) >>> 0;

const teamName = (t: 'yee' | 'pepe' | null) => (t === 'yee' ? 'Yee' : t === 'pepe' ? 'Pepe' : null);
const itemDef = (id: ItemId) => ITEMS.find((x) => x.id === id)!;

/** Something you can pick up: a shop offer, the shop's item, or an emote in your line. */
type Src = { k: 'offer'; i: number } | { k: 'item' } | { k: 'slot'; i: number };
/** Where it can go. */
type Dest = { k: 'slot'; i: number } | { k: 'sell' } | { k: 'freeze' };
const srcKey = (s: Src) => (s.k === 'item' ? 'item' : `${s.k}:${s.i}`);
const sameSrc = (a: Src | null, b: Src | null) => !!a && !!b && srcKey(a) === srcKey(b);

type Watching = {
  res: BattleResult; result: RoundResult; name: string; round: number;
  /** Lives, wins and gold from before the round, so the top bar doesn't give the result away. */
  before: { lives: number; wins: number; gold: number };
  i: number; t0: number; speed: number; prevX: Map<number, { x: number; y: number }>;
};
type Press = {
  src: Src; el: HTMLElement; id: number; x0: number; y0: number;
  ghost: HTMLElement | null; timer: number; long: boolean; over: HTMLElement | null;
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
  private els: {
    top: HTMLElement; stage: HTMLElement; board: HTMLElement; classes: HTMLElement; line: HTMLElement; shop: HTMLElement;
    canvas: HTMLCanvasElement; result: HTMLElement; toast: HTMLElement; pop: HTMLElement; bar: HTMLElement;
  };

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

  constructor(private root: HTMLElement, private onExit: () => void, fresh = false) {
    const saved = fresh ? null : load();
    this.run = saved && !saved.over ? saved : newRun((Math.random() * 2 ** 32) >>> 0);
    save(this.run);
    root.replaceChildren();
    const top = h('div', { className: 'vod-top' });
    const classes = h('div', { className: 'vod-classes' });
    const line = h('div', { className: 'vod-line' });
    const shop = h('div', { className: 'vod-shop' });
    const board = h('div', { className: 'vod-board' },
      h('div', { className: 'vod-linewrap' }, classes, line),
      h('div', { className: 'vod-shopwrap' }, h('span', { className: 'label' }, 'Shop'), shop));
    const canvas = h('canvas', { className: 'vod-field' });
    canvas.setAttribute('aria-label', 'The battle');
    const result = h('div', { className: 'vod-result', hidden: true });
    result.setAttribute('role', 'status');
    const toast = h('p', { className: 'vod-toast' });
    toast.setAttribute('role', 'status');
    const pop = h('div', { className: 'vod-pop', hidden: true });
    const stage = h('div', { className: 'vod-stage' }, board, canvas, result, toast, pop);
    const bar = h('div', { className: 'vod-bar' });
    root.append(top, stage, bar);
    this.els = { top, stage, board, classes, line, shop, canvas, result, toast, pop, bar };
    // Tapping the board away from anything puts down what was picked.
    stage.addEventListener('pointerdown', (e) => {
      if (this.phase === 'shop' && !(e.target as HTMLElement).closest('.fig, .cell')) this.select(null);
    });
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('resize', this.resize);
    root.hidden = false;
    preload([...VOD_ROSTER.map((d) => d.emote), ...ITEMS.map((i) => i.id)]);
    this.sizeCanvas();
    this.draw();
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.endPress();
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.resize);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /* ------------------------------------------------------------ actions */

  private act(a: VodAction) {
    const before = snapshot(this.run);
    const why = vodApply(this.run, a);
    if (why) { this.toast(why); audio.sfx('deny'); this.draw(); return false; }
    audio.sfx('train');
    save(this.run);
    this.draw();
    this.animate(before, a);
    return true;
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
    if (a) this.act(a);
    else this.draw();
  }

  private select(src: Src | null) {
    this.pick = sameSrc(this.pick, src) ? null : src;
    this.draw();
    if (this.pick) this.showPop(this.pick);
    else this.hidePop();
  }

  /** A tap: pick a thing up, or put the picked thing where you tapped. */
  private tap(src: Src | null, slot: number | null) {
    const p = this.pick;
    if (p && slot !== null && !sameSrc(p, src)) {
      if (this.fits(p, slot)) { this.drop(p, { k: 'slot', i: slot }); this.hidePop(); return; }
      // Can't go there: an emote there gets picked instead; an empty spot says why.
      if (!src) {
        const a = this.actionFor(p, { k: 'slot', i: slot });
        if (a) { const why = vodRefusal(this.run, a); if (why) { this.toast(why); audio.sfx('deny'); } }
        return;
      }
    }
    if (src) this.select(src);
  }

  private fight() {
    if (this.phase !== 'shop' || this.run.over) return;
    if (this.run.team.every((u) => !u)) { this.toast('Put at least one emote in your line first.'); return; }
    const round = this.run.round;
    const before = { lives: this.run.lives, wins: this.run.wins, gold: this.run.gold };
    const { team: them, name } = cpuTeam(opponentSeed(this.run), round);
    this.pick = null;
    this.hidePop();
    // The round is scored now (so a reload can't undo it); the board then plays it back.
    const { result, battle } = finishRound(this.run, them as Team, name);
    save(this.run);
    this.battle = { res: battle, result, name, round, before, i: 0, t0: performance.now(), speed: this.battle?.speed ?? 1, prevX: new Map() };
    this.phase = 'battle';
    this.els.result.hidden = true;
    this.draw();
  }

  private endBattle() {
    const b = this.battle;
    if (!b || this.phase !== 'battle') return;
    b.i = b.res.frames.length - 1;
    b.t0 = performance.now() - 10_000;
    this.phase = 'result';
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
    res.replaceChildren(
      h('strong', {}, head),
      h('span', {}, `against ${b.name}`),
      h('span', { className: 'more' }, more),
      ...(era ? [h('span', { className: 'era-note' }, era)] : []),
      h('div', { className: 'row' }, ...buttons),
    );
    res.hidden = false;
    if (r.outcome !== 'draw') audio.sfx(r.outcome === 'win' ? 'victory' : 'defeat');
    this.draw();
    (buttons[0] as HTMLButtonElement).focus();
  }

  private continueRun() {
    this.battle = null;
    this.phase = 'shop';
    this.els.result.hidden = true;
    this.draw();
    this.animateShop();
  }

  private newRun() {
    this.run = newRun((Math.random() * 2 ** 32) >>> 0);
    save(this.run);
    this.continueRun();
  }

  private toast(msg: string) {
    const t = this.els.toast;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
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
      Object.assign(g.style, { width: `${r.width}px`, height: `${r.height}px` });
      document.body.append(g);
      p.ghost = g;
      p.el.classList.add('lifted');
      this.dragging = p.src;
      this.pick = null;
      this.draw();
    }
    p.ghost.style.transform = `translate(${e.clientX - p.ghost.offsetWidth / 2}px, ${e.clientY - p.ghost.offsetHeight * 0.6}px)`;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]') ?? null;
    if (under !== p.over) {
      p.over?.classList.remove('hover');
      under?.classList.add('hover');
      p.over = under;
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const over = p.over;
    const dragged = !!p.ghost;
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

  private endPress() {
    const p = this.press;
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onCancel);
    if (!p) return;
    clearTimeout(p.timer);
    p.ghost?.remove();
    p.over?.classList.remove('hover');
    p.el.classList.remove('lifted');
    this.press = null;
    this.dragging = null;
  }

  /* ------------------------------------------------------------ drawing the board */

  private draw() {
    const run = this.run;
    const { top, stage, board, canvas } = this.els;
    const watching = this.phase !== 'shop' && this.battle;
    audio.music(ERA_TRACKS[topEra(watching ? this.battle!.round : run.round)]!);
    stage.dataset.era = String(topEra(watching ? this.battle!.round : run.round));
    board.hidden = !!watching;
    canvas.hidden = !watching;

    // Top: the run.
    const shown = this.phase === 'battle' ? this.battle!.before : run;
    top.replaceChildren(
      h('button', { type: 'button', className: 'back', textContent: 'Menu', onclick: () => this.onExit() }),
      h('span', { className: 'round' }, `Round ${watching ? this.battle!.round : run.round}`),
      stat('lives', 'Lives', `${shown.lives}`, `${shown.lives} of ${VOD_LIVES} lives left`),
      stat('wins', 'Wins', `${shown.wins}/${VOD_WINS}`, `${shown.wins} of ${VOD_WINS} wins`),
      stat('gold', 'Gold', `${shown.gold}`, `${shown.gold} gold`),
      ...(watching ? [h('span', { className: 'vs' }, `vs ${this.battle!.name}`)] : []),
    );

    if (!watching) this.drawBoard();
    this.drawBar();
    if (watching) this.sizeCanvas();
  }

  private drawBoard() {
    const { stage } = this.els;
    // Column width: six slots across the board, then smaller until the line and the shop fit.
    const w = stage.clientWidth || 360;
    this.col = Math.max(48, Math.min(144, Math.floor((w - 24 - 5 * 8) / 6)));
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
      cell.append(h('span', { className: 'pos' }, i === 0 ? 'Front' : String(i + 1)));
      cells.push(cell);
    }
    line.replaceChildren(...cells);
    if (run.team.every((u) => !u) && !moving) {
      line.append(h('p', { className: 'hint' }, 'Drag an emote from the shop onto your line, or tap it and then a spot. The front, on the right, fights first.'));
    }

    // Classes: how many of each you have, and what they do.
    classes.replaceChildren(...CLASSES.map((c) => {
      const n = c.count(run.team);
      const tier = c.tiers.filter((t) => n >= t).length;
      const el = h('span', { className: `cls${tier ? ' on' : ''}${n ? '' : ' none'}`, title: `${c.name}: ${c.text}` },
        h('b', {}, c.name), ' ', h('span', { className: 'n' }, `${n}/${c.tiers.find((t) => t > n) ?? c.tiers.at(-1)}`));
      return el;
    }));

    // Shop.
    const offers = run.shop.map((o, i) => {
      const u: VodUnit = { emote: o.emote, copies: 1, look: o.look, item: null, atk: 0, hp: 0, copy: null };
      const f = this.unitFig(u, { k: 'offer', i });
      f.classList.toggle('frozen', o.frozen);
      f.classList.toggle('poor', run.gold < BUY_COST);
      f.classList.toggle('pair', run.team.some((t) => t?.emote === o.emote && t.copies < MAX_COPIES));
      f.append(h('span', { className: 'cost' }, String(BUY_COST)));
      return f;
    });
    if (run.item) {
      const f = this.itemFig(run.item.id);
      f.classList.toggle('frozen', run.item.frozen);
      f.classList.toggle('poor', run.gold < ITEM_COST);
      offers.push(f);
    }
    shop.replaceChildren(...offers);
  }

  private drawBar() {
    const run = this.run;
    const bar = this.els.bar;
    if (this.phase !== 'shop') {
      const b = this.battle!;
      const speed = h('button', { type: 'button', className: 'big', textContent: `${b.speed}×`, title: 'Battle speed' });
      speed.onclick = () => { b.speed = b.speed === 1 ? 2 : b.speed === 2 ? 4 : 1; speed.textContent = `${b.speed}×`; };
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
      : h('button', { type: 'button', className: 'big primary end', textContent: 'End turn', onclick: () => this.fight() });
    end.title = 'Fight this round (Enter)';
    bar.replaceChildren(roll, zone, h('span', { className: 'spacer' }), end);
  }

  /** An emote in the line or the shop: picture, attack and health, level. */
  private unitFig(u: VodUnit, src: Src) {
    const st = unitStats(u);
    const level = levelOf(u.copies);
    const f = h('div', { className: `fig${u.look ? ` look-${u.look}` : ''}` });
    f.dataset.src = srcKey(src);
    f.tabIndex = 0;
    f.setAttribute('role', 'button');
    f.setAttribute('aria-label', `${u.look ? `${lookDef(u.look).name} ` : ''}${u.emote}, ${st.atk} attack, ${st.hp} health${src.k === 'slot' ? `, level ${level}` : `, ${BUY_COST} gold`}`);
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
    if (u.item) pic.append(Object.assign(emoteIcon(u.item, null, Math.round(picH * 0.42)), { className: 'held' }));
    f.append(pic,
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
    f.append(h('span', { className: 'pic' }, fitIcon(id, null, picH, this.col - 10)), h('span', { className: 'stats tag' }, 'Item'), h('span', { className: 'name' }, id), h('span', { className: 'cost' }, String(ITEM_COST)));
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
      body = popUnit(u, src.k === 'offer');
    }
    pop.replaceChildren(...body);
    pop.hidden = false;
    pop.classList.toggle('pinned', pinned);
    // Next to the thing, inside the board: above it when there's room, else below.
    const el = this.els.stage.querySelector<HTMLElement>(`[data-src="${srcKey(src)}"]`);
    const sr = this.els.stage.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let x = r.left - sr.left + r.width / 2 - pw / 2;
    x = Math.max(6, Math.min(sr.width - pw - 6, x));
    let y = r.top - sr.top - ph - 8;
    if (y < 6) y = Math.min(sr.height - ph - 6, r.bottom - sr.top + 8);
    pop.style.left = `${x}px`;
    pop.style.top = `${Math.max(6, y)}px`;
  }

  private hidePop() {
    this.els.pop.hidden = true;
  }

  /* ------------------------------------------------------------ feedback */

  /** After an action: new emotes pop in, merges flash, gains float up. */
  private animate(before: Snap, a: VodAction) {
    const run = this.run;
    run.team.forEach((u, i) => {
      const was = before.team[i];
      const el = this.els.line.querySelector<HTMLElement>(`[data-src="slot:${i}"]`);
      if (!u || !el) return;
      const st = unitStats(u);
      if (!was || (was.emote !== u.emote && a.t !== 'move')) { replay(el, 'pop'); return; }
      if (was.emote !== u.emote) return;
      if (u.copies > was.copies) {
        replay(el, 'merged');
        if (levelOf(u.copies) > levelOf(was.copies)) this.float(el, `Level ${levelOf(u.copies)}!`, 'lvl');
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
      if (g) replay(g, run.gold > before.gold ? 'up' : 'down');
    }
    if (a.t === 'sell') this.toast(`Sold for ${run.gold - before.gold} gold.`);
  }

  private animateShop() {
    this.els.shop.querySelectorAll<HTMLElement>('.fig:not(.frozen)').forEach((el, k) => {
      el.style.animationDelay = `${k * 40}ms`;
      replay(el, 'pop');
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
    if (this.phase === 'battle') {
      const f = b.res.frames[b.i]!;
      const len = (f.note || f.hits.length || f.clash ? FRAME_MS : FRAME_MS / 3) / b.speed;
      if (now - b.t0 >= len) {
        if (b.i >= b.res.frames.length - 1) { this.endBattle(); return; }
        // Remember where everyone stood, so the next frame slides from there.
        b.prevX = new Map(this.positions(f).map((p) => [p.v.id, { x: p.x, y: p.y }]));
        b.i += 1;
        b.t0 = now;
        const nf = b.res.frames[b.i]!;
        if (nf.clash || nf.hits.some((x) => x.dmg > 0)) audio.sfx('hit');
        if (nf.note.includes('fainted')) audio.sfx('death');
      }
    }
    this.paint(now);
  };

  /** On a tall screen the lines stand one above the other: theirs on top, fronts meeting in the middle. */
  private tall() {
    return this.hgt > this.w * 1.15;
  }

  /** Room for one fighter along its line: six a side, with a gap in the middle. */
  private slotW() {
    return this.tall() ? Math.min(110, (this.hgt / 2 - 40) / 6) : Math.min(130, (this.w / 2 - 24) / 6);
  }

  /** Where each fighter of a frame stands (x, and y of the ground under it). */
  private positions(f: { lines: [FighterView[], FighterView[]] }) {
    const slotW = this.slotW();
    const out: { v: FighterView; side: 0 | 1; i: number; x: number; y: number }[] = [];
    const tall = this.tall();
    const ground = Math.round(this.hgt * 0.62);
    f.lines.forEach((line, side) => line.forEach((v, i) => {
      if (tall) {
        // Yours below the middle, front at the top of your half; theirs mirrored above.
        const off = 18 + i * slotW;
        const y = side === 0 ? this.hgt / 2 + off + slotW * 0.62 : this.hgt / 2 - off - slotW * 0.38;
        out.push({ v, side: side as 0 | 1, i, x: this.w / 2, y });
      } else {
        const off = 14 + slotW / 2 + i * slotW;
        out.push({ v, side: side as 0 | 1, i, x: side === 0 ? this.w / 2 - off : this.w / 2 + off, y: ground });
      }
    }));
    return out;
  }

  private paint(now: number) {
    const b = this.battle!;
    const c = this.els.canvas.getContext('2d')!;
    const { w, hgt } = this;
    c.fillStyle = ERA_BG[topEra(b.round)]!;
    c.fillRect(0, 0, w, hgt);
    const tall = this.tall();
    const slotW = this.slotW();
    const unitH = tall ? Math.max(22, Math.min(64, slotW * 0.8)) : Math.max(24, Math.min(84, slotW * 0.66, hgt * 0.2));
    if (!tall) {
      c.fillStyle = '#ffffff10';
      c.fillRect(0, Math.round(hgt * 0.62) + 2, w, 2);
      c.fillStyle = COLORS.me + '22';
      c.fillRect(0, 0, w / 2, 3);
      c.fillStyle = COLORS.them + '22';
      c.fillRect(w / 2, 0, w / 2, 3);
    } else {
      c.fillStyle = '#ffffff10';
      c.fillRect(0, hgt / 2, w, 2);
    }

    const f: Frame = b.res.frames[b.i]!;
    const len = (f.note || f.hits.length || f.clash ? FRAME_MS : FRAME_MS / 3) / b.speed;
    const t = Math.min(1, (now - b.t0) / Math.min(260, len));
    const pos = this.positions(f);
    const here = new Set(pos.map((p) => p.v.id));
    // Fainted since the last frame: fade out where they stood.
    const prev = b.i > 0 ? b.res.frames[b.i - 1]! : null;
    if (prev) {
      for (const p of this.positions(prev)) {
        if (here.has(p.v.id)) continue;
        this.drawFighter(c, { ...p.v, hp: 0 }, p.x, p.y + t * 10, unitH, p.side, now, 1 - t, false);
      }
    }
    for (const p of pos) {
      const from = b.prevX.get(p.v.id) ?? p;
      let x = from.x + (p.x - from.x) * t;
      let ground = from.y + (p.y - from.y) * t;
      // The fronts lunge at each other in a clash.
      const lunge = f.clash && p.i === 0 ? (p.side === 0 ? 1 : -1) * Math.sin(t * Math.PI) * Math.min(22, slotW * 0.3) : 0;
      if (tall) ground -= lunge;
      else x += lunge;
      const acting = f.actor === p.v.id;
      const walking = t < 1 && Math.hypot(p.x - from.x, p.y - from.y) > 1;
      const hit = f.hits.find((hh) => hh.id === p.v.id);
      if (acting) {
        // The one whose ability fires gets a glow under it, like a card triggering.
        c.save();
        c.globalAlpha = 0.35 + 0.25 * Math.sin(t * Math.PI);
        c.fillStyle = COLORS.gold;
        c.beginPath();
        c.ellipse(x, ground, unitH * 0.6, unitH * 0.16, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      this.drawFighter(c, p.v, x, ground - (acting ? Math.sin(t * Math.PI) * 10 : 0), unitH, p.side, now, 1, !!hit && hit.dmg > 0 && t < 0.5, acting, walking);
      if (hit) {
        c.globalAlpha = 1 - t * 0.6;
        c.fillStyle = hit.dmg > 0 ? '#ffffff' : '#9ad1ff';
        c.font = `700 ${Math.round(Math.max(12, unitH * 0.3))}px "Share Tech Mono", monospace`;
        c.textAlign = 'center';
        c.fillText(hit.dmg > 0 ? `-${hit.dmg}` : 'blocked', x, ground - unitH - 26 - t * 18);
        c.globalAlpha = 1;
      }
    }
    // What's happening, and who's who.
    c.font = `600 ${w < 600 ? 13 : 15}px Rubik, system-ui, sans-serif`;
    c.textAlign = 'center';
    c.fillStyle = COLORS.text;
    if (f.note) wrapText(c, f.note, w / 2, 30, w - 32, 18);
    c.font = '12px Rubik, system-ui, sans-serif';
    c.fillStyle = COLORS.me;
    c.textAlign = 'left';
    c.fillText('You', 12, hgt - 12);
    c.fillStyle = COLORS.them;
    c.textAlign = tall ? 'left' : 'right';
    c.fillText(b.name, tall ? 12 : w - 12, tall ? 64 : hgt - 12);
  }

  private drawFighter(c: CanvasRenderingContext2D, v: FighterView, x: number, ground: number, unitH: number, side: 0 | 1, now: number, alpha: number, flash: boolean, acting = false, walking = false) {
    const s = sprite(v.emote, v.look);
    let hh = v.role === 'heavy' ? unitH * 1.15 : unitH;
    if (s?.ready && s.frameW / s.h > 1.6) hh = hh * 1.6 * s.h / s.frameW;
    c.save();
    c.globalAlpha = alpha;
    if (s?.ready) {
      const ww = hh * s.frameW / s.h;
      const j = TREMBLE.has(v.emote) ? tremble(now, v.id, hh) : { dx: 0, dy: 0, rot: 0 };
      c.save();
      c.translate(x + j.dx, ground + j.dy);
      if (j.rot) c.rotate(j.rot);
      // Yours face right (toward the enemy), theirs left.
      if (mirrorFor(v.emote, side === 1, s)) c.scale(-1, 1);
      // Attacks play the whole strip; strips that also hold a walk loop it while sliding forward.
      const walk = WALK_FRAMES[v.emote];
      const fx = acting ? frameX(s, now, v.id)
        : walking && walk ? (walk[0] + (Math.floor(now / 100 + v.id) % (walk[1] - walk[0]))) * s.frameW
          : (s.still ?? 0) * s.frameW;
      c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh, ww, hh);
      if (flash) {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * 0.6;
        c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh, ww, hh);
      }
      c.restore();
    } else {
      c.fillStyle = side === 0 ? COLORS.me : COLORS.them;
      c.fillRect(x - hh / 3, ground - hh, hh * 0.66, hh);
    }
    // The held item, in front of it at hand height, facing the same way it does.
    if (v.item) {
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
    // Attack and health under it, level and status over it.
    // On a tall screen they go beside it, so the lines stay short.
    const r = Math.max(8, Math.min(11, unitH * 0.19));
    const badge = (bx: number, by: number, text: string, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(bx, by, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#140a1f';
      c.font = `700 ${Math.round(r * 1.15)}px "Share Tech Mono", monospace`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, bx, by + 1);
      c.textBaseline = 'alphabetic';
    };
    if (this.tall()) {
      const bx = x + Math.max(hh, 30) * 0.75 + r + 8;
      badge(bx, ground - hh / 2, String(v.atk), COLORS.atk);
      badge(bx + 2 * r + 2, ground - hh / 2, String(Math.max(0, v.hp)), COLORS.hp);
    } else {
      badge(x - r - 1, ground + r + 6, String(v.atk), COLORS.atk);
      badge(x + r + 1, ground + r + 6, String(Math.max(0, v.hp)), COLORS.hp);
    }
    c.font = `600 ${unitH < 36 ? 9 : 11}px Rubik, system-ui, sans-serif`;
    c.textAlign = 'center';
    let y = ground - hh - 6;
    if (this.tall()) { c.textAlign = 'right'; x -= Math.max(hh, 30) * 0.75 + 8; y = ground - hh / 2 + 4; }
    if (v.level > 1) { c.fillStyle = COLORS.gold; c.fillText(`Lv${v.level}`, x, y); y -= 13; }
    if (v.status) { c.fillStyle = '#c9b8ff'; c.fillText(STATUS_TAG[v.status]!, x, y); }
    c.restore();
  }
}

/* ------------------------------------------------------------ helpers */

function stat(cls: string, label: string, value: string, aria: string) {
  const el = h('span', { className: `stat ${cls}` }, h('span', { className: 'label' }, label), h('b', {}, value));
  el.setAttribute('aria-label', aria);
  return el;
}

/** Restart a one-shot CSS animation. */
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

/** An ability's text with its trigger in bold, plus what the keywords in it mean. */
function abilityText(text: string): HTMLElement[] {
  const m = /^([^:]{2,40}):\s*(.*)$/.exec(text);
  const p = h('p', { className: 'ability' });
  if (m) p.append(h('b', {}, `${m[1]}:`), ` ${m[2]}`);
  else p.append(text);
  const words = KEYWORDS.filter(([re]) => re.test(text));
  if (!words.length) return [p];
  return [p, h('ul', { className: 'gloss' }, ...words.map(([, name, mean]) => h('li', {}, h('b', {}, name), `: ${mean}.`)))];
}

function popUnit(u: VodUnit, offer: boolean): HTMLElement[] {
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
  const next = level === 1 ? 3 : level === 2 ? 6 : null;
  out.push(h('p', { className: 'foot' }, offer
    ? `${BUY_COST} gold. Put it on the same emote to merge: 3 copies make level 2, 6 make level 3.`
    : next ? `Level ${level}: ${u.copies}/${next} copies to level ${level + 1}. Sells for ${level}.` : `Level 3, the most. Sells for 3.`));
  return out;
}

function popItem(id: ItemId, cost: number): HTMLElement[] {
  return [
    h('div', { className: 'head' }, fitIcon(id, null, 40, 64), h('div', {}, h('b', { className: 'title' }, id), h('span', { className: 'tags' }, 'Held item'))),
    ...abilityText(itemDef(id).text),
    h('p', { className: 'foot' }, `${cost} gold. Give it to an emote in your line; it replaces what that emote held.`),
  ];
}

/** An emote picture at most `maxH` high and `maxW` wide, so wide ones fit. */
function fitIcon(emote: string, look: Holiday | null, maxH: number, maxW: number) {
  const s = sprite(emote, look);
  const height = s ? Math.max(12, Math.min(maxH, Math.floor(maxW * s.h / s.frameW))) : maxH;
  return emoteIcon(emote, look, height);
}

function wrapText(c: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (c.measureText(test).width > maxW && line) { c.fillText(line, x, y); y += lh; line = w; }
    else line = test;
  }
  if (line) c.fillText(line, x, y);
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
