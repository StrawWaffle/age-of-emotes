// Drawing the battle: canvas helpers (easing, stickers, splats, banners, damage numbers),
// the knock-out bookkeeping and the log's sentences, and the SVG marks of the result.
// Split out of vod.ts; VodScreen's battle canvas section uses them.
import { VOD_LIVES, VOD_WINS, type BattleResult, type FighterView, type Frame, type RoundResult, type Team, type VodProfile } from '../sim/vod';
import type { Looks } from '../sim/card';

/** Marker colours on paper, the same as the board's CSS. */
export const COLORS = {
  me: '#237a34', them: '#d9342b', gold: '#8f5e00', text: '#161616', atk: '#ffcf3d', hp: '#ff6b5e', ink: '#161616', blue: '#2a77c0',
  paper: '#fbfaf4', card: '#ffffff', num: '#161616', glow: '#ffe14d', mark: '#ffe14d99', status: '#7b3fc0',
};
/** The canvas takes its colours from the page's theme variables (style.css), light or dark. */
export function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  Object.assign(COLORS, {
    me: v('--me-ink', COLORS.me), them: v('--them-ink', COLORS.them), gold: v('--gold-ink', COLORS.gold),
    text: v('--ink', COLORS.text), ink: v('--ink', COLORS.ink), blue: v('--frozen-ink', COLORS.blue),
    atk: v('--atk', COLORS.atk), hp: v('--hp', COLORS.hp), paper: v('--paper', COLORS.paper), card: v('--card', COLORS.card),
    num: v('--num-ink', COLORS.num), glow: v('--glow', COLORS.glow), mark: v('--mark', COLORS.mark), status: v('--status-ink', COLORS.status),
  });
}
export const HAND = '"Patrick Hand", "Segoe Print", "Comic Sans MS", cursive';
export const NUM = 'Rubik, system-ui, sans-serif';
/** Battle effects that outlive their frame. Times are battle time. */
export type Fx =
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

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const easeOut = (x: number) => 1 - (1 - x) ** 3;
export const easeIn = (x: number) => x ** 3;
/** Falls and bounces twice before it settles. */
export const bounceOut = (x: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

export function floatText(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, alpha: number, size: number) {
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

/**
 * Who falls in which frame, who knocked them out (from the hit that took them, in
 * that frame or the one before), and the frame of the last knock-out before the end:
 * the one that settles the battle.
 */
export function knockouts(res: BattleResult) {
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
export function burstPath(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (let k = 0; k < 20; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 10;
    const rr = k % 2 ? r * 0.7 : r;
    if (k === 0) c.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    else c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  c.closePath();
}

/** A heart around (x, y), about 2r wide, as the current path. */
export function heartPath(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.moveTo(x, y + r * 0.9);
  c.bezierCurveTo(x - r * 1.3, y + r * 0.1, x - r * 1.05, y - r * 1.05, x - r * 0.45, y - r * 0.95);
  c.bezierCurveTo(x - r * 0.15, y - r * 0.9, x, y - r * 0.65, x, y - r * 0.45);
  c.bezierCurveTo(x, y - r * 0.65, x + r * 0.15, y - r * 0.9, x + r * 0.45, y - r * 0.95);
  c.bezierCurveTo(x + r * 1.05, y - r * 1.05, x + r * 1.3, y + r * 0.1, x, y + r * 0.9);
  c.closePath();
}

/* ------------------------------------------------------------ battle drawing helpers */

/** Sizes of the battle field for one battle on one canvas (VodScreen.layout). */
export type Layout = { n: number; margin: number; slotW: number; gapHalf: number; r: number; lab: number; unitH: number; ground: number };
/** How long each kind of battle effect lasts, in battle time. */
export const FX_LIFE: Record<Fx['k'], number> = { lines: 300, splat: 520, dmg: 750, fly: 650, x: 2000, star: 900, crumple: 900, erase: 800, label: 2000, mark: 2800 };
/** Red ink for hits: the tint on a struck emote and the damage sticker. */
export const HIT_RED = '#e0312a';
/** Emotes that shoot: their shots are ink blots, everyone else's paper balls. */
export const SHOOTERS = new Set(['YEEHAW', 'PARDNER', 'monkaGun', 'BLICKY']);

export const isClassNote = (note: string) => /^(Your|Their) classes: /.test(note);
/** A number from 0 to 1 that is always the same for the same seed. */
export function rand(n: number) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** A sentence for a frame that has hits but no words of its own (a clash), for the log. */
/** What a frame's hits were, in words; the first three unless `all`. */
export function hitsSentence(f: Frame, prev: Frame, all = false): string {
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
export function maxDmg(f: Frame) {
  return f.hits.reduce((m, x) => Math.max(m, x.dmg), 0);
}

export function gainText(a: number, hp: number) {
  return a > 0 && hp > 0 ? `+${a}/+${hp}` : a > 0 ? `+${a} attack` : `+${hp} health`;
}

/**
 * An ability going off, like a card triggering: an ink ring snaps out from the emote and
 * short pen strokes fly off it, wider for a bigger effect. Over in the first third of the beat.
 */
export function triggerBurst(c: CanvasRenderingContext2D, x: number, y: number, unitH: number, t: number, hv: number, color: string) {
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
export function keyword(f: Frame, prev: Frame | null): string | null {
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
export function beatStickers(frames: Frame[], p: number, i: number) {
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
export function shortLine(s: string, max = 34) {
  if (s.length <= max) return s;
  const first = /^[^.!?]{6,}[.!?]/.exec(s)?.[0];
  if (first && first.length <= max) return first;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(10, cut.lastIndexOf(' ')))}\u2026`;
}

/** Text cut to fit a width, ending in an ellipsis. */
export function fitText(c: CanvasRenderingContext2D, text: string, maxW: number) {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}\u2026`).width > maxW) t = t.slice(0, -1);
  return `${t}\u2026`;
}

/** A highlighter wash: two marker passes with slanted ends, as the current fill. */
export function highlighter(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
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
export function sticker(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, alpha: number, k: number, w: number, seed: number) {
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
export function tab(c: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, fs: number, fill: string, ink: string) {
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
export function splat(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'splat' }>, age: number) {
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
export function impactLines(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'lines' }>, age: number) {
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
export function dmgSticker(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'dmg' }>, age: number, w: number) {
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
export function xMark(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'x' }>, age: number) {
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
export function inkStar(c: CanvasRenderingContext2D, s: Extract<Fx, { k: 'star' }>, age: number) {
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
export function banner(c: CanvasRenderingContext2D, text: string, x: number, y: number, t: number, size: number, color: string = COLORS.ink, mood?: 'win' | 'loss' | 'draw') {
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

export const SVG_NS = 'http://www.w3.org/2000/svg';
export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Lives as hearts, the lost ones crossed out; the one just lost is crossed out as you watch. */
export function lifeMarks(after: number, before: number) {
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
export function tallyMarks(after: number, before: number) {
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

export function pauseGlyph() {
  const svg = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'glyph' });
  svg.append(svgEl('rect', { x: 3, y: 2.5, width: 3.6, height: 11, rx: 1 }), svgEl('rect', { x: 9.4, y: 2.5, width: 3.6, height: 11, rx: 1 }));
  return svg;
}

export function playGlyph() {
  const svg = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'glyph' });
  svg.append(svgEl('path', { d: 'M4 2.5 L13.5 8 L4 13.5Z' }));
  return svg;
}

/* ------------------------------------------------------------ battle timing and state (shared with vod-battle.ts) */

export const STATUS_TAG: Record<string, string> = { muted: 'Muted', jaq: "JAQ'd", sus: 'Sus', cooked: 'Cooked' };
/** The lines walking in before a battle, at 1×, while the shop slides away. */
export const INTRO_MS = 750;

/** How long a hit holds still on contact, in real ms. */
export const HIT_STOP_MS = 70;
/** 1× is this much slower than the frame lengths below, so a battle can be followed blow by blow. */
export const PACE = 1.45;
/**
 * How heavy a blow is, 0 to 1, by its damage: 3 or less is light, 17 or more is as heavy as
 * it gets. Heavier blows wind up longer, hold longer on contact, shake harder and splash
 * bigger, like big minions in card battlers.
 */
export const heft = (dmg: number) => clamp01((dmg - 3) / 14);
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export type Watching = {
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
