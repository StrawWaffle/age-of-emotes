import { BASE_FRONT, LANE, SPECIALS, TURRETS } from '../sim/roster';
import type { Fx, GameState, PlayerIndex } from '../sim/schema';
import { unitDef } from '../sim/sim';
import { sprite, type Sprite } from './sprites';
import { ANIM, SHOTS, type ShotLook, type Team } from './visuals';

const COLORS = { me: '#7ad67a', them: '#f06a62', text: '#f1eef8', gold: '#f0d36b' };

/** The backdrop for each era: sky top and bottom, far and near hills, ground, ground edge. */
const STAGES = [
  { sky: ['#241b3a', '#6a4466'], far: '#3a2c4c', near: '#2a2238', ground: '#1f1a29', edge: '#a77bd0' }, // Ancient: dusk
  { sky: ['#0f2233', '#2f6170'], far: '#1d3a4a', near: '#152c38', ground: '#10222b', edge: '#5fc4c9' }, // Igor: night sea
  { sky: ['#170c2b', '#5b1f6a'], far: '#3a1850', near: '#26103a', ground: '#160a24', edge: '#ff5fd2' }, // cyver: neon
  { sky: ['#1c0a0e', '#6a1f22'], far: '#44161a', near: '#2c0f13', ground: '#1a0a0c', edge: '#ff5a4a' }, // PRSEK: alarm
] as const;

/** Lane height in lane units that fits the canvas height; sets the zoom. */
const VIEW_UNITS_TALL = 2300;
const UNIT_PX = { melee: 50, ranged: 46, heavy: 78 } as const;

type Anim =
  | { k: 'shot'; owner: PlayerIndex; from: number; to: number; t: number; life: number; slot: number | null; look: ShotLook | null; seed: number }
  | { k: 'float'; x: number; text: string; color: string; t: number; life: number }
  | { k: 'ghost'; x: number; owner: PlayerIndex; emote: string; look: GameState['players'][0]['look']; h: number; t: number; life: number; spin: number }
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
  /** Per unit: last HP and x seen, to flash on a hit and waddle only while walking. */
  private seen = new Map<number, { hp: number; x: number; hitAt: number; movedAt: number }>();
  private shotSeed = 0;

  constructor(canvas: HTMLCanvasElement, readonly me: PlayerIndex, readonly teams: [Team, Team] = ['PEPE', 'YEE']) {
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
          this.pushShot(f.owner, f.from, f.to, null, SHOTS[unitDef(f).emote] ?? null);
          break;
        case 'turretShot':
          this.pushShot(f.owner, BASE_FRONT[f.owner], f.to, f.slot, SHOTS[TURRETS[f.age]!.emote] ?? null);
          break;
        case 'death': {
          const def = unitDef(f);
          this.anims.push({ k: 'ghost', x: f.x, owner: f.owner, emote: def.emote, look: state.players[f.owner].look, h: UNIT_PX[def.role], t: 0, life: 30, spin: (f.x % 7) - 3 });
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
          // The stream frame shows age-ups as an alert (stream.ts).
          break;
        case 'baseHit':
          break;
      }
    }
  }

  private pushShot(owner: PlayerIndex, from: number, to: number, slot: number | null, look: ShotLook | null) {
    const life = !look ? 8 : look.kind === 'throw' ? 18 : look.kind === 'bullet' ? 6 : 9;
    this.anims.push({ k: 'shot', owner, from, to, t: 0, life, slot, look, seed: this.shotSeed++ });
  }

  draw(state: GameState, now: number, dt: number) {
    const pan = 1800 * dt / 1000;
    if (this.keys.has('ArrowLeft') || this.keys.has('a')) { this.camX -= pan; this.clampCam(); }
    if (this.keys.has('ArrowRight') || this.keys.has('d')) { this.camX += pan; this.clampCam(); }

    const c = this.ctx;
    const g = this.groundY();
    this.drawStage(STAGES[Math.min(STAGES.length - 1, state.players[this.me].age)]!, g);

    this.drawBase(state, 0, now);
    this.drawBase(state, 1, now);

    const units = [...state.units].sort((a, b) => b.id - a.id);
    const alive = new Set<number>();
    for (const u of units) {
      alive.add(u.id);
      const def = unitDef(u);
      const look = state.players[u.owner].look;
      const s = sprite(def.emote, look);
      const h = UNIT_PX[def.role];
      const facing = (u.owner === this.me) ? 1 : -1;
      const x0 = this.sx(u.x);
      if (x0 < -100 || x0 > this.w + 100) continue;

      // Hit flash and walking come from comparing with the last state seen.
      let m = this.seen.get(u.id);
      if (!m) { m = { hp: u.hp, x: u.x, hitAt: -1e9, movedAt: -1e9 }; this.seen.set(u.id, m); }
      if (u.hp < m.hp) m.hitAt = now;
      if (u.x !== m.x) m.movedAt = now;
      m.hp = u.hp;
      m.x = u.x;
      const walking = now - m.movedAt < 120;

      // Motion: a waddle while walking, and an attack move by role.
      let dx = 0, dy = 0, rot = walking ? Math.sin(u.x / 90) * 0.08 : 0, sx = 1, sy = 1;
      if (walking) dy -= Math.abs(Math.sin(u.x / 90)) * 3;
      if (def.role === 'melee' && u.swing < 9) {
        const k = Math.sin((u.swing / 9) * Math.PI);
        dx += k * 14 * facing;
        rot += k * 0.4 * facing;
      } else if (def.role === 'heavy' && u.swing < 12) {
        const k = Math.sin((u.swing / 12) * Math.PI);
        sx = 1 + k * 0.14;
        sy = 1 - k * 0.2;
        dx += k * 6 * facing;
      } else if (def.role === 'ranged' && u.swing < 7) {
        const k = Math.sin((u.swing / 7) * Math.PI);
        dx -= k * 6 * facing;
        rot -= k * 0.15 * facing;
      }
      const x = x0 + dx;

      // Team mark under the feet.
      c.fillStyle = this.side(u.owner);
      c.globalAlpha = 0.55;
      c.beginPath();
      c.ellipse(x, g + 2, h * 0.42 * sx, 4, 0, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
      this.drawSprite(s, def.emote, x, g + dy, h, facing < 0, {
        frame: this.frameFor(s, def.emote, now, u.swing, def.cd, u.id),
        rot, sx, sy, flash: now - m.hitAt < 110,
      });
      if (u.hp < u.maxHp) this.bar(x0 - 18, g - h - 10 + dy, 36, 4, u.hp / u.maxHp, this.side(u.owner));
    }
    for (const id of this.seen.keys()) if (!alive.has(id)) this.seen.delete(id);

    this.drawAnims(state, now);
    this.drawMinimap(state);
  }

  /**
   * Which frame of an animation strip to show. Most emotes hold still and play their
   * strip once per attack; ANIM marks the ones that loop all the time.
   */
  private frameFor(s: Sprite | null, emote: string, now: number, swing: number, cd: number, seed: number) {
    if (!s || s.frames <= 1) return 0;
    if ((ANIM[emote] ?? 'attack') === 'loop') return Math.floor(now / 66 + seed) % s.frames;
    const playTicks = Math.max(6, Math.min(cd - 1, Math.round(s.frames * 2)));
    return swing < playTicks ? Math.floor((swing / playTicks) * s.frames) : 0;
  }

  private drawSprite(
    s: Sprite | null, emote: string, cx: number, footY: number, h: number, flip: boolean,
    o: { frame?: number; rot?: number; sx?: number; sy?: number; flash?: boolean; now?: number } = {},
  ) {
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
    const frame = o.frame ?? (o.now !== undefined && (ANIM[emote] ?? 'attack') === 'loop' && s.frames > 1 ? Math.floor(o.now / 66) % s.frames : 0);
    const w = (s.frameW / s.h) * h;
    c.save();
    c.translate(cx, footY);
    if (o.rot) c.rotate(o.rot);
    c.scale((flip ? -1 : 1) * (o.sx ?? 1), o.sy ?? 1);
    if (o.flash) c.filter = 'brightness(2.4)';
    c.drawImage(s.img, frame * s.frameW, 0, s.frameW, s.h, -w / 2, -h, w, h);
    c.restore();
  }

  /** Sky, two layers of hills that scroll slower than the lane, and the ground. */
  private drawStage(st: (typeof STAGES)[number], g: number) {
    const c = this.ctx;
    const sky = c.createLinearGradient(0, 0, 0, g);
    sky.addColorStop(0, st.sky[0]);
    sky.addColorStop(1, st.sky[1]);
    c.fillStyle = sky;
    c.fillRect(0, 0, this.w, g);
    const hills = (color: string, parallax: number, amp: number, base: number, wave: number) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, g);
      const off = this.camX * this.scale * parallax;
      for (let x = 0; x <= this.w + 20; x += 20) {
        const t = (x + off) / wave;
        c.lineTo(x, g - base - amp * (0.6 * Math.sin(t) + 0.4 * Math.sin(t * 2.3 + 1)));
      }
      c.lineTo(this.w, g);
      c.closePath();
      c.fill();
    };
    hills(st.far, 0.2, 26, 70, 140);
    hills(st.near, 0.45, 16, 30, 90);
    c.fillStyle = st.ground;
    c.fillRect(0, g, this.w, this.h - g);
    c.fillStyle = st.edge;
    c.globalAlpha = 0.8;
    c.fillRect(0, g, this.w, 2);
    // Distance marks so movement reads when the field is empty.
    c.globalAlpha = 0.25;
    for (let x = 0; x <= LANE; x += 500) c.fillRect((x - this.camX) * this.scale, g + 10, 2, 6);
    c.globalAlpha = 1;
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
    c.fillStyle = '#1b1726';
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
      const td = TURRETS[t.age]!;
      const ts = sprite(td.emote, p.look);
      // A turret's cd counts down from td.cd right after it fires.
      const since = td.cd - t.cd;
      const recoil = since < 6 ? Math.sin((since / 6) * Math.PI) : 0;
      this.drawSprite(ts, td.emote, tx - recoil * 4 * (who === this.me ? 1 : -1), y + 16, 34, who !== this.me, {
        frame: this.frameFor(ts, td.emote, now, since, td.cd, s), sy: 1 - recoil * 0.1,
      });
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
          const look = a.look;
          if (look?.kind === 'beam') {
            c.globalAlpha = 1 - k;
            c.strokeStyle = look.color;
            c.lineWidth = 3 * (1 - k) + 1;
            c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
            c.globalAlpha = 1;
            break;
          }
          const x = x0 + (x1 - x0) * k;
          if (look?.kind === 'bullet') {
            const y = y0 + (y1 - y0) * k;
            const back = Math.sign(x1 - x0) * 16;
            c.strokeStyle = look.color;
            c.lineWidth = 2;
            c.beginPath(); c.moveTo(x - back, y); c.lineTo(x, y); c.stroke();
            break;
          }
          const y = y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * 40;
          if (look?.kind === 'throw') {
            const emote = look.emote === 'team' ? this.teams[a.owner] : look.emote;
            this.drawSprite(sprite(emote), emote, x, y + look.size / 2, look.size, x1 < x0, {
              rot: look.spin ? k * Math.PI * 3 * Math.sign(x1 - x0) : 0, now,
            });
            break;
          }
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
          this.drawSprite(sprite(a.emote, a.look), a.emote, this.sx(a.x) - k * 30 * (a.owner === this.me ? 1 : -1), g - Math.sin(k * Math.PI) * 30, a.h, a.owner !== this.me, {
            rot: k * a.spin * 0.6, sy: 1 - k * 0.3,
          });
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
            this.drawSprite(s, a.emote, this.sx(d.x), -20 + t * (g + 20), 40, false, { now });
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
