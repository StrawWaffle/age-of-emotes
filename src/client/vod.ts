/**
 * VOD mode, the async one, turn-based: shop between rounds, then watch your line fight
 * a line from someone else's run at the same round. For now the other side is always
 * a CPU line; saved lines from other players come with the server part.
 *
 * Shop: click an offer, then a slot, to buy it there (onto the same emote to merge).
 * Click a slot, then another, to move or merge. Dragging works too. Hover anything to
 * read what it does.
 */
import { AGES, lookDef } from '../sim/roster';
import {
  BUY_COST, cpuTeam, ERA_ROUND, finishRound, ITEM_COST, levelOf, MAX_COPIES, newRun, ROLL_COST, topEra, unitStats, vodApply,
  VodRunSchema, VOD_LIVES, VOD_WINS,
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

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

/** Mixes the run's seed and round into the seed of that round's CPU opponent. */
const opponentSeed = (run: VodRun) => (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.round * 7919) >>> 0;

const teamName = (t: 'yee' | 'pepe' | null) => (t === 'yee' ? 'Yee' : t === 'pepe' ? 'Pepe' : null);
/** "Yee · Christmas" style class tags. */
function tags(emote: string, look: Holiday | null) {
  return [teamName(vodDef(emote).team), look ? lookDef(look).name : null].filter(Boolean).join(' · ');
}

type Pick = { k: 'offer'; i: number } | { k: 'slot'; i: number } | { k: 'item' } | null;
type Watching = {
  res: BattleResult; result: RoundResult; name: string; round: number;
  /** Lives, wins and gold from before the round, so the top bar doesn't give the result away. */
  before: { lives: number; wins: number; gold: number };
  i: number; t0: number; speed: number; prevX: Map<number, number>;
};

export class VodScreen {
  private run: VodRun;
  private pick: Pick = null;
  private battle: Watching | null = null;
  private raf = 0;
  private els: {
    top: HTMLElement; shop: HTMLElement; team: HTMLElement; actions: HTMLElement; canvas: HTMLCanvasElement; banner: HTMLElement; help: HTMLElement; info: HTMLElement;
  };
  private keyHandler = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (this.battle) {
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); this.skipBattle(); }
      return;
    }
    if (e.key === 'r') this.act({ t: 'roll' });
    else if (e.key === 'f' && this.pick?.k === 'offer') this.act({ t: 'freeze', offer: this.pick.i });
    else if (e.key === 'f' && this.pick?.k === 'item') this.act({ t: 'freezeItem' });
    else if (e.key === 's' && this.pick?.k === 'slot') { this.act({ t: 'sell', slot: this.pick.i }); this.pick = null; this.draw(); }
    else if (e.key === 'Enter') this.fight();
    else if (e.key === 'Escape') { this.pick = null; this.draw(); }
  };
  private resize = () => this.sizeCanvas();

  constructor(private root: HTMLElement, private onExit: () => void, fresh = false) {
    const saved = fresh ? null : load();
    this.run = saved && !saved.over ? saved : newRun((Math.random() * 2 ** 32) >>> 0);
    root.replaceChildren();
    const top = h('div', { className: 'topbar vod-top' });
    const canvas = h('canvas', { className: 'vod-field' });
    canvas.setAttribute('aria-label', 'The battle');
    const banner = h('div', { className: 'vod-banner', hidden: true });
    banner.setAttribute('role', 'status');
    const stage = h('div', { className: 'vod-stage' }, canvas, banner);
    const shop = h('div', { className: 'vod-row vod-shop' });
    const team = h('div', { className: 'vod-row vod-team' });
    const actions = h('div', { className: 'vod-actions' });
    const info = h('p', { className: 'vod-info' });
    const help = h('p', { className: 'vod-help muted' });
    root.append(top, stage, h('div', { className: 'vod-board' }, h('h2', {}, 'Shop'), shop, h('h2', {}, 'Your line'), team, info, actions, help));
    this.els = { top, shop, team, actions, canvas, banner, help, info };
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
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('resize', this.resize);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private act(a: VodAction) {
    const why = vodApply(this.run, a);
    if (why) { this.flash(why); audio.sfx('deny'); }
    else { audio.sfx('train'); save(this.run); }
    this.draw();
    return !why;
  }

  private flash(msg: string) {
    this.els.help.textContent = msg;
    this.els.help.classList.add('warn');
  }

  /* ------------------------------------------------------------ shop */

  private clickOffer(i: number) {
    this.pick = this.pick?.k === 'offer' && this.pick.i === i ? null : { k: 'offer', i };
    this.draw();
  }

  private clickSlot(i: number) {
    const p = this.pick;
    if (p?.k === 'offer') {
      if (this.act({ t: 'buy', offer: p.i, slot: i })) this.pick = null;
    } else if (p?.k === 'item') {
      if (this.act({ t: 'buyItem', slot: i })) this.pick = null;
    } else if (p?.k === 'slot') {
      if (p.i === i) this.pick = null;
      else if (this.run.team[p.i]) { if (this.act({ t: 'move', from: p.i, to: i })) this.pick = null; }
      else this.pick = this.run.team[i] ? { k: 'slot', i } : null;
    } else if (this.run.team[i]) this.pick = { k: 'slot', i };
    this.draw();
  }

  private fight() {
    if (this.battle || this.run.over) return;
    if (this.run.team.every((u) => !u)) { this.flash('Buy at least one emote first.'); return; }
    const round = this.run.round;
    const before = { lives: this.run.lives, wins: this.run.wins, gold: this.run.gold };
    const { team: them, name } = cpuTeam(opponentSeed(this.run), round);
    this.pick = null;
    // The round is scored now (so a reload can't undo it); the screen then plays it back.
    const { result, battle } = finishRound(this.run, them as Team, name);
    save(this.run);
    this.battle = { res: battle, result, name, round, before, i: 0, t0: performance.now(), speed: 1, prevX: new Map() };
    this.els.banner.hidden = true;
    this.draw();
  }

  private skipBattle() {
    if (this.battle) this.endBattle();
  }

  private endBattle() {
    const b = this.battle!;
    this.battle = null;
    const r = b.result;
    const line = r.outcome === 'win' ? 'Round won' : r.outcome === 'loss' ? 'Round lost' : 'Draw';
    let more = '';
    if (this.run.over === 'won') more = ` ${VOD_WINS} wins: the run is a highlight.`;
    else if (this.run.over === 'lost') more = ` Out of lives after ${this.run.wins} wins.`;
    else if (ERA_ROUND.includes(this.run.round)) more = ` The ${AGES[topEra(this.run.round)]!.name} era opens in the shop.`;
    this.els.banner.textContent = `${line} against ${b.name}.${more}`;
    this.els.banner.className = `vod-banner ${r.outcome}`;
    this.els.banner.hidden = false;
    if (r.outcome !== 'draw') audio.sfx(r.outcome === 'win' ? 'victory' : 'defeat');
    this.draw();
  }

  /** What the hovered or picked thing does, under the line. */
  private explain(text: string | null) {
    this.els.info.textContent = text ?? '';
  }

  private unitText(u: { emote: string; look: Holiday | null; item: ItemId | null; copy?: string | null }) {
    const d = vodDef(u.emote);
    const tg = tags(u.emote, u.look);
    let t = `${u.look ? `${lookDef(u.look).name} ` : ''}${u.emote}: ${ROLE_NAME[d.role]}, ${AGES[d.era]!.name} era${tg ? `, ${tg}` : ''}. ${d.text}`;
    if (u.copy) t += ` Copying ${u.copy}: ${vodDef(u.copy).text}`;
    if (u.item) t += ` Holding ${u.item}: ${ITEMS.find((x) => x.id === u.item)!.text}`;
    return t;
  }

  private draw() {
    const run = this.run;
    const { top, shop, team, actions, help } = this.els;
    const busy = !!this.battle;
    audio.music(ERA_TRACKS[topEra(busy ? this.battle!.round : run.round)]!);

    const shown = busy ? this.battle!.before : run;
    top.replaceChildren(
      h('span', { className: 'live vod-tag' }, 'VOD'),
      h('span', { className: 'title' }, `Round ${busy ? this.battle!.round : run.round}`),
      h('span', { className: 'vod-stat' }, 'Lives ', h('b', {}, `${shown.lives}/${VOD_LIVES}`)),
      h('span', { className: 'vod-stat' }, 'Wins ', h('b', {}, `${shown.wins}/${VOD_WINS}`)),
      h('span', { className: 'vod-stat gold' }, 'Gold ', h('b', {}, String(shown.gold))),
      h('span', { className: 'spacer' }),
      ...(busy ? [this.speedButton(), h('button', { type: 'button', onclick: () => this.skipBattle() }, 'Skip')] : []),
      h('button', { type: 'button', onclick: () => this.onExit() }, 'Menu'),
    );

    // Shop.
    const offers = run.shop.map((o, i) => {
      const u: VodUnit = { emote: o.emote, copies: 1, look: o.look, item: null, atk: 0, hp: 0, copy: null };
      const owned = run.team.some((t) => t?.emote === o.emote && t.copies < MAX_COPIES);
      const card = this.card(u, 'offer');
      card.classList.toggle('on', this.pick?.k === 'offer' && this.pick.i === i);
      card.classList.toggle('frozen', o.frozen);
      card.classList.toggle('merge', owned);
      card.disabled = busy || !!run.over;
      card.title = `${BUY_COST} gold.${owned ? ' Buy it onto your copy to merge.' : ''} F freezes it.`;
      card.onclick = () => this.clickOffer(i);
      card.draggable = !busy;
      card.ondragstart = (e) => { e.dataTransfer!.setData('text/plain', `offer:${i}`); };
      const freeze = h('button', { type: 'button', className: 'freeze', textContent: o.frozen ? 'Frozen' : 'Freeze', disabled: busy || !!run.over });
      freeze.onclick = (e) => { e.stopPropagation(); this.act({ t: 'freeze', offer: i }); };
      return h('div', { className: 'vod-offer' }, card, freeze);
    });
    const item = run.item;
    if (item) {
      const def = ITEMS.find((x) => x.id === item.id)!;
      const card = h('button', { type: 'button', className: 'vod-card item' },
        fitIcon(item.id, null), h('b', {}, item.id), h('span', { className: 'stats ability' }, def.text), h('span', { className: 'stats cost' }, `${ITEM_COST} gold`));
      card.classList.toggle('on', this.pick?.k === 'item');
      card.classList.toggle('frozen', item.frozen);
      card.disabled = busy || !!run.over;
      card.title = 'A held item: pick it, then an emote. F freezes it.';
      card.onclick = () => { this.pick = this.pick?.k === 'item' ? null : { k: 'item' }; this.draw(); };
      card.onmouseenter = () => this.explain(`${item.id}, held item: ${def.text}`);
      card.draggable = !busy;
      card.ondragstart = (e) => { e.dataTransfer!.setData('text/plain', 'item'); };
      const freeze = h('button', { type: 'button', className: 'freeze', textContent: item.frozen ? 'Frozen' : 'Freeze', disabled: busy || !!run.over });
      freeze.onclick = (e) => { e.stopPropagation(); this.act({ t: 'freezeItem' }); };
      offers.push(h('div', { className: 'vod-offer vod-item' }, card, freeze));
    }
    shop.replaceChildren(...offers);

    // The line: slot 1 is the front, on the right, facing the enemy.
    const slotEls = run.team.map((u, i) => {
      const el = u ? this.card(u, 'slot') : h('button', { type: 'button', className: 'vod-card empty' }, h('span', { className: 'muted' }, 'Empty'));
      el.classList.toggle('on', this.pick?.k === 'slot' && this.pick.i === i);
      el.classList.toggle('target', (!!this.pick && this.pick.k !== 'slot') || (this.pick?.k === 'slot' && this.pick.i !== i));
      el.disabled = busy || !!run.over;
      el.onclick = () => this.clickSlot(i);
      el.setAttribute('aria-label', u ? `Slot ${i + 1}: ${u.emote}, level ${levelOf(u.copies)}` : `Slot ${i + 1}, empty`);
      if (u) {
        el.draggable = !busy;
        el.ondragstart = (e) => { e.dataTransfer!.setData('text/plain', `slot:${i}`); };
      }
      el.ondragover = (e) => e.preventDefault();
      el.ondrop = (e) => {
        e.preventDefault();
        const [k, n] = (e.dataTransfer!.getData('text/plain') || '').split(':');
        if (k === 'offer') this.act({ t: 'buy', offer: Number(n), slot: i });
        else if (k === 'item') this.act({ t: 'buyItem', slot: i });
        else if (k === 'slot') this.act({ t: 'move', from: Number(n), to: i });
        this.pick = null;
        this.draw();
      };
      return h('div', { className: 'vod-slot' }, h('span', { className: 'order' }, `${i + 1}`), el);
    });
    team.replaceChildren(h('div', { className: 'vod-lane' }, h('span', { className: 'lane-name' }, 'Back'), h('div', { className: 'slots' }, ...[...slotEls].reverse()), h('span', { className: 'lane-front' }, 'Front →')));

    // What the picked thing does.
    const p = this.pick;
    if (p?.k === 'slot' && run.team[p.i]) this.explain(this.unitText(run.team[p.i]!));
    else if (p?.k === 'offer' && run.shop[p.i]) this.explain(this.unitText({ ...run.shop[p.i]!, item: null }));
    else if (p?.k === 'item' && run.item) this.explain(`${run.item.id}, held item: ${ITEMS.find((x) => x.id === run.item!.id)!.text}`);
    else if (!busy) this.explain('Hover an emote or item to read what it does.');

    // Actions.
    const sel = this.pick?.k === 'slot' ? this.pick.i : -1;
    const sell = h('button', { type: 'button', textContent: sel >= 0 ? `Sell (+${levelOf(run.team[sel]!.copies)})` : 'Sell', disabled: busy || sel < 0 || !!run.over });
    sell.onclick = () => { if (sel >= 0) { this.act({ t: 'sell', slot: sel }); this.pick = null; this.draw(); } };
    const roll = h('button', { type: 'button', textContent: `Roll (${ROLL_COST})`, disabled: busy || run.gold < ROLL_COST || !!run.over });
    roll.onclick = () => this.act({ t: 'roll' });
    const go = h('button', { type: 'button', className: 'primary', textContent: 'Fight', disabled: busy || !!run.over });
    go.onclick = () => this.fight();
    const again = h('button', { type: 'button', className: 'primary', textContent: 'New run' });
    again.onclick = () => { this.run = newRun((Math.random() * 2 ** 32) >>> 0); save(this.run); this.els.banner.hidden = true; this.draw(); };
    actions.replaceChildren(roll, sell, h('span', { className: 'spacer' }), run.over ? again : go);

    help.classList.remove('warn');
    help.replaceChildren(busy
      ? `Watching round ${this.battle!.round} against ${this.battle!.name}. Space skips.`
      : run.over ? 'Run over. Start a new one whenever.'
        : this.pick?.k === 'offer' ? 'Now pick a slot: an empty one, or the same emote to merge.'
          : this.pick?.k === 'item' ? 'Now pick the emote to hold it.'
            : this.pick?.k === 'slot' ? 'Pick another slot to swap, or the same emote to merge. S sells.'
              : `Emotes cost ${BUY_COST}. Three copies make level 2, six make level 3. The front (slot 1) fights first; ranged emotes behind it chip the enemy front. R rolls, Enter fights.`);
  }

  private speedButton() {
    const b = this.battle!;
    const btn = h('button', { type: 'button', textContent: `${b.speed}×`, title: 'Battle speed' });
    btn.onclick = () => { b.speed = b.speed === 1 ? 2 : b.speed === 2 ? 4 : 1; btn.textContent = `${b.speed}×`; };
    return btn;
  }

  private card(u: VodUnit, where: 'offer' | 'slot') {
    const d = vodDef(u.emote);
    const st = unitStats(u);
    const level = levelOf(u.copies);
    const next = level === 1 ? 3 : level === 2 ? 6 : null;
    const tg = tags(u.emote, u.look);
    const card = h('button', { type: 'button', className: `vod-card era-${d.era}${u.look ? ` look-${u.look}` : ''}` },
      fitIcon(u.emote, u.look),
      h('b', {}, u.emote),
      h('span', { className: 'stats' }, h('span', { className: 'atk' }, String(st.atk)), ' / ', h('span', { className: 'hp' }, String(st.hp)), ` · ${ROLE_NAME[d.role]}`),
      h('span', { className: 'tags' }, tg || ' '),
    );
    card.append(h('span', { className: 'era' }, AGES[d.era]!.name));
    if (where === 'offer') card.append(h('span', { className: 'stats cost' }, `${BUY_COST} gold`));
    else {
      card.append(h('span', { className: 'lvl' }, `Lv ${level}`));
      card.append(h('span', { className: 'copies' }, next ? `${u.copies}/${next}` : 'max'));
      if (u.item) {
        const it = emoteIcon(u.item, null, 18);
        it.classList.add('held');
        card.append(it);
      }
    }
    card.onmouseenter = () => this.explain(this.unitText(u));
    return card;
  }

  /* ------------------------------------------------------------ battle canvas */

  private w = 0;
  private hgt = 0;
  private sizeCanvas() {
    const c = this.els.canvas;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(300, r.width);
    this.hgt = Math.max(160, r.height);
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.hgt * dpr);
    c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const b = this.battle;
    if (b) {
      const f = b.res.frames[b.i]!;
      const len = (f.note || f.hits.length || f.clash ? FRAME_MS : FRAME_MS / 3) / b.speed;
      if (now - b.t0 >= len) {
        if (b.i >= b.res.frames.length - 1) { this.paint(now); this.endBattle(); return; }
        // Remember where everyone stood, so the next frame slides from there.
        b.prevX = new Map(this.positions(f).map((p) => [p.v.id, p.x]));
        b.i += 1;
        b.t0 = now;
        const nf = b.res.frames[b.i]!;
        if (nf.clash || nf.hits.some((x) => x.dmg > 0)) audio.sfx('hit');
        if (nf.note.includes('fainted')) audio.sfx('death');
      }
    }
    this.paint(now);
  };

  /** Where each fighter of a frame stands: yours left of the middle, front nearest it. */
  private positions(f: { lines: [FighterView[], FighterView[]] }) {
    const cx = this.w / 2;
    const slotW = Math.min(104, (this.w / 2 - 40) / 6);
    const out: { v: FighterView; side: 0 | 1; i: number; x: number }[] = [];
    f.lines.forEach((line, side) => line.forEach((v, i) => {
      const off = 34 + slotW / 2 + i * slotW;
      out.push({ v, side: side as 0 | 1, i, x: side === 0 ? cx - off : cx + off });
    }));
    return out;
  }

  private paint(now: number) {
    const c = this.els.canvas.getContext('2d')!;
    const { w, hgt } = this;
    const b = this.battle;
    const era = topEra(b ? b.round : this.run.round);
    c.fillStyle = ERA_BG[era]!;
    c.fillRect(0, 0, w, hgt);
    c.fillStyle = '#ffffff10';
    const ground = hgt * 0.7;
    c.fillRect(0, ground + 2, w, 2);
    c.fillStyle = COLORS.me + '30';
    c.fillRect(0, 0, 6, hgt);
    c.fillStyle = COLORS.them + '30';
    c.fillRect(w - 6, 0, 6, hgt);
    const unitH = Math.min(58, Math.max(30, hgt * 0.2));

    if (!b) {
      // Between battles: your line, front nearest the middle.
      const lines: [FighterView[], FighterView[]] = [this.run.team.filter((u): u is VodUnit => !!u).map((u, i) => {
        const st = unitStats(u);
        return { id: i + 1, emote: u.emote, look: u.look, item: u.item, level: levelOf(u.copies), atk: st.atk, hp: st.hp, status: null, role: vodDef(u.emote).role };
      }), []];
      for (const p of this.positions({ lines })) this.drawFighter(c, p.v, p.x, ground, unitH, 0, now, 1, false);
      c.fillStyle = '#9a95a8';
      c.font = '13px Rubik, system-ui, sans-serif';
      c.textAlign = 'right';
      c.fillText(this.run.over ? 'Run over' : `Round ${this.run.round}: next up, a line from the same round`, w - 16, 22);
      return;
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
        this.drawFighter(c, { ...p.v, hp: 0 }, p.x, ground + t * 10, unitH, p.side, now, 1 - t, false);
      }
    }
    for (const p of pos) {
      const from = b.prevX.get(p.v.id) ?? p.x;
      let x = from + (p.x - from) * t;
      if (f.clash && p.i === 0) x += (p.side === 0 ? 1 : -1) * Math.sin(t * Math.PI) * 22;
      const acting = f.actor === p.v.id;
      const walking = t < 1 && Math.abs(p.x - from) > 1;
      const hit = f.hits.find((hh) => hh.id === p.v.id);
      this.drawFighter(c, p.v, x, ground - (acting ? Math.sin(t * Math.PI) * 10 : 0), unitH, p.side, now, 1, !!hit && hit.dmg > 0 && t < 0.5, acting, walking);
      if (hit) {
        c.globalAlpha = 1 - t * 0.6;
        c.fillStyle = hit.dmg > 0 ? '#ffffff' : '#9ad1ff';
        c.font = '700 16px "Share Tech Mono", monospace';
        c.textAlign = 'center';
        c.fillText(hit.dmg > 0 ? `-${hit.dmg}` : 'blocked', x, ground - unitH - 30 - t * 18);
        c.globalAlpha = 1;
      }
    }
    // What's happening, and who's who.
    c.font = '600 14px Rubik, system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = COLORS.text;
    if (f.note) c.fillText(f.note, w / 2, 24);
    c.font = '12px Rubik, system-ui, sans-serif';
    c.fillStyle = COLORS.me;
    c.textAlign = 'left';
    c.fillText('You', 14, hgt - 12);
    c.fillStyle = COLORS.them;
    c.textAlign = 'right';
    c.fillText(b.name, w - 14, hgt - 12);
  }

  private drawFighter(c: CanvasRenderingContext2D, v: FighterView, x: number, ground: number, unitH: number, side: 0 | 1, now: number, alpha: number, flash: boolean, acting = false, walking = false) {
    const s = sprite(v.emote, v.look);
    let hh = v.role === 'heavy' ? unitH * 1.2 : unitH;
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
        const ih = 20;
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
    const badge = (bx: number, text: string, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(bx, ground + 16, 10, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#140a1f';
      c.font = '700 12px "Share Tech Mono", monospace';
      c.textAlign = 'center';
      c.fillText(text, bx, ground + 20);
    };
    badge(x - 12, String(v.atk), COLORS.atk);
    badge(x + 12, String(Math.max(0, v.hp)), COLORS.hp);
    c.font = '600 11px Rubik, system-ui, sans-serif';
    c.textAlign = 'center';
    let y = ground - hh - 6;
    if (v.level > 1) { c.fillStyle = COLORS.gold; c.fillText(`Lv${v.level}`, x, y); y -= 13; }
    if (v.status) { c.fillStyle = '#c9b8ff'; c.fillText(STATUS_TAG[v.status]!, x, y); }
    c.restore();
  }
}

/** An emote picture at most 38 high and 70 wide, so wide ones fit the card. */
function fitIcon(emote: string, look: Holiday | null) {
  const s = sprite(emote, look);
  const height = s ? Math.min(38, Math.floor(70 * s.h / s.frameW)) : 38;
  const el = emoteIcon(emote, look, height);
  el.style.marginTop = `${38 - height}px`;
  return el;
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

