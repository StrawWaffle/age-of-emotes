import { BASE_FRONT, LANE, SPECIALS, TURRETS } from '../sim/roster';
import type { Fx, GameState, Holiday, PlayerIndex } from '../sim/schema';
import { unitDef } from '../sim/sim';
import { frameMs, loopFrame, sprite, type Sprite } from './sprites';
import { audio } from './audio';
import { mirrorFor } from './facing';
import { ANIM, CSS_IDLE, SHOTS, TAUNTS, WALK_FRAMES, type ShotLook, type Team } from './visuals';
import { cssMotion } from './emote-motion';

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
  | { k: 'ghost'; x: number; owner: PlayerIndex; emote: string; look: Holiday | null; h: number; t: number; life: number; spin: number }
  | { k: 'special'; owner: PlayerIndex; age: number; emote: string; t: number; life: number; drops: { x: number; delay: number }[] }
  | { k: 'specialHit'; owner: PlayerIndex; age: number; x: number; t: number; life: number }
  | { k: 'ageUp'; owner: PlayerIndex; age: number; t: number; life: number }
  | { k: 'bubble'; owner: PlayerIndex; n: number; t: number; life: number }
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
  /** Follow the action: keep the clash of the two front lines in view. Manual panning turns it off. */
  follow = true;
  onFollowChange: ((on: boolean) => void) | null = null;
  private scale = 0.15;
  private w = 0;
  private h = 0;
  private dragging: { x: number; cam: number } | null = null;
  private keys = new Set<string>();
  /** Per unit: last HP and x seen, to flash on a hit and waddle only while walking. */
  private seen = new Map<number, { hp: number; x: number; hitAt: number; movedAt: number }>();
  private shotSeed = 0;
  /** Screen shake in pixels, decaying each frame. */
  private shake = 0;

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

  setFollow(on: boolean) {
    if (this.follow === on) return;
    this.follow = on;
    this.onFollowChange?.(on);
  }

  /**
   * Where the camera should be in follow mode: centred where the front lines meet,
   * or on whichever side has units out, or on your own base when the field is empty.
   */
  private followTarget(state: GameState) {
    let mine = -Infinity, theirs = Infinity;
    for (const u of state.units) {
      const x = this.vx(u.x);
      if (u.owner === this.me) mine = Math.max(mine, x);
      else theirs = Math.min(theirs, x);
    }
    const focus = mine > -Infinity && theirs < Infinity ? (mine + theirs) / 2
      : mine > -Infinity ? mine : theirs < Infinity ? theirs : 0;
    return focus - this.viewUnits() / 2;
  }

  private onDown = (e: PointerEvent) => {
    const y = e.offsetY;
    if (y < 18) { this.setFollow(false); this.jumpTo(e.offsetX); return; }
    this.setFollow(false);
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
    this.setFollow(false);
    this.camX += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.scale;
    this.clampCam();
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'a' || e.key === 'd') { this.keys.add(e.key); this.setFollow(false); }
    if (e.key === 'Home') { this.setFollow(false); this.camX = 0; }
    if (e.key === 'End') { this.setFollow(false); this.camX = LANE; }
    if (e.key === 'f') this.setFollow(!this.follow);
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

  ingest(fx: Fx[], _state: GameState) {
    for (const f of fx) {
      switch (f.k) {
        case 'shot': {
          const look = SHOTS[unitDef(f).emote] ?? null;
          this.pushShot(f.owner, f.from, f.to, null, look);
          audio.sfx(look?.kind === 'throw' ? 'throw' : 'shot', { pan: this.pan(f.from) });
          break;
        }
        case 'turretShot':
          this.pushShot(f.owner, BASE_FRONT[f.owner], f.to, f.slot, SHOTS[TURRETS[f.age]!.emote] ?? null);
          audio.sfx('turret', { pan: this.pan(BASE_FRONT[f.owner]), age: f.age });
          break;
        case 'death': {
          audio.sfx('death', { pan: this.pan(f.x) });
          const def = unitDef(f);
          this.anims.push({ k: 'ghost', x: f.x, owner: f.owner, emote: def.emote, look: f.look, h: UNIT_PX[def.role], t: 0, life: 30, spin: (f.x % 7) - 3 });
          if (f.owner !== this.me) this.anims.push({ k: 'float', x: f.x, text: `+${f.gold}`, color: COLORS.gold, t: 0, life: 40 });
          break;
        }
        case 'special': {
          const n = [24, 8, 14, 12][f.age] ?? 20;
          const drops = Array.from({ length: n }, (_, i) => ({ x: ((i * 7919) % 1000) / 1000 * LANE, delay: (i * 37) % 30 }));
          this.anims.push({ k: 'special', owner: f.owner, age: f.age, emote: SPECIALS[f.age]!.emote, t: 0, life: [100, 80, 110, 100][f.age] ?? 90, drops });
          this.shake = Math.max(this.shake, [3, 8, 4, 12][f.age] ?? 4);
          audio.special(f.age, f.owner === this.me ? -0.3 : 0.3);
          break;
        }
        case 'specialHit':
          this.anims.push({ k: 'specialHit', owner: f.owner, age: f.age, x: f.x, t: 0, life: [26, 18, 40, 16][f.age] ?? 20 });
          break;
        case 'ageUp':
          // The stream frame shows age-ups as an alert (stream.ts); the field flashes and shakes.
          this.anims.push({ k: 'ageUp', owner: f.owner, age: f.age, t: 0, life: 80 });
          this.shake = Math.max(this.shake, 10);
          audio.sfx('ageUp', { age: f.age, pan: f.owner === this.me ? -0.4 : 0.4 });
          break;
        case 'baseHit':
          audio.sfx('baseHit', { pan: f.owner === this.me ? -0.7 : 0.7 });
          break;
      }
    }
  }

  /** Stereo position of a lane point as it is on screen, -1 left to 1 right. */
  private pan(x: number) { return Math.max(-1, Math.min(1, (this.sx(x) / Math.max(1, this.w)) * 2 - 1)) * 0.8; }

  /** A numbered taunt: a speech bubble with its emote over the player's base. */
  taunt(owner: PlayerIndex, n: number) {
    this.anims = this.anims.filter((a) => !(a.k === 'bubble' && a.owner === owner));
    this.anims.push({ k: 'bubble', owner, n, t: 0, life: 210 });
    audio.sfx('taunt', { pan: owner === this.me ? -0.6 : 0.6 });
  }

  private pushShot(owner: PlayerIndex, from: number, to: number, slot: number | null, look: ShotLook | null) {
    const life = !look ? 8 : look.kind === 'throw' ? 18 : look.kind === 'bullet' ? 6 : 9;
    this.anims.push({ k: 'shot', owner, from, to, t: 0, life, slot, look, seed: this.shotSeed++ });
  }

  draw(state: GameState, now: number, dt: number) {
    const pan = 1800 * dt / 1000;
    if (this.keys.has('ArrowLeft') || this.keys.has('a')) { this.camX -= pan; this.clampCam(); }
    if (this.keys.has('ArrowRight') || this.keys.has('d')) { this.camX += pan; this.clampCam(); }
    if (this.follow && !this.dragging) {
      // Glide rather than jump, so a death at the front doesn't jerk the view.
      const k = 1 - Math.exp(-dt / 450);
      this.camX += (this.followTarget(state) - this.camX) * k;
      this.clampCam();
    }

    const c = this.ctx;
    const g = this.groundY();
    c.save();
    if (this.shake > 0.3) {
      c.fillStyle = '#000';
      c.fillRect(0, 0, this.w, this.h);
      c.translate((Math.random() * 2 - 1) * this.shake, (Math.random() * 2 - 1) * this.shake * 0.6);
      this.shake *= 0.88;
    } else this.shake = 0;
    this.drawStage(STAGES[Math.min(STAGES.length - 1, state.players[this.me].age)]!, g);

    this.drawBase(state, 0, now);
    this.drawBase(state, 1, now);

    const units = [...state.units].sort((a, b) => b.id - a.id);
    const alive = new Set<number>();
    for (const u of units) {
      alive.add(u.id);
      const def = unitDef(u);
      const look = u.look;
      const s = sprite(def.emote, look);
      const h = UNIT_PX[def.role];
      const facing = (u.owner === this.me) ? 1 : -1;
      const x0 = this.sx(u.x);
      if (x0 < -100 || x0 > this.w + 100) continue;

      // Hit flash and walking come from comparing with the last state seen.
      let m = this.seen.get(u.id);
      if (!m) { m = { hp: u.hp, x: u.x, hitAt: -1e9, movedAt: -1e9 }; this.seen.set(u.id, m); }
      if (u.hp < m.hp) {
        m.hitAt = now;
        audio.sfx('hit', { pan: this.pan(u.x) });
      }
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
      // destiny.gg's own motion for emotes that keep it up (monkaGun's shake): where it takes
      // the middle of the picture (taken as square), and its turn.
      const mo = CSS_IDLE.has(def.emote) ? cssMotion(def.emote, 'play', now + u.id * 137) : null;
      if (mo) {
        const [a, b, cc, d, e, f] = mo.m;
        dx += (0.5 * a + 0.5 * cc + e - 0.5) * h;
        dy += (0.5 * b + 0.5 * d + f - 0.5) * h;
        rot += Math.atan2(b, a);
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
        frame: this.frameFor(s, def.emote, now, u.swing, def.cd, u.id, walking),
        rot, sx, sy, flash: now - m.hitAt < 110,
      });
      if (u.hp < u.maxHp) this.bar(x0 - 18, g - h - 10 + dy, 36, 4, u.hp / u.maxHp, this.side(u.owner));
    }
    for (const id of this.seen.keys()) if (!alive.has(id)) this.seen.delete(id);

    this.drawAnims(state, now);
    c.restore();
    this.drawOverlays();
    this.drawMinimap(state);
  }

  /**
   * Which frame of an animation strip to show. Most emotes hold still and play their
   * strip once per attack; ANIM marks the ones that loop all the time.
   */
  private frameFor(s: Sprite | null, emote: string, now: number, swing: number, cd: number, seed: number, walking = false) {
    if (!s || s.frames <= 1) return 0;
    if ((ANIM[emote] ?? 'attack') === 'loop') return loopFrame(s, now, seed);
    // One play of the strip at the emote's own pace, squeezed into the attack cooldown.
    const playTicks = Math.max(6, Math.min(cd - 1, Math.round((s.frames * frameMs(s)) / (1000 / 30))));
    if (swing < playTicks) return Math.floor((swing / playTicks) * s.frames);
    const walk = WALK_FRAMES[emote];
    return walk && walking ? walk[0] + (Math.floor(now / 100 + seed) % (walk[1] - walk[0])) : (s.still ?? 0);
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
    const frame = o.frame ?? (o.now !== undefined && (ANIM[emote] ?? 'attack') === 'loop' ? loopFrame(s, o.now) : (s.still ?? 0));
    const w = (s.frameW / s.h) * h;
    c.save();
    c.translate(cx, footY);
    if (o.rot) c.rotate(o.rot);
    // `flip` asks for the emote to face left; facing.json says which way its picture faces.
    c.scale((mirrorFor(emote, flip, s) ? -1 : 1) * (o.sx ?? 1), o.sy ?? 1);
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
    this.drawBaseBody(p.age, who, left, width, height, g, now);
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
      const ts = sprite(td.emote);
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

  /**
   * The base itself, one look per era: a rock cave with a fire (Ancient), a wooden
   * palisade with a flag (Igor), a stone castle with neon windows (cyver), and a glass
   * and neon tower with a siren light (PRSEK). The wall facing the field holds the turrets.
   */
  private drawBaseBody(age: number, who: PlayerIndex, left: number, width: number, height: number, g: number, now: number) {
    const c = this.ctx;
    const side = this.side(who);
    const faceRight = who === this.me;
    const face = faceRight ? left + width : left;
    const back = faceRight ? left : left + width;
    const dir = faceRight ? 1 : -1;
    const top = g - height;
    c.save();
    c.lineJoin = 'round';
    switch (Math.min(3, age)) {
      case 0: {
        // A lumpy rock mound with a cave mouth and a flickering fire.
        c.fillStyle = '#4b4038';
        c.beginPath();
        c.moveTo(back - dir * 20, g);
        const pts = 9;
        for (let i = 0; i <= pts; i++) {
          const f = i / pts;
          const x = back + (face - back) * f;
          const bump = Math.sin(f * Math.PI) * height * 0.95 + Math.sin(i * 2.3) * 10;
          c.lineTo(x, g - Math.max(20, bump + (f > 0.85 ? -height * 0.2 : 0)));
        }
        c.lineTo(face + dir * 14, g);
        c.closePath();
        c.fill();
        c.strokeStyle = '#2d2520';
        c.lineWidth = 3;
        c.stroke();
        c.strokeStyle = '#5e5147';
        c.lineWidth = 2;
        for (let i = 1; i < 5; i++) {
          const x = back + (face - back) * (i / 5);
          c.beginPath(); c.moveTo(x, g - height * 0.25 - i * 6); c.lineTo(x + dir * 18, g - height * 0.4 - i * 4); c.stroke();
        }
        const mouthX = back + (face - back) * 0.55;
        c.fillStyle = '#120e0c';
        c.beginPath(); c.ellipse(mouthX, g, width * 0.16, height * 0.36, 0, Math.PI, 0); c.fill();
        const flick = 0.75 + Math.sin(now / 70) * 0.15 + Math.sin(now / 33) * 0.1;
        c.fillStyle = `rgba(255,150,40,${0.25 * flick})`;
        c.beginPath(); c.arc(mouthX, g - 10, 34 * flick, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ffb347';
        c.beginPath(); c.moveTo(mouthX - 8, g); c.quadraticCurveTo(mouthX, g - 26 * flick, mouthX + 8, g); c.fill();
        c.fillStyle = side;
        c.fillRect(face - dir * 6 - 3, g - height * 0.55, 6, height * 0.55);
        break;
      }
      case 1: {
        // A wooden palisade of pointed stakes, a gate and a waving flag.
        const n = Math.max(4, Math.round(width / 16));
        const w = width / n;
        for (let i = 0; i < n; i++) {
          const x = left + i * w;
          const h = height * (0.78 + ((i * 37) % 7) / 40);
          c.fillStyle = i % 2 ? '#7a5532' : '#6a482a';
          c.beginPath();
          c.moveTo(x, g); c.lineTo(x, g - h); c.lineTo(x + w / 2, g - h - 12); c.lineTo(x + w, g - h); c.lineTo(x + w, g);
          c.fill();
        }
        c.fillStyle = '#4a321c';
        c.fillRect(left, g - height * 0.55, width, 7);
        c.fillRect(left, g - height * 0.22, width, 7);
        c.fillStyle = '#2a1d10';
        const gx = back + (face - back) * 0.6;
        c.fillRect(gx - 16, g - 44, 32, 44);
        const poleX = back + (face - back) * 0.3;
        c.fillStyle = '#d8c7a0';
        c.fillRect(poleX - 2, top - 50, 4, 60);
        const wave = Math.sin(now / 180) * 4;
        c.fillStyle = side;
        c.beginPath();
        c.moveTo(poleX, top - 50);
        c.quadraticCurveTo(poleX + dir * 18, top - 46 + wave, poleX + dir * 34, top - 42);
        c.lineTo(poleX + dir * 34, top - 24);
        c.quadraticCurveTo(poleX + dir * 18, top - 28 + wave, poleX, top - 30);
        c.fill();
        break;
      }
      case 2: {
        // A stone keep with towers, crenellations and neon windows.
        c.fillStyle = '#3d3752';
        c.fillRect(left, top + 22, width, height - 22);
        const tw = Math.min(46, width * 0.28);
        for (const tx of [left, left + width - tw]) {
          c.fillRect(tx, top - 10, tw, height + 10);
          for (let i = 0; i < 3; i++) c.fillRect(tx + i * (tw / 2.5), top - 22, tw / 5, 12);
        }
        for (let x = left + tw; x < left + width - tw - 8; x += 18) c.fillRect(x, top + 10, 10, 12);
        c.strokeStyle = '#2a253a';
        c.lineWidth = 1;
        for (let y = top + 34; y < g; y += 16) { c.beginPath(); c.moveTo(left, y); c.lineTo(left + width, y); c.stroke(); }
        const glow = 0.7 + Math.sin(now / 400) * 0.3;
        c.fillStyle = `rgba(255,95,210,${glow})`;
        c.shadowColor = '#ff5fd2';
        c.shadowBlur = 12;
        for (const tx of [left + tw / 2, left + width - tw / 2]) c.fillRect(tx - 4, top + 14, 8, 16);
        c.fillRect(left + width / 2 - 5, top + 46, 10, 18);
        c.shadowBlur = 0;
        c.fillStyle = '#1b1726';
        const gx = back + (face - back) * 0.5;
        c.beginPath(); c.moveTo(gx - 18, g); c.lineTo(gx - 18, g - 36); c.arc(gx, g - 36, 18, Math.PI, 0); c.lineTo(gx + 18, g); c.fill();
        c.fillStyle = side;
        c.fillRect(face - dir * (tw / 2) - 2, top - 52, 4, 32);
        c.fillRect(face - dir * (tw / 2), top - 52, dir * 22, 14);
        break;
      }
      default: {
        // A tapered glass tower edged in neon, with an antenna and a siren light.
        const inset = width * 0.18;
        const ttop = top - 30;
        c.fillStyle = '#16111c';
        c.beginPath();
        c.moveTo(left, g); c.lineTo(left + inset, ttop); c.lineTo(left + width - inset, ttop); c.lineTo(left + width, g);
        c.closePath();
        c.fill();
        c.strokeStyle = side;
        c.lineWidth = 2;
        c.shadowColor = side;
        c.shadowBlur = 10;
        c.stroke();
        c.shadowBlur = 0;
        c.fillStyle = 'rgba(120,200,255,0.12)';
        for (let y = ttop + 18; y < g - 12; y += 22) {
          const f = (y - ttop) / (g - ttop);
          const l = left + inset * (1 - f) + 8;
          const r = left + width - inset * (1 - f) - 8;
          c.fillRect(l, y, r - l, 12);
        }
        const scan = ((now / 12) % (g - ttop)) + ttop;
        c.fillStyle = 'rgba(255,90,74,0.25)';
        c.fillRect(left + inset * 0.5, scan, width - inset, 2);
        const ax = left + width / 2;
        c.strokeStyle = '#888';
        c.lineWidth = 2;
        c.beginPath(); c.moveTo(ax, ttop); c.lineTo(ax, ttop - 34); c.stroke();
        const on = Math.floor(now / 450) % 2 === 0;
        c.fillStyle = on ? '#ff3b30' : '#5a1512';
        if (on) { c.shadowColor = '#ff3b30'; c.shadowBlur = 18; }
        c.beginPath(); c.arc(ax, ttop - 38, 5, 0, Math.PI * 2); c.fill();
        c.shadowBlur = 0;
        break;
      }
    }
    c.restore();
  }

  /** Whole-screen tints for specials and age-ups, drawn without the shake. */
  private drawOverlays() {
    const c = this.ctx;
    for (const a of this.anims) {
      const k = a.t / a.life;
      if (a.k === 'ageUp') {
        const flash = Math.max(0, 1 - a.t / 14);
        if (flash > 0) { c.fillStyle = `rgba(255,255,255,${0.55 * flash})`; c.fillRect(0, 0, this.w, this.h); }
      } else if (a.k === 'special') {
        let fill = '';
        if (a.age === 0) fill = `rgba(255,226,140,${0.22 * Math.sin(k * Math.PI)})`;
        else if (a.age === 2) fill = `rgba(40,10,60,${0.45 * Math.sin(k * Math.PI)})`;
        else if (a.age >= 3) fill = `rgba(255,30,30,${0.28 * Math.abs(Math.sin(a.t / 6)) * (1 - k)})`;
        if (fill) { c.fillStyle = fill; c.fillRect(0, 0, this.w, this.h); }
      }
    }
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, color: string) {
    const c = this.ctx;
    c.fillStyle = '#000a';
    c.fillRect(x, y, w, h);
    c.fillStyle = color;
    c.fillRect(x, y, Math.max(0, w * frac), h);
  }

  private drawAnims(_state: GameState, now: number) {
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
        case 'special': this.drawSpecial(a, now); break;
        case 'specialHit': this.drawSpecialHit(a); break;
        case 'ageUp': {
          // A ring of light out of the base that reached the new era, and sparks.
          const bx = this.sx(BASE_FRONT[a.owner]);
          const r = k * Math.max(this.w, 600) * 0.6;
          c.globalAlpha = Math.max(0, 1 - k);
          c.strokeStyle = this.side(a.owner);
          c.lineWidth = 6 * (1 - k) + 1;
          c.beginPath(); c.arc(bx, g - this.baseHeight() / 2, r, 0, Math.PI * 2); c.stroke();
          c.fillStyle = COLORS.gold;
          for (let i = 0; i < 16; i++) {
            const ang = (i / 16) * Math.PI * 2 + a.age;
            const d = r * (0.5 + ((i * 7) % 5) / 10);
            c.fillRect(bx + Math.cos(ang) * d, g - this.baseHeight() / 2 + Math.sin(ang) * d * 0.6, 3, 3);
          }
          c.globalAlpha = 1;
          break;
        }
        case 'bubble': this.drawBubble(a, now); break;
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

  /**
   * Each era's special plays out its own way: AngelThump floats down from a golden sky,
   * MALARKEY stampedes across the lane, RIPBOZO rises from graves in the dark, and ALARMA
   * swoops in from both sides under red sirens.
   */
  private drawSpecial(a: Extract<Anim, { k: 'special' }>, now: number) {
    const c = this.ctx;
    const g = this.groundY();
    const s = sprite(a.emote);
    const toward = a.owner === this.me ? 1 : -1;
    switch (Math.min(3, a.age)) {
      case 0:
        for (const d of a.drops) {
          const t = (a.t - d.delay) / 65;
          if (t < 0 || t > 1) continue;
          const x = this.sx(d.x) + Math.sin(t * 6 + d.delay) * 14;
          const y = -30 + t * (g + 30);
          c.globalAlpha = 0.35;
          c.fillStyle = '#ffe28c';
          c.beginPath(); c.arc(x, y - 22, 30, 0, Math.PI * 2); c.fill();
          c.globalAlpha = 1;
          this.drawSprite(s, a.emote, x, y, 44, false, { now });
        }
        break;
      case 1: {
        // A row of big emotes charging from the caster's base across the screen.
        const k = a.t / a.life;
        for (const [i, d] of a.drops.entries()) {
          const startX = toward > 0 ? -80 - i * 70 : this.w + 80 + i * 70;
          const x = startX + toward * k * (this.w + 160 + i * 70);
          const hop = Math.abs(Math.sin(a.t / 4 + i)) * 26;
          this.drawSprite(s, a.emote, x, g - hop, 64 + (d.delay % 3) * 8, toward < 0, { now, rot: Math.sin(a.t / 3 + i) * 0.15 * toward });
        }
        c.globalAlpha = 0.25;
        c.fillStyle = '#9c8a6a';
        for (let i = 0; i < 14; i++) c.fillRect(((a.t * 9 + i * 97) % this.w), g - 6 - (i % 4) * 4, 10, 6);
        c.globalAlpha = 1;
        break;
      }
      case 2:
        for (const d of a.drops) {
          const t = (a.t - d.delay) / 70;
          if (t < 0 || t > 1) continue;
          c.globalAlpha = Math.min(1, (1 - t) * 2.5);
          this.drawSprite(s, a.emote, this.sx(d.x), g - t * (g * 0.8), 40, false, { now, rot: Math.sin(t * 9) * 0.2 });
          c.globalAlpha = 1;
        }
        break;
      default: {
        // Emotes swoop in from both screen edges toward the middle, sirens in the corners.
        const k = a.t / a.life;
        for (const [i, d] of a.drops.entries()) {
          const t = Math.min(1, Math.max(0, (a.t - d.delay * 0.6) / 40));
          if (t <= 0 || t >= 1) continue;
          const fromLeft = i % 2 === 0;
          const x = fromLeft ? -60 + t * (this.w / 2 + 60) : this.w + 60 - t * (this.w / 2 + 60);
          const y = 40 + ((i * 53) % Math.max(60, g - 80));
          this.drawSprite(s, a.emote, x, y + 30 * t, 36 + t * 30, !fromLeft, { now });
        }
        const on = Math.floor(a.t / 8) % 2 === 0;
        c.globalAlpha = (1 - k) * 0.8;
        c.fillStyle = on ? '#ff3b30' : '#3b6dff';
        c.beginPath(); c.arc(0, 0, 60, 0, Math.PI * 2); c.fill();
        c.fillStyle = on ? '#3b6dff' : '#ff3b30';
        c.beginPath(); c.arc(this.w, 0, 60, 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1;
        if (a.t % 25 === 0) this.shake = Math.max(this.shake, 6);
        break;
      }
    }
  }

  private drawSpecialHit(a: Extract<Anim, { k: 'specialHit' }>) {
    const c = this.ctx;
    const g = this.groundY();
    const x = this.sx(a.x);
    const k = a.t / a.life;
    switch (Math.min(3, a.age)) {
      case 0: { // A column of light from the sky.
        const grad = c.createLinearGradient(0, 0, 0, g);
        grad.addColorStop(0, 'rgba(255,240,180,0)');
        grad.addColorStop(1, `rgba(255,240,180,${0.8 * (1 - k)})`);
        c.fillStyle = grad;
        c.fillRect(x - 14 * (1 - k * 0.5), 0, 28 * (1 - k * 0.5), g);
        break;
      }
      case 1: // Dust kicked up.
        c.fillStyle = `rgba(170,150,120,${0.6 * (1 - k)})`;
        for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + (i - 2) * 10 * (1 + k), g - 8 - k * 14 - (i % 2) * 6, 8 + k * 10, 0, Math.PI * 2); c.fill(); }
        break;
      case 2: { // A tombstone pops out of the ground.
        const rise = Math.min(1, a.t / 8);
        c.globalAlpha = Math.min(1, (1 - k) * 3);
        c.fillStyle = '#8b8798';
        const h = 30 * rise;
        c.beginPath(); c.moveTo(x - 11, g); c.lineTo(x - 11, g - h + 10); c.arc(x, g - h + 10, 11, Math.PI, 0); c.lineTo(x + 11, g); c.fill();
        if (rise >= 1) { c.fillStyle = '#2b2735'; c.font = 'bold 8px "Share Tech Mono", monospace'; c.textAlign = 'center'; c.fillText('RIP', x, g - 14); }
        c.globalAlpha = 1;
        break;
      }
      default: // A red blast ring.
        c.strokeStyle = `rgba(255,70,50,${1 - k})`;
        c.lineWidth = 4;
        c.beginPath(); c.arc(x, g - 24, 8 + k * 40, 0, Math.PI * 2); c.stroke();
        c.fillStyle = `rgba(255,220,120,${1 - k})`;
        c.beginPath(); c.arc(x, g - 24, 10 * (1 - k), 0, Math.PI * 2); c.fill();
        break;
    }
  }

  private drawBubble(a: Extract<Anim, { k: 'bubble' }>, now: number) {
    const t = TAUNTS[a.n - 1];
    if (!t) return;
    const c = this.ctx;
    const g = this.groundY();
    const baseX = this.sx(a.owner === 0 ? BASE_FRONT[0] - 500 : BASE_FRONT[1] + 500);
    const pop = Math.min(1, a.t / 6);
    const fade = Math.min(1, (a.life - a.t) / 20);
    c.save();
    c.globalAlpha = fade;
    c.font = '600 13px Rubik, sans-serif';
    const tw = Math.min(220, c.measureText(t.text).width);
    const bw = tw + 58, bh = 46;
    // Kept left of the facecam, which sits over the field's top right corner.
    const x = Math.max(6, Math.min(this.w - bw - 110, baseX - bw / 2));
    const y = Math.max(24, g - this.baseHeight() - 90) - (1 - pop) * 10;
    c.fillStyle = '#f7f4ff';
    c.strokeStyle = this.side(a.owner);
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(x, y, bw, bh, 10);
    c.fill();
    c.stroke();
    const tail = Math.max(x + 14, Math.min(x + bw - 14, baseX));
    c.beginPath(); c.moveTo(tail - 7, y + bh - 1); c.lineTo(tail, y + bh + 10); c.lineTo(tail + 7, y + bh - 1); c.fill();
    this.drawSprite(sprite(t.emote), t.emote, x + 24, y + bh - 7, 32, false, { now });
    c.fillStyle = '#1b1726';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(t.text, x + 46, y + bh / 2, 220);
    c.restore();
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
