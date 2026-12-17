/**
 * VOD mode, the async one: shop between rounds, then watch your lineup fight a lineup
 * from someone else's run at the same round. For now the other side is always a CPU
 * lineup; saved lineups from other players come with the server part.
 *
 * Shop: click an offer, then a slot, to buy it there (onto the same emote to merge).
 * Click a slot, then another, to move or merge. Dragging works too.
 */
import { AGES, ROLES } from '../sim/roster';
import {
  BUY_COST, cpuTeam, ERA_ROUND, fighterStats, ITEM_COST, laneOf, levelOf, MAX_COPIES, newBattle, battleStep, battleOver, battleResult,
  finishRound, newRun, roleOf, ROLL_COST, topEra, vodApply, VOD_ITEMS, VOD_LANE, VOD_LIVES, VOD_SLOTS, VOD_WINS,
  type BattleState, type Lanes, type Team, type VodAction, type VodRun, type VodUnit,
} from '../sim/vod';
import { emoteIcon } from './hud';
import { frameX, preload, sprite } from './sprites';
import { mirrorFor } from './facing';
import { TREMBLE, WALK_FRAMES, tremble } from './visuals';
import { audio, ERA_TRACKS } from './audio';

const SAVE_KEY = 'aoe-vod-run';
const ROLE_NAME = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' } as const;
const COLORS = { me: '#7ad67a', them: '#f06a62', gold: '#f0d36b', text: '#ece9f3' };
const LANE_COLORS = ['#241b3a', '#0f2233', '#170c2b', '#1c0a0e'];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

/** Mixes the run's seed and round into the seed of that round's CPU opponent. */
const opponentSeed = (run: VodRun) => (Math.imul(run.seed ^ 0x9e3779b9, 31) + run.round * 7919) >>> 0;

type Pick = { k: 'offer'; i: number } | { k: 'slot'; i: number } | { k: 'item' } | null;

export class VodScreen {
  private run: VodRun;
  private pick: Pick = null;
  private battle: { s: BattleState; them: Team; name: string; acc: number; last: number; speed: number; seen: Map<number, { hp: number; hitAt: number }>; shots: { from: number; to: number; lane: number; t: number; side: 0 | 1 }[]; floats: { x: number; lane: number; text: string; t: number; color: string }[] } | null = null;
  private raf = 0;
  private els: {
    top: HTMLElement; shop: HTMLElement; team: HTMLElement; actions: HTMLElement; canvas: HTMLCanvasElement; banner: HTMLElement; help: HTMLElement;
  };
  private keyHandler = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (this.battle) {
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); this.skipBattle(); }
      return;
    }
    if (e.key === 'r') this.act({ t: 'roll' });
    else if (e.key === 'f' && this.pick?.k === 'offer') this.act({ t: 'freeze', offer: this.pick.i });
    else if (e.key === 's' && this.pick?.k === 'slot') { this.act({ t: 'sell', slot: this.pick.i }); this.pick = null; this.draw(); }
    else if (e.key === 'Enter') this.fight();
    else if (e.key === 'Escape') { this.pick = null; this.draw(); }
  };
  private resize = () => this.sizeCanvas();

  constructor(private root: HTMLElement, private onExit: () => void, lanes: Lanes, fresh = false) {
    const saved = fresh ? null : load();
    this.run = saved && saved.lanes === lanes && !saved.over ? saved : newRun((Math.random() * 2 ** 32) >>> 0, lanes);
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
    const help = h('p', { className: 'vod-help muted' });
    root.append(top, stage, h('div', { className: 'vod-board' }, h('h2', {}, 'Shop'), shop, h('h2', {}, 'Your lineup'), team, actions, help));
    this.els = { top, shop, team, actions, canvas, banner, help };
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('resize', this.resize);
    root.hidden = false;
    preload(AGES.flatMap((a) => [...a.pool.melee, ...a.pool.ranged, ...a.pool.heavy]));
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
    if (this.pick?.k === 'offer' && this.pick.i === i) this.pick = null;
    else this.pick = { k: 'offer', i };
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
    const { team, name } = cpuTeam(opponentSeed(this.run), this.run.round, this.run.lanes);
    this.pick = null;
    this.battle = {
      s: newBattle(this.run.team, team, this.run.lanes), them: team, name, acc: 0, last: performance.now(), speed: 1,
      seen: new Map(), shots: [], floats: [],
    };
    this.els.banner.hidden = true;
    this.draw();
  }

  private skipBattle() {
    const b = this.battle;
    if (!b) return;
    while (!battleOver(b.s)) battleStep(b.s);
    this.endBattle();
  }

  private endBattle() {
    const b = this.battle!;
    const shown = battleResult(b.s);
    const { result } = finishRound(this.run, b.them, b.name);
    // The replayed result and the one just watched come from the same rules.
    if (shown.winner !== (result.outcome === 'win' ? 0 : result.outcome === 'loss' ? 1 : null)) console.warn('VOD battle replay differs');
    save(this.run);
    this.battle = null;
    const line = result.outcome === 'win' ? 'Round won' : result.outcome === 'loss' ? 'Round lost' : 'Draw';
    const lanes = this.run.lanes === 3 ? ` (lanes ${result.lanes.map((w) => (w === 0 ? 'W' : w === 1 ? 'L' : '–')).join(' ')})` : '';
    let more = '';
    if (this.run.over === 'won') more = ` ${VOD_WINS} wins: the run is a highlight.`;
    else if (this.run.over === 'lost') more = ` Out of lives after ${this.run.wins} wins.`;
    else if (ERA_ROUND.includes(this.run.round)) more = ` The ${AGES[topEra(this.run.round)]!.name} era opens in the shop.`;
    this.els.banner.textContent = `${line} against ${b.name}${lanes}.${more}`;
    this.els.banner.className = `vod-banner ${result.outcome}`;
    this.els.banner.hidden = false;
    if (result.outcome !== 'draw') audio.sfx(result.outcome === 'win' ? 'victory' : 'defeat');
    this.draw();
  }

  private draw() {
    const run = this.run;
    const { top, shop, team, actions, help } = this.els;
    const busy = !!this.battle;
    audio.music(ERA_TRACKS[topEra(run.round)]!);

    top.replaceChildren(
      h('span', { className: 'live vod-tag' }, 'VOD'),
      h('span', { className: 'title' }, `Round ${run.round}`),
      h('span', { className: 'vod-stat' }, 'Lives ', h('b', {}, `${run.lives}/${VOD_LIVES}`)),
      h('span', { className: 'vod-stat' }, 'Wins ', h('b', {}, `${run.wins}/${VOD_WINS}`)),
      h('span', { className: 'vod-stat gold' }, 'Gold ', h('b', {}, String(run.gold))),
      h('span', { className: 'muted' }, run.lanes === 1 ? 'One lane' : 'Three lanes'),
      h('span', { className: 'spacer' }),
      ...(busy ? [this.speedButton(), h('button', { type: 'button', onclick: () => this.skipBattle() }, 'Skip')] : []),
      h('button', { type: 'button', onclick: () => this.onExit() }, 'Menu'),
    );

    // Shop.
    const offers = run.shop.map((o, i) => {
      const u: VodUnit = { emote: o.emote, era: o.era, copies: 1, item: null };
      const owned = run.team.some((t) => t?.emote === o.emote && t.copies < MAX_COPIES);
      const card = this.card(u, 'offer');
      card.classList.toggle('on', this.pick?.k === 'offer' && this.pick.i === i);
      card.classList.toggle('frozen', o.frozen);
      card.classList.toggle('merge', owned);
      card.disabled = busy || !!run.over;
      card.title = `${o.emote}: ${BUY_COST} gold.${owned ? ' Buy it onto your copy to merge.' : ''} F freezes it.`;
      card.onclick = () => this.clickOffer(i);
      card.draggable = !busy;
      card.ondragstart = (e) => { e.dataTransfer!.setData('text/plain', `offer:${i}`); };
      const freeze = h('button', { type: 'button', className: 'freeze', textContent: o.frozen ? 'Frozen' : 'Freeze', disabled: busy || !!run.over });
      freeze.onclick = (e) => { e.stopPropagation(); this.act({ t: 'freeze', offer: i }); };
      return h('div', { className: 'vod-offer' }, card, freeze);
    });
    const item = run.item;
    if (item) {
      const def = VOD_ITEMS.find((x) => x.id === item.id)!;
      const card = h('button', { type: 'button', className: `vod-card item item-${item.id}` },
        h('b', {}, def.name), h('span', { className: 'stats' }, def.effect), h('span', { className: 'stats cost' }, `${ITEM_COST} gold`));
      card.classList.toggle('on', this.pick?.k === 'item');
      card.classList.toggle('frozen', item.frozen);
      card.disabled = busy || !!run.over;
      card.title = `${def.name}: ${def.effect} for one emote. Pick it, then an emote.`;
      card.onclick = () => { this.pick = this.pick?.k === 'item' ? null : { k: 'item' }; this.draw(); };
      card.draggable = !busy;
      card.ondragstart = (e) => { e.dataTransfer!.setData('text/plain', 'item'); };
      const freeze = h('button', { type: 'button', className: 'freeze', textContent: item.frozen ? 'Frozen' : 'Freeze', disabled: busy || !!run.over });
      freeze.onclick = (e) => { e.stopPropagation(); this.act({ t: 'freezeItem' }); };
      offers.push(h('div', { className: 'vod-offer vod-item' }, card, freeze));
    }
    shop.replaceChildren(...offers);

    // Lineup.
    const slotEls = run.team.map((u, i) => {
      const el = u ? this.card(u, 'slot') : h('button', { type: 'button', className: 'vod-card empty' }, h('span', { className: 'muted' }, 'Empty'));
      el.classList.toggle('on', this.pick?.k === 'slot' && this.pick.i === i);
      el.classList.toggle('target', !!this.pick && this.pick.k !== 'slot' || (this.pick?.k === 'slot' && this.pick.i !== i));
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
      return h('div', { className: 'vod-slot' }, h('span', { className: 'order' }, run.lanes === 1 ? `${i + 1}` : `${(i % 2) + 1}`), el);
    });
    // Laid out like the battle: your side walks right, so the front (slot 1, first
    // out) is on the right, facing the enemy, and the back is on the left.
    const front = h('span', { className: 'lane-front' }, 'Front →');
    if (run.lanes === 1) team.replaceChildren(h('div', { className: 'vod-lane' }, h('span', { className: 'lane-name' }, 'Back'), h('div', { className: 'slots' }, ...[...slotEls].reverse()), front));
    else {
      const names = ['Top lane', 'Middle lane', 'Bottom lane'];
      team.replaceChildren(...[0, 1, 2].map((l) => h('div', { className: 'vod-lane' },
        h('span', { className: 'lane-name' }, names[l]!),
        h('div', { className: 'slots' }, ...slotEls.filter((_, i) => laneOf(i, 3) === l).reverse()),
        l === 0 ? front : h('span', { className: 'lane-front' }))));
    }

    // Actions.
    const sel = this.pick?.k === 'slot' ? this.pick.i : -1;
    const sell = h('button', { type: 'button', textContent: sel >= 0 ? `Sell (+${levelOf(run.team[sel]!.copies)})` : 'Sell', disabled: busy || sel < 0 || !!run.over });
    sell.onclick = () => { if (sel >= 0) { this.act({ t: 'sell', slot: sel }); this.pick = null; this.draw(); } };
    const roll = h('button', { type: 'button', textContent: `Roll (${ROLL_COST})`, disabled: busy || run.gold < ROLL_COST || !!run.over });
    roll.onclick = () => this.act({ t: 'roll' });
    const go = h('button', { type: 'button', className: 'primary', textContent: 'Fight', disabled: busy || !!run.over });
    go.onclick = () => this.fight();
    const again = h('button', { type: 'button', className: 'primary', textContent: 'New run' });
    again.onclick = () => { this.run = newRun((Math.random() * 2 ** 32) >>> 0, run.lanes); save(this.run); this.els.banner.hidden = true; this.draw(); };
    actions.replaceChildren(roll, sell, h('span', { className: 'spacer' }), run.over ? again : go);

    help.classList.remove('warn');
    help.replaceChildren(busy
      ? `Watching round ${run.round} against ${this.battle!.name}. Space skips.`
      : run.over ? 'Run over. Start a new one whenever.'
        : this.pick?.k === 'offer' ? 'Now pick a slot: an empty one, or the same emote to merge.'
          : this.pick?.k === 'item' ? 'Now pick the emote to give it to.'
            : this.pick?.k === 'slot' ? 'Pick another slot to swap, or the same emote to merge. S sells.'
              : `Emotes cost ${BUY_COST}. Three copies make level 2, six make level 3, and each level-up adds an emote from a later era to the shop. ${run.lanes === 1 ? 'Slot 1, on the right, walks out first.' : 'Win two lanes to win the round.'} R rolls, Enter fights.`);
  }

  private speedButton() {
    const b = this.battle!;
    const btn = h('button', { type: 'button', textContent: `${b.speed}×`, title: 'Battle speed' });
    btn.onclick = () => { b.speed = b.speed === 1 ? 2 : b.speed === 2 ? 4 : 1; btn.textContent = `${b.speed}×`; };
    return btn;
  }

  private card(u: VodUnit, where: 'offer' | 'slot') {
    const st = fighterStats(u);
    const role = roleOf(u.emote, u.era);
    const level = levelOf(u.copies);
    const next = level === 1 ? 3 : level === 2 ? 6 : null;
    const card = h('button', { type: 'button', className: `vod-card era-${u.era}${u.item ? ` item-${u.item}` : ''}` },
      fitIcon(u.emote, u.item),
      h('b', {}, u.emote),
      h('span', { className: `role role-${role}` }, ROLE_NAME[role]),
      h('span', { className: 'stats' }, `${st.hp} hp · ${st.dmg} dmg`),
    );
    card.append(h('span', { className: 'era' }, AGES[u.era]!.name));
    if (where === 'offer') card.append(h('span', { className: 'stats cost' }, `${BUY_COST} gold`));
    else {
      card.append(h('span', { className: 'lvl' }, `Lv ${level}`));
      card.append(h('span', { className: 'copies' }, next ? `${u.copies}/${next}` : 'max'));
      if (u.item) card.append(h('span', { className: 'stats' }, VOD_ITEMS.find((x) => x.id === u.item)!.name));
    }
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
      b.acc += Math.min(250, now - b.last) * b.speed;
      b.last = now;
      while (b.acc >= 1000 / 30 && !battleOver(b.s)) {
        b.acc -= 1000 / 30;
        battleStep(b.s);
        this.ingest(b, now);
      }
      if (battleOver(b.s)) { this.paint(now); this.endBattle(); return; }
    }
    this.paint(now);
  };

  private ingest(b: NonNullable<VodScreen['battle']>, now: number) {
    const byId = new Map(b.s.fighters.map((f) => [f.id, f]));
    for (const fx of b.s.fx) {
      if (fx.k === 'hit') {
        const from = byId.get(fx.from);
        const to = byId.get(fx.to);
        if (from && to && from.role === 'ranged') b.shots.push({ from: from.x, to: to.x, lane: from.lane, t: now, side: from.side });
        if (to) b.floats.push({ x: to.x, lane: to.lane, text: `-${fx.dmg}`, t: now, color: to.side === 0 ? COLORS.them : COLORS.me });
        const m = b.seen.get(fx.to) ?? { hp: 0, hitAt: 0 };
        m.hitAt = now;
        b.seen.set(fx.to, m);
      }
    }
    if (b.s.fx.some((f) => f.k === 'hit')) audio.sfx(b.s.fx.some((f) => f.k === 'hit' && byId.get(f.from)?.role === 'ranged') ? 'shot' : 'hit');
    if (b.s.fx.some((f) => f.k === 'death')) audio.sfx('death');
  }

  private paint(now: number) {
    const c = this.els.canvas.getContext('2d')!;
    const { w, hgt } = this;
    const lanes = this.battle?.s.lanes ?? this.run.lanes;
    const era = topEra(this.run.round);
    c.fillStyle = '#0d0d10';
    c.fillRect(0, 0, w, hgt);
    const pad = 36;
    const sx = (x: number) => pad + (x / VOD_LANE) * (w - pad * 2);
    const bandH = hgt / lanes;

    for (let l = 0; l < lanes; l++) {
      const y0 = l * bandH;
      c.fillStyle = LANE_COLORS[era]!;
      c.fillRect(0, y0 + 2, w, bandH - 4);
      c.fillStyle = '#ffffff10';
      c.fillRect(0, y0 + bandH * 0.78, w, 2);
      c.fillStyle = COLORS.me + '55';
      c.fillRect(0, y0 + 2, 6, bandH - 4);
      c.fillStyle = COLORS.them + '55';
      c.fillRect(w - 6, y0 + 2, 6, bandH - 4);
      const win = this.battle?.s.laneWinners[l];
      if (win !== undefined && this.battle) {
        c.fillStyle = win === 0 ? COLORS.me : win === 1 ? COLORS.them : COLORS.text;
        c.font = '600 13px Rubik, system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText(win === 0 ? 'Lane won' : win === 1 ? 'Lane lost' : 'Lane drawn', w / 2, y0 + 18);
      }
    }

    const b = this.battle;
    const unitH = Math.min(64, bandH * 0.5);
    const drawUnit = (f: { side: 0 | 1; lane: number; x: number; emote: string; item: VodUnit['item']; role: string; hp: number; maxHp: number; level: number; id: number; swing: number }, alpha = 1) => {
      const s = sprite(f.emote, f.item);
      const base = f.lane * bandH + bandH * 0.78;
      let hh = f.role === 'heavy' ? unitH * 1.25 : unitH;
      // Wide pictures (text emotes) are shrunk to fit their spot in the line.
      if (s?.ready && s.frameW / s.h > 1.6) hh = hh * 1.6 * s.h / s.frameW;
      const x = sx(f.x);
      const hitAt = b?.seen.get(f.id)?.hitAt ?? -1e9;
      // Attacking plays the whole strip; otherwise the walk frames if the emote has them.
      const walk = WALK_FRAMES[f.emote];
      const fx = !s?.ready ? 0 : walk && f.swing >= 10 ? (walk[0] + (Math.floor(now / 100 + f.id) % (walk[1] - walk[0]))) * s.frameW : frameX(s, now, f.id);
      const lunge = f.swing < 6 && f.role !== 'ranged' ? (f.side === 0 ? 1 : -1) * (6 - f.swing) * 2 : 0;
      c.save();
      c.globalAlpha = alpha;
      if (s?.ready) {
        const ww = hh * s.frameW / s.h;
        const j = TREMBLE.has(f.emote) ? tremble(now, f.id, hh) : { dx: 0, dy: 0, rot: 0 };
        c.translate(x + lunge + j.dx, base + j.dy);
        if (j.rot) c.rotate(j.rot);
        if (mirrorFor(f.emote, f.side === 1, s)) c.scale(-1, 1);
        c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh, ww, hh);
        if (now - hitAt < 90) {
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.5;
          c.drawImage(s.img, fx, 0, s.frameW, s.h, -ww / 2, -hh, ww, hh);
        }
      } else {
        c.fillStyle = f.side === 0 ? COLORS.me : COLORS.them;
        c.fillRect(x - hh / 3, base - hh, hh * 0.66, hh);
      }
      c.restore();
      // HP and level.
      const bw = Math.max(24, hh * 0.8);
      c.fillStyle = '#000a';
      c.fillRect(x - bw / 2, base - hh - 9, bw, 4);
      c.fillStyle = f.side === 0 ? COLORS.me : COLORS.them;
      c.fillRect(x - bw / 2, base - hh - 9, bw * Math.max(0, f.hp) / f.maxHp, 4);
      if (f.level > 1) {
        c.fillStyle = COLORS.gold;
        c.font = '600 11px Rubik, system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText(`Lv${f.level}`, x, base - hh - 12);
      }
    };

    if (b) {
      // Who's still waiting at each end, small, at the lane's edge.
      for (const side of [0, 1] as const) {
        b.s.waiting[side].forEach((line, l) => line.forEach((f, k) => {
          const y = l * bandH + bandH * 0.78 + 14;
          const s = sprite(f.emote, f.item);
          const x = side === 0 ? 14 + k * 20 : w - 14 - k * 20;
          if (s?.ready && y < (l + 1) * bandH) c.drawImage(s.img, 0, 0, s.frameW, s.h, x - 8, y - 16, 16 * s.frameW / s.h, 16);
        }));
      }
      for (const f of [...b.s.fighters].sort((a, z) => a.side - z.side)) drawUnit(f);
      // Shots.
      b.shots = b.shots.filter((s) => now - s.t < 220);
      for (const s of b.shots) {
        const t = (now - s.t) / 220;
        const y = s.lane * bandH + bandH * 0.78 - unitH * 0.6;
        const x = sx(s.from + (s.to - s.from) * t);
        c.fillStyle = s.side === 0 ? '#c6f5c6' : '#ffc2bd';
        c.beginPath();
        c.arc(x, y - Math.sin(t * Math.PI) * 18, 4, 0, Math.PI * 2);
        c.fill();
      }
      b.floats = b.floats.filter((f) => now - f.t < 700);
      c.font = '600 12px "Share Tech Mono", monospace';
      c.textAlign = 'center';
      for (const f of b.floats) {
        const t = (now - f.t) / 700;
        c.globalAlpha = 1 - t;
        c.fillStyle = f.color;
        c.fillText(f.text, sx(f.x), f.lane * bandH + bandH * 0.78 - unitH - 14 - t * 20);
      }
      c.globalAlpha = 1;
    } else {
      // Between battles: your lineup standing in its lanes, front first.
      this.run.team.forEach((u, i) => {
        if (!u) return;
        const lane = laneOf(i, this.run.lanes);
        const order = this.run.lanes === 1 ? i : i % 2;
        const st = fighterStats(u);
        drawUnit({ side: 0, lane, x: 1700 - order * 330, emote: u.emote, item: u.item, role: st.role, hp: 1, maxHp: 1, level: levelOf(u.copies), id: i, swing: 99 });
      });
      c.fillStyle = '#9a95a8';
      c.font = '13px Rubik, system-ui, sans-serif';
      c.textAlign = 'right';
      c.fillText(`Round ${this.run.round}: next up, a lineup from the same round`, w - 16, 20);
    }
  }
}

/** An emote picture at most 38 high and 70 wide, so wide ones fit the card. */
function fitIcon(emote: string, item: VodUnit['item']) {
  const s = sprite(emote, item);
  const height = s ? Math.min(38, Math.floor(70 * s.h / s.frameW)) : 38;
  const el = emoteIcon(emote, item, height);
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
    const run = JSON.parse(raw) as VodRun;
    if (!Array.isArray(run.team) || run.team.length !== VOD_SLOTS || typeof run.round !== 'number') return null;
    // A run saved before an era's emotes changed can't go on: start fresh.
    const inEra = (u: { emote: string; era: number } | null) => !u || (u.era >= 0 && u.era < AGES.length && ROLES.some((r) => AGES[u.era]!.pool[r].includes(u.emote)));
    if (!run.team.every(inEra) || !run.shop.every(inEra)) return null;
    return run;
  } catch {
    return null;
  }
}

/** A saved run to continue, for the menu. */
export function savedRun(): { round: number; wins: number; lives: number; lanes: Lanes } | null {
  const run = load();
  return run && !run.over ? { round: run.round, wins: run.wins, lives: run.lives, lanes: run.lanes } : null;
}
