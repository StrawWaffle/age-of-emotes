// The battle on the canvas: sizing, layout, and painting each frame (the field, the
// fighters, projectiles, effects). VodScreen drives it (its loop and enterFrame) and keeps
// the battle's state; this draws it. Split out of vod.ts.
import { topEra, type FighterView, type Frame } from '../sim/vod';
import { cssMotion } from './emote-motion';
import { frameX, idleFrameX, sprite, type Sprite } from './sprites';
import { mirrorFor } from './facing';
import { CSS_IDLE, WALK_FRAMES } from './visuals';
import { audio } from './audio';
import { crumpleBall, drawArena, eraserCrumbs, inkColor, koLabel, winMark } from './looks';
import type { Looks } from '../sim/card';
import type { Replay } from './replay';
import {
  COLORS, FX_LIFE, HAND, HIT_RED, NUM, SHOOTERS, banner, beatStickers, bounceOut, burstPath, clamp01, dmgSticker,
  easeIn, easeInOut, easeOut, fitText, floatText, heartPath, highlighter, impactLines, inkStar, isClassNote, maxDmg,
  rand, splat, sticker, tab, triggerBurst, xMark, type Layout, INTRO_MS, HIT_STOP_MS, PACE, heft, reducedMotion,
  STATUS_TAG, type Watching,
} from './vod-draw';

/** What the canvas reads from the screen that owns it. */
export type BattleHost = { readonly battle: Watching | null; readonly phase: 'shop' | 'battle' | 'result'; readonly replayOf: Replay | null };

export class BattleCanvas {
  constructor(private canvas: HTMLCanvasElement, private stage: HTMLElement, private host: BattleHost) {}

  w = 0;
  hgt = 0;
  sizeCanvas() {
    const c = this.canvas;
    if (c.hidden) return;
    const r = this.stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(280, r.width);
    this.hgt = Math.max(160, r.height);
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.hgt * dpr);
    c.style.width = `${this.w}px`;
    c.style.height = `${this.hgt}px`;
    c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** When each frame starts, in battle time at 1×: after the walk-in, one after another. */
  frameStarts(b: Watching) {
    const out = [INTRO_MS];
    b.res.frames.forEach((_, i) => out.push(out[i]! + this.frameLen(b, i)));
    return out;
  }

  /** How long a frame of the battle shows, at 1×: by what happens in it. */
  frameLen(b: Watching, i: number) {
    if (b.fold[i]) return 0;
    const f = b.res.frames[i]!;
    const base = f.last ? 900 : f.clash ? 600 : f.actor !== null || isClassNote(f.note) ? 450 : i === 0 ? 200 : f.note ? 400 : 260;
    // A heavy blow takes up to half as long again: a longer wind-up and a longer follow-through.
    const heavy = f.clash || f.actor !== null ? 1 + 0.5 * heft(maxDmg(f)) : 1;
    return base * PACE * heavy * (i === b.finisher ? 2 : 1) + this.leadMs(b, i);
  }

  /** A new stage (start of battle, a new turn) gets its banner before the action. */
  stageOf(b: Watching, i: number): string | null {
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

  leadMs(b: Watching, i: number) {
    return this.stageOf(b, i) ? 380 * PACE : 0;
  }

  /** The frame shown before frame i; frames folded into i show with it. -1 for none. */
  baseOf(b: Watching, i: number) {
    let p = i - 1;
    while (p >= 0 && b.fold[p]) p--;
    return p;
  }

  /**
   * Sizes for this battle on this canvas: slots by the longest line fighting (3 at least),
   * a gap of more than a slot in the middle, emotes up to about 45% of the height.
   */
  layout(b: Watching): Layout {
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
  markAt(b: Watching, side: 0 | 1, kind: Looks['win']) {
    const L = this.layout(b);
    if (kind === 'confetti') return { x: this.w / 2, y: this.bannerY(L) };
    const mid = L.gapHalf + (L.n * L.slotW) / 2;
    return { x: this.w / 2 + (side === 0 ? -mid : mid), y: L.ground - L.unitH * 1.45 };
  }

  bannerY(L: Layout) {
    return Math.max(this.w < 700 ? 40 : 52, Math.min(this.hgt * 0.17, L.ground - L.unitH - 46));
  }

  /** Where each fighter of a frame stands (x, and y of the ground under it): yours left of the middle, front nearest it. */
  positions(f: { lines: [FighterView[], FighterView[]] }, L: Layout) {
    const out: { v: FighterView; side: 0 | 1; i: number; x: number; y: number }[] = [];
    f.lines.forEach((line, side) => line.forEach((v, i) => {
      const off = L.gapHalf + L.slotW / 2 + i * L.slotW;
      out.push({ v, side: side as 0 | 1, i, x: side === 0 ? this.w / 2 - off : this.w / 2 + off, y: L.ground });
    }));
    return out;
  }

  paint(now: number) {
    const b = this.host.battle!;
    const c = this.canvas.getContext('2d')!;
    const { w, hgt } = this;
    const L = this.layout(b);
    const { slotW, unitH, ground } = L;
    const frames = b.res.frames;
    const f: Frame = frames[b.i]!;
    const p = this.baseOf(b, b.i);
    const prev = p >= 0 ? frames[p]! : null;
    const settled = this.host.phase === 'result';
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
    const prevPos = prev ? new Map(this.positions(prev, L).map((q) => [q.v.id, q])) : new Map<number, ReturnType<BattleCanvas['positions']>[number]>();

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
    if (b.paused && this.host.phase === 'battle') {
      const size = w < 700 ? 17 : 20;
      sticker(c, 'Paused \u00b7 tap to go on', w / 2, Math.min(hgt - size, ground + 2 * L.r + 14 + L.lab), size, 1, 1, w, 3);
    }
  }

  /** The ground, a highlighter wash under each line (green yours, red theirs), a torn seam and VS between, and who's who at the outer ends. */
  drawField(c: CanvasRenderingContext2D, b: Watching, L: Layout, alpha: number) {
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
    c.fillText(this.host.replayOf ? fitText(c, this.host.replayOf.left.runName ?? this.host.replayOf.left.name, w / 2 - gapHalf - 16) : 'you', Math.max(L.margin, w / 2 - outer), ly);
    c.fillStyle = COLORS.them;
    c.textAlign = 'right';
    c.fillText(fitText(c, b.name, w / 2 - gapHalf - 16), Math.min(w - 10, w / 2 + outer), ly);
    c.restore();
  }

  drawProjectile(c: CanvasRenderingContext2D, kind: 'face' | 'blot' | 'ball', v: FighterView, at: (k: number) => { x: number; y: number }, k: number, size: number, tm: number, seed: number) {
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
  inkCache = new Map<string, { cv: HTMLCanvasElement; pad: number }>();
  inked(s: Sprite, fx: number, ww: number, hh: number, color: string, outline: boolean) {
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

  drawFighter(c: CanvasRenderingContext2D, v: FighterView, x: number, ground: number, L: Layout, side: 0 | 1, tm: number,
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
