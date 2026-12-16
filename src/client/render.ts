import { AGES, BASE_FRONT, LANE, SPECIALS, TURRETS } from '../sim/roster';
import type { Fx, GameState, PlayerIndex } from '../sim/schema';
import { unitDef } from '../sim/sim';
import { frameX, sprite, type Sprite } from './sprites';

const COLORS = { me: '#6fae6f', them: '#c2635c', ground: '#2b2f29', groundTop: '#3c4237', sky: '#1a1c1a', text: '#e6e6e6', gold: '#d8b450' };

/** Lane height in lane units that fits the canvas height; sets the zoom. */
const VIEW_UNITS_TALL = 2300;
const UNIT_PX = { melee: 50, ranged: 46, heavy: 78 } as const;

type Anim =
  | { k: 'shot'; owner: PlayerIndex; from: number; to: number; t: number; life: number; slot: number | null }
  | { k: 'float'; x: number; text: string; color: string; t: number; life: number }
  | { k: 'ghost'; x: number; owner: PlayerIndex; emote: string; look: GameState['players'][0]['look']; h: number; t: number; life: number }
  | { k: 'rain'; owner: PlayerIndex; emote: string; t: number; life: number; drops: { x: number; delay: number }[] }
  | { k: 'banner'; text: string; t: number; life: number }
  | { k: 'flash'; x: number; t: number; life: number };

/**
 * Draws a game state on a canvas. The viewer's own base is always on the left: for
 * player 1 the lane is mirrored. Effects come in as the sim's fx and play out over
 * a few frames.
 */
export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private anims: Anim[] = [];
  /** Left edge of the view, in lane units from the viewer's own base. */
  camX = 0;
  private scale = 0.15;
  private w = 0;
  private h = 0;
  private dragging: { x: number; cam: number } | null = null;
  private keys = new Set<string>();

  constructor(canvas: HTMLCanvasElement, readonly me: PlayerIndex) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', this.resize);
    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
  }

  dispose() {
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scale = this.h / VIEW_UNITS_TALL;
    this.clampCam();
  };

  private viewUnits() { return this.w / this.scale; }
  private clampCam() { this.camX = Math.max(0, Math.min(LANE - this.viewUnits(), this.camX)); }

  private onDown = (e: PointerEvent) => {
    const y = e.offsetY;
    if (y < 18) { this.jumpTo(e.offsetX); return; }
    this.dragging = { x: e.clientX, cam: this.camX };
    this.canvas.style.cursor = 'grabbing';
  };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.camX = this.dragging.cam - (e.clientX - this.dragging.x) / this.scale;
    this.clampCam();
  };
  private onUp = () => { this.dragging = null; this.canvas.style.cursor = 'grab'; };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.camX += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.scale;
    this.clampCam();
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'a' || e.key === 'd') this.keys.add(e.key);
    if (e.key === 'Home') this.camX = 0;
    if (e.key === 'End') this.camX = LANE;
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.key); };
  private jumpTo(px: number) {
    this.camX = (px / this.w) * LANE - this.viewUnits() / 2;
    this.clampCam();
  }

  /** Lane position as the viewer sees it (own base at 0). */
  private vx(x: number) { return this.me === 0 ? x : LANE - x; }
  private sx(x: number) { return (this.vx(x) - this.camX) * this.scale; }
  private groundY() { return this.h - 46; }
  private baseHeight() { return Math.min(this.h * 0.6, 220); }
  private slotY(slot: number) { return this.groundY() - this.baseHeight() * (0.28 + 0.27 * slot); }
  private side(owner: PlayerIndex) { return owner === this.me ? COLORS.me : COLORS.them; }

  ingest(fx: Fx[], state: GameState) {
    for (const f of fx) {
      switch (f.k) {
        case 'shot':
          this.anims.push({ k: 'shot', owner: f.owner, from: f.from, to: f.to, t: 0, life: 8, slot: null });
          break;
        case 'turretShot':
          this.anims.push({ k: 'shot', owner: f.owner, from: BASE_FRONT[f.owner], to: f.to, t: 0, life: 8, slot: f.slot });
          break;
        case 'death': {
          const def = unitDef(f);
          this.anims.push({ k: 'ghost', x: f.x, owner: f.owner, emote: def.emote, look: state.players[f.owner].look, h: UNIT_PX[def.role], t: 0, life: 24 });
          if (f.owner !== this.me) this.anims.push({ k: 'float', x: f.x, text: `+${f.gold}`, color: COLORS.gold, t: 0, life: 40 });
          break;
        }
        case 'special': {
          const drops = Array.from({ length: 28 }, (_, i) => ({ x: ((i * 7919) % 1000) / 1000 * LANE, delay: (i * 37) % 30 }));
          this.anims.push({ k: 'rain', owner: f.owner, emote: SPECIALS[f.age]!.emote, t: 0, life: 75, drops });
          break;
        }
        case 'specialHit':
          this.anims.push({ k: 'flash', x: f.x, t: 0, life: 6 });
          break;
        case 'ageUp':
          this.anims.push({ k: 'banner', text: `${f.owner === this.me ? 'You' : 'They'} reached the ${AGES[f.age]!.name} era`, t: 0, life: 90 });
          break;
        case 'baseHit':
          break;
      }
    }
  }

  draw(state: GameState, now: number, dt: number) {
    const pan = 1800 * dt / 1000;
    if (this.keys.has('ArrowLeft') || this.keys.has('a')) { this.camX -= pan; this.clampCam(); }
    if (this.keys.has('ArrowRight') || this.keys.has('d')) { this.camX += pan; this.clampCam(); }

    const c = this.ctx;
    const g = this.groundY();
    c.fillStyle = COLORS.sky;
    c.fillRect(0, 0, this.w, this.h);
    c.fillStyle = COLORS.ground;
    c.fillRect(0, g, this.w, this.h - g);
    c.fillStyle = COLORS.groundTop;
    c.fillRect(0, g, this.w, 3);
    // Distance marks so movement reads when the field is empty.
    c.fillStyle = '#353a32';
    for (let x = 0; x <= LANE; x += 500) c.fillRect((x - this.camX) * this.scale, g + 10, 2, 6);

    this.drawBase(state, 0, now);
    this.drawBase(state, 1, now);

    const units = [...state.units].sort((a, b) => b.id - a.id);
    for (const u of units) {
      const def = unitDef(u);
      const look = state.players[u.owner].look;
      const s = sprite(def.emote, look);
      const h = UNIT_PX[def.role];
      const facing = (u.owner === this.me) ? 1 : -1;
      const lunge = u.swing < 6 && def.role !== 'ranged' ? Math.sin((u.swing / 6) * Math.PI) * 10 * facing : 0;
      const bob = Math.abs(Math.sin(u.x / 60)) * 3;
      const x = this.sx(u.x) + lunge;
      if (x < -100 || x > this.w + 100) continue;
      // Team mark under the feet.
      c.fillStyle = this.side(u.owner);
      c.globalAlpha = 0.55;
      c.beginPath();
      c.ellipse(x, g + 2, h * 0.42, 4, 0, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
      this.drawSprite(s, def.emote, x, g - bob, h, facing < 0, now, u.id);
      if (u.hp < u.maxHp) this.bar(x - 18, g - h - 10 - bob, 36, 4, u.hp / u.maxHp, this.side(u.owner));
    }

    this.drawAnims(state, now);
    this.drawMinimap(state);
  }

  private drawSprite(s: Sprite | null, emote: string, cx: number, footY: number, h: number, flip: boolean, now: number, seed = 0) {
    const c = this.ctx;
    if (!s || !s.ready) {
      c.fillStyle = '#444';
      c.fillRect(cx - h / 3, footY - h, (h / 3) * 2, h);
      c.fillStyle = COLORS.text;
      c.font = '11px "Share Tech Mono", monospace';
      c.textAlign = 'center';
      c.fillText(emote.slice(0, 6), cx, footY - h / 2);
      return;
    }
    const w = (s.frameW / s.h) * h;
    c.save();
    c.translate(cx, footY);
    if (flip) c.scale(-1, 1);
    c.drawImage(s.img, frameX(s, now, seed), 0, s.frameW, s.h, -w / 2, -h, w, h);
    c.restore();
  }

  private drawBase(state: GameState, who: PlayerIndex, now: number) {
    const c = this.ctx;
    const p = state.players[who];
    const g = this.groundY();
    const front = this.sx(BASE_FRONT[who]);
    const back = this.sx(who === 0 ? -300 : LANE + 300);
    const left = Math.min(front, back);
    const width = Math.abs(front - back);
    const height = this.baseHeight();
    if (left > this.w || left + width < 0) return;
    c.fillStyle = '#2a2a2a';
    c.fillRect(left, g - height, width, height);
    c.strokeStyle = this.side(who);
    c.lineWidth = 2;
    c.strokeRect(left + 1, g - height + 1, width - 2, height - 1);
    // Turret slots on the wall facing the field.
    for (let s = 0; s < 3; s++) {
      const y = this.slotY(s);
      const tx = (who === this.me) ? left + width - 4 : left + 4;
      const t = p.turrets[s];
      if (s >= p.slots) continue;
      if (!t) {
        c.strokeStyle = '#555';
        c.strokeRect(tx - 10, y - 10, 20, 20);
        continue;
      }
      this.drawSprite(sprite(TURRETS[t.age]!.emote, p.look), TURRETS[t.age]!.emote, tx, y + 16, 34, who !== this.me, now, s);
    }
    this.bar(left + 6, g - height - 14, width - 12, 6, p.baseHp / p.baseMaxHp, this.side(who));
    c.fillStyle = COLORS.text;
    c.font = '12px "Share Tech Mono", monospace';
    c.textAlign = 'center';
    c.fillText(`${p.baseHp}`, left + width / 2, g - height - 20);
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, color: string) {
    const c = this.ctx;
    c.fillStyle = '#000a';
    c.fillRect(x, y, w, h);
    c.fillStyle = color;
    c.fillRect(x, y, Math.max(0, w * frac), h);
  }

  private drawAnims(state: GameState, now: number) {
    const c = this.ctx;
    const g = this.groundY();
    for (const a of this.anims) {
      a.t += 1;
      const k = a.t / a.life;
      switch (a.k) {
        case 'shot': {
          const x0 = this.sx(a.from), x1 = this.sx(a.to);
          const y0 = a.slot === null ? g - 30 : this.slotY(a.slot), y1 = g - 24;
          const x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * 18;
          c.fillStyle = this.side(a.owner);
          c.fillRect(x - 3, y - 3, 6, 6);
          break;
        }
        case 'float':
          c.globalAlpha = 1 - k;
          c.fillStyle = a.color;
          c.font = '13px "Share Tech Mono", monospace';
          c.textAlign = 'center';
          c.fillText(a.text, this.sx(a.x), g - 70 - k * 30);
          c.globalAlpha = 1;
          break;
        case 'ghost':
          c.globalAlpha = 1 - k;
          this.drawSprite(sprite(a.emote, a.look), a.emote, this.sx(a.x), g - k * 30, a.h, a.owner !== this.me, now);
          c.globalAlpha = 1;
          break;
        case 'flash':
          c.globalAlpha = 1 - k;
          c.fillStyle = '#fff';
          c.beginPath();
          c.arc(this.sx(a.x), g - 26, 22, 0, Math.PI * 2);
          c.fill();
          c.globalAlpha = 1;
          break;
        case 'rain': {
          const s = sprite(a.emote, state.players[a.owner].look);
          for (const d of a.drops) {
            const t = (a.t - d.delay) / 40;
            if (t < 0 || t > 1) continue;
            this.drawSprite(s, a.emote, this.sx(d.x), -20 + t * (g + 20), 40, false, now);
          }
          break;
        }
        case 'banner':
          c.globalAlpha = Math.min(1, (1 - k) * 3);
          c.fillStyle = COLORS.text;
          c.font = '20px "Share Tech Mono", monospace';
          c.textAlign = 'center';
          c.fillText(a.text, this.w / 2, 56);
          c.globalAlpha = 1;
          break;
      }
    }
    this.anims = this.anims.filter((a) => a.t < a.life);
  }

  private drawMinimap(state: GameState) {
    const c = this.ctx;
    const y = 6, h = 8;
    c.fillStyle = '#0008';
    c.fillRect(0, 0, this.w, y + h + 4);
    for (const u of state.units) {
      c.fillStyle = this.side(u.owner);
      c.fillRect((this.vx(u.x) / LANE) * this.w - 1, y, 3, h);
    }
    c.strokeStyle = '#aaa';
    c.lineWidth = 1;
    c.strokeRect((this.camX / LANE) * this.w + 0.5, y - 3.5, (this.viewUnits() / LANE) * this.w, h + 6);
  }
}
