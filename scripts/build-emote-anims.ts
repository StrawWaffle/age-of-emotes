/**
 * Copies destiny.gg's CSS-only emote animations (transforms, shakes, glows) for the
 * roster and held items out of a saved emotes.css, and writes:
 *
 *   src/client/emote-anims.generated.css   keyframes and rules for the shop and line cards
 *   src/client/emote-anims.generated.json  the same motion sampled for the battle canvas
 *
 *   npm run anims             (reads content/dgg-emotes.css)
 *   npm run anims -- --fetch  (saves the live https://r2cdn.destiny.gg/emotes/emotes.css first)
 *
 * Strips (background-position in steps()) are left out: the client plays those itself
 * from sprites.generated.json, since each holiday picture has its own strip. Rules that
 * depend on a neighbour, a chatter or a combo are left out too; only `.emote.NAME`,
 * `.emote.NAME:hover`, their ::before/::after, and a chatter's rare look
 * (`[data-username] .emote.NAME`, used when the emote has no other animation) count.
 *
 * Lengths are written as `calc(Npx*var(--k))`: --k is the card's drawn height over the
 * picture's own, so a 3px shake on a 30px emote is 8px on an 80px card (glows use --kf).
 * The canvas table holds a 2D matrix (and opacity) per step of about 1/30 s (at most 45
 * steps), in units of the emote's height, relative to the top left of its box, with
 * transform-origin already applied.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const CSS_FILE = join(root, 'content/dgg-emotes.css');
const OUT_CSS = join(root, 'src/client/emote-anims.generated.css');
const OUT_JSON = join(root, 'src/client/emote-anims.generated.json');

if (process.argv.includes('--fetch')) {
  const res = await fetch('https://r2cdn.destiny.gg/emotes/emotes.css');
  if (!res.ok) throw new Error(`emotes.css: HTTP ${res.status}`);
  writeFileSync(CSS_FILE, await res.text());
}

/** Longest a card's "play once" may run; destiny.gg's counts are cut to fit (at least one run). */
const PLAY_MAX_MS = 3000;
const SAMPLE_MS = 1000 / 30;
/** Long, slow motions get fewer samples; the canvas blends between neighbours. */
const MAX_SAMPLES = 45;
// The battle loops `loop` while an emote acts; emotes in CSS_IDLE (src/client/visuals.ts)
// also play `play` over and over while standing, so only those get a play table.
const visualsSrc = readFileSync(join(root, 'src/client/visuals.ts'), 'utf8');
const idle = new Set([...(/CSS_IDLE = new Set\(\[([^\]]*)\]/.exec(visualsSrc)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]!));
/** Cards loop while hovered or picked: the picture in a .fig's .pic (style.css has the same for strips). */
const LOOP = ':is(.fig:hover,.fig.on)>.pic>';

// ------------------------------------------------------------------ the roster

const vodSrc = readFileSync(join(root, 'src/sim/vod-roster.ts'), 'utf8');
const names = new Set<string>();
for (const m of vodSrc.matchAll(/\bd\('([^']+)'|\{ id: '([^']+)'/g)) names.add((m[1] ?? m[2])!);

type SpriteInfo = { w: number; h: number; frameW: number };
const sprites = JSON.parse(readFileSync(join(root, 'src/client/sprites.generated.json'), 'utf8')) as Record<string, Record<string, SpriteInfo>>;

// ------------------------------------------------------------------ CSS blocks

const css = readFileSync(CSS_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

type Block = { sel: string; body: string };
function blocks(src: string): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    const sel = src.slice(i, open).trim().replace(/\s+/g, ' ');
    let depth = 1;
    let j = open + 1;
    while (depth && j < src.length) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    out.push({ sel, body: src.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

/** Declarations in order; a later one of the same property wins. Lines commented with // are dropped. */
function decls(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of body.split(';')) {
    const c = part.indexOf(':');
    if (c < 0) continue;
    const prop = part.slice(0, c).trim().toLowerCase();
    if (!/^[a-z-]+$/.test(prop)) continue;
    out.set(prop, part.slice(c + 1).trim().replace(/\s+/g, ' ').replace(/\s*!important$/, ''));
  }
  return out;
}

const all = blocks(css);
const keyframes = new Map<string, Block>();
for (const b of all) {
  const m = /^@keyframes\s+([\w-]+)$/.exec(b.sel);
  if (m) keyframes.set(m[1]!, b); // the last one of a name wins, as in the browser
}

// ------------------------------------------------------------------ values

/** Splits on commas that are not inside brackets. */
function splitTop(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === sep && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const splitSpace = (s: string) => splitTop(s.trim(), ' ').filter(Boolean);

type Anim = { name: string; dur: number; delay: number; count: number; timing: string; dir: string; fill: string };
const KEYWORDS = /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|infinite|normal|reverse|alternate|alternate-reverse|none|forwards|backwards|both|running|paused)$/;

function parseTime(s: string) {
  const m = /^(-?[\d.]+)(m?s)$/.exec(s);
  return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : null;
}

function parseAnimation(value: string): Anim[] | 'none' {
  if (value.trim() === 'none') return 'none';
  const out: Anim[] = [];
  for (const one of splitTop(value)) {
    const a: Anim = { name: '', dur: 0, delay: 0, count: 1, timing: 'ease', dir: 'normal', fill: 'none' };
    let times = 0;
    // `YUMP-anim-hover.35s`: destiny.gg's sheet has one name glued to its duration.
    for (const tok of splitSpace(one.replace(/([a-zA-Z])(\.\d+m?s)\b/g, '$1 $2'))) {
      const t = parseTime(tok);
      if (t !== null) { if (times++ === 0) a.dur = t; else a.delay = t; continue; }
      if (/^(steps|cubic-bezier)\(/.test(tok) || /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$/.test(tok)) { a.timing = tok; continue; }
      if (tok === 'infinite') { a.count = Infinity; continue; }
      if (/^[\d.]+$/.test(tok)) { a.count = Number(tok); continue; }
      if (/^(normal|reverse|alternate|alternate-reverse)$/.test(tok)) { a.dir = tok; continue; }
      if (/^(forwards|backwards|both)$/.test(tok)) { a.fill = tok; continue; }
      if (!KEYWORDS.test(tok)) a.name = tok;
    }
    if (a.name && a.dur > 0) out.push(a);
  }
  return out;
}

// ------------------------------------------------------------------ keyframes

/** One keyframe: where it sits (0..1), its declarations, and the timing for the segment it starts. */
type Frame = { at: number; d: Map<string, string>; timing?: string };

/** Properties copied to our cards. left/top and a gliding background-position become `translate`. */
const KEEP = new Set(['transform', 'transform-origin', 'translate', 'rotate', 'scale', 'filter', 'opacity', 'clip-path']);
const KEEP_PSEUDO = new Set([...KEEP, 'box-shadow', 'width', 'height', 'top', 'left', 'background-color']);

/**
 * The keyframes we keep for an animation. `baseY` is the rule's own background-position y
 * (ZoomerSippy sits 5px down), so a glide to `0 0` becomes a 5px rise.
 */
function framesOf(name: string, pseudo: boolean, timing: string, baseY = 0): Frame[] | null {
  const kf = keyframes.get(name);
  if (!kf) return null;
  const stepped = /^steps|^step-/.test(timing);
  const out: Frame[] = [];
  for (const b of blocks(kf.body)) {
    const d = decls(b.body);
    const keep = new Map<string, string>();
    let tx: string | null = null;
    let ty: string | null = null;
    for (const [p, v] of d) {
      if (p === 'animation-timing-function') continue;
      if ((pseudo ? KEEP_PSEUDO : KEEP).has(p)) { keep.set(p, v); continue; }
      if (pseudo) continue;
      if (p === 'left') tx = v;
      else if (p === 'top') ty = v;
      // A gliding background moves the picture in its box: kept as an up-and-down bob only,
      // since a sideways shift on a strip sheet would show the next frame (PARDNER-pause).
      else if (p === 'background-position' && !stepped) {
        const y = splitSpace(v)[1];
        if (y !== undefined) ty = `${len(y, 0) - baseY}px`;
      }
    }
    if (tx !== null || ty !== null) {
      const [x0 = '0px', y0 = '0px'] = keep.has('translate') ? splitSpace(keep.get('translate')!) : [];
      keep.set('translate', `${tx ?? x0} ${ty ?? y0}`);
    }
    if (!keep.size) continue;
    const t = d.get('animation-timing-function');
    for (const sel of splitTop(b.sel)) {
      const at = sel === 'from' ? 0 : sel === 'to' ? 1 : Number(sel.replace('%', '')) / 100;
      if (!Number.isFinite(at)) continue;
      out.push({ at, d: keep, ...(t ? { timing: t } : {}) });
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out.length ? out : null;
}

// ------------------------------------------------------------------ CSS output

/**
 * Nonzero px lengths become calc(Npx*var(--k)), so the motion grows with the card. Glows
 * (filter, box-shadow) use --kf, which stops growing at 1.5x so a big card's aura stays on it.
 */
function scalePx(v: string, prop = '') {
  const k = prop === 'filter' || prop === 'box-shadow' ? '--kf' : '--k';
  return v.replace(/(^|[\s(,])(-?\d*\.?\d+)px\b/g, (_, pre: string, n: string) => (Number(n) === 0 ? `${pre}0px` : `${pre}calc(${n}px*var(${k}))`));
}

function cssKeyframes(id: string, frames: Frame[]) {
  const byAt = new Map<number, string[]>();
  for (const f of frames) {
    const body = [...f.d].map(([p, v]) => `${p}:${scalePx(v, p)}`);
    if (f.timing) body.push(`animation-timing-function:${f.timing}`);
    byAt.set(f.at, [...(byAt.get(f.at) ?? []), ...body]);
  }
  const rows = [...byAt].map(([at, body]) => `${+(at * 100).toFixed(3)}%{${body.join(';')}}`);
  return `@keyframes ${id}{${rows.join('')}}`;
}

const fmtMs = (ms: number) => `${+ms.toFixed(1)}ms`;
function cssAnim(id: string, a: Anim, count: number) {
  return [id, fmtMs(a.dur), a.timing, a.delay ? fmtMs(a.delay) : '', count === Infinity ? 'infinite' : String(count), a.dir !== 'normal' ? a.dir : '', a.fill !== 'none' ? a.fill : '']
    .filter(Boolean).join(' ');
}

/** Cut the repeat count so a play-once runs at most PLAY_MAX_MS (but always once). */
function playCount(a: Anim) {
  const fit = Math.floor((PLAY_MAX_MS - Math.max(0, a.delay)) / a.dur);
  return Math.max(1, Math.min(a.count === Infinity ? 1 : a.count, fit));
}

// ------------------------------------------------------------------ sampling (canvas)

type Fn = [string, number[]];
type Mat = [number, number, number, number, number, number];
const I: Mat = [1, 0, 0, 1, 0, 0];
const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

function len(v: string, box: number): number {
  const m = /^(-?\d*\.?\d+)(px|%)?$/.exec(v.trim());
  if (!m) return 0;
  return m[2] === '%' ? (Number(m[1]) / 100) * box : Number(m[1]);
}
function angle(v: string): number {
  const m = /^(-?\d*\.?\d+)(deg|rad|turn|grad)?$/.exec(v.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2] === 'rad' ? n : m[2] === 'turn' ? n * 2 * Math.PI : m[2] === 'grad' ? (n * Math.PI) / 200 : (n * Math.PI) / 180;
}

/** A transform list as canonical functions: translate(px,px), rotate(rad), scale(x,y), skew(rad,rad). */
function parseTransform(v: string, w: number, h: number): Fn[] | null {
  if (v.trim() === 'none') return [];
  const out: Fn[] = [];
  for (const m of v.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const f = m[1]!.toLowerCase();
    const args = m[2]!.split(/\s*,\s*|\s+/).filter(Boolean);
    const a0 = args[0] ?? '0';
    const a1 = args[1];
    switch (f) {
      case 'translate': out.push(['translate', [len(a0, w), a1 ? len(a1, h) : 0]]); break;
      case 'translatex': out.push(['translate', [len(a0, w), 0]]); break;
      case 'translatey': out.push(['translate', [0, len(a0, h)]]); break;
      case 'rotate': case 'rotatez': out.push(['rotate', [angle(a0)]]); break;
      case 'scale': out.push(['scale', [Number(a0), a1 !== undefined ? Number(a1) : Number(a0)]]); break;
      case 'scalex': out.push(['scale', [Number(a0), 1]]); break;
      case 'scaley': out.push(['scale', [1, Number(a0)]]); break;
      case 'skew': out.push(['skew', [angle(a0), a1 ? angle(a1) : 0]]); break;
      case 'skewx': out.push(['skew', [angle(a0), 0]]); break;
      case 'skewy': out.push(['skew', [0, angle(a0)]]); break;
      default: return null; // 3D and matrix(): not used by the roster
    }
  }
  return out;
}
const identityOf = (f: Fn): Fn => [f[0], f[0] === 'scale' ? [1, 1] : f[1].map(() => 0)];

function fnMatrix([f, a]: Fn): Mat {
  switch (f) {
    case 'translate': return [1, 0, 0, 1, a[0]!, a[1]!];
    case 'rotate': { const c = Math.cos(a[0]!), s = Math.sin(a[0]!); return [c, s, -s, c, 0, 0]; }
    case 'scale': return [a[0]!, 0, 0, a[1]!, 0, 0];
    case 'skew': return [1, Math.tan(a[1]!), Math.tan(a[0]!), 1, 0, 0];
    default: return I;
  }
}
const listMatrix = (l: Fn[]) => l.reduce((m, f) => mul(m, fnMatrix(f)), I);

function lerpList(a: Fn[], b: Fn[], u: number): Mat {
  const n = Math.max(a.length, b.length);
  const A = Array.from({ length: n }, (_, i) => a[i] ?? identityOf(b[i]!));
  const B = Array.from({ length: n }, (_, i) => b[i] ?? identityOf(a[i]!));
  if (A.every((f, i) => f[0] === B[i]![0])) {
    return listMatrix(A.map((f, i) => [f[0], f[1].map((x, k) => x + (B[i]![1][k]! - x) * u)] as Fn));
  }
  // Different functions: blend the matrices (close enough for these small motions).
  const ma = listMatrix(a);
  const mb = listMatrix(b);
  return ma.map((x, k) => x + (mb[k]! - x) * u) as Mat;
}

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t: number) => ((ax * t + bx) * t + cx) * t;
  const Y = (t: number) => ((ay * t + by) * t + cy) * t;
  return (x: number) => {
    let lo = 0, hi = 1, t = x;
    for (let k = 0; k < 30; k++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; }
    return Y(t);
  };
}
function easing(tf: string): (u: number) => number {
  const named: Record<string, [number, number, number, number]> = {
    ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1],
  };
  if (tf === 'linear') return (u) => u;
  if (named[tf]) return bezier(...named[tf]);
  const cb = /^cubic-bezier\(([^)]*)\)$/.exec(tf);
  if (cb) { const [a, b, c, d] = cb[1]!.split(',').map(Number); return bezier(a!, b!, c!, d!); }
  const st = /^steps\((\d+)\s*(?:,\s*([\w-]+))?\)$/.exec(tf);
  if (st) {
    const n = Number(st[1]);
    const start = st[2] === 'start' || st[2] === 'jump-start';
    return (u) => Math.min(1, (start ? Math.ceil(u * n) : Math.floor(u * n)) / n);
  }
  if (tf === 'step-start') return (u) => (u > 0 ? 1 : 0);
  if (tf === 'step-end') return (u) => (u >= 1 ? 1 : 0);
  return (u) => u;
}

type Box = { w: number; h: number };
type Sub = { a: Anim; count: number; frames: Frame[]; origin: string };

/** Where an animation is (0..1 through an iteration) at time t, or null when it has no effect. */
function progress(s: Sub, t: number): number | null {
  const { a, count } = s;
  const active = t - a.delay;
  const total = a.dur * count;
  const fillsBack = a.fill === 'backwards' || a.fill === 'both';
  const fillsFwd = a.fill === 'forwards' || a.fill === 'both';
  let iter: number;
  let p: number;
  if (active < 0) { if (!fillsBack) return null; iter = 0; p = 0; }
  else if (active >= total) {
    if (!fillsFwd) return null;
    iter = Math.ceil(count) - 1; p = count % 1 || 1;
  } else { iter = Math.floor(active / a.dur); p = (active % a.dur) / a.dur; }
  const rev = a.dir === 'reverse' || (a.dir === 'alternate' && iter % 2 === 1) || (a.dir === 'alternate-reverse' && iter % 2 === 0);
  return rev ? 1 - p : p;
}

/** A property's value at progress p, as a segment [from, to, eased u], keyframes without it skipped. */
function segment(s: Sub, prop: string, p: number): [string | null, string | null, number] | null {
  const fs = s.frames.filter((f) => f.d.has(prop));
  if (!fs.length) return null;
  const pts: { at: number; v: string | null; timing?: string }[] = fs.map((f) => ({ at: f.at, v: f.d.get(prop)!, timing: f.timing }));
  if (pts[0]!.at > 0) pts.unshift({ at: 0, v: null });
  if (pts[pts.length - 1]!.at < 1) pts.push({ at: 1, v: null });
  let k = 0;
  while (k < pts.length - 2 && p >= pts[k + 1]!.at) k++;
  const A = pts[k]!;
  const B = pts[k + 1]!;
  const span = B.at - A.at;
  const u = span > 0 ? Math.min(1, Math.max(0, (p - A.at) / span)) : 1;
  return [A.v, B.v, easing(A.timing ?? s.a.timing)(u)];
}

function originOf(v: string, box: Box): [number, number] {
  const words: Record<string, string> = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%' };
  let [x = '50%', y = '50%'] = splitSpace(v).map((t) => words[t] ?? t);
  if (/^(top|bottom)$/.test(splitSpace(v)[0] ?? '')) [x, y] = [y, x];
  return [len(x, box.w), len(y, box.h)];
}

/** The element's matrix and opacity at time t (in px of the emote's own size). */
function sampleAt(subs: Sub[], t: number, box: Box): { m: Mat; o: number } {
  let transform: Mat | null = null;
  let origin = '50% 50%';
  let translate: [number, number] = [0, 0];
  let opacity = 1;
  for (const s of subs) {
    const p = progress(s, t);
    if (p === null) continue;
    const tr = segment(s, 'transform', p);
    if (tr) {
      const a = tr[0] === null ? null : parseTransform(tr[0], box.w, box.h);
      const b = tr[1] === null ? null : parseTransform(tr[1], box.w, box.h);
      if (a !== null || b !== null) {
        transform = lerpList(a ?? (b ?? []).map(identityOf), b ?? (a ?? []).map(identityOf), tr[2]);
        origin = s.origin;
        const o = segment(s, 'transform-origin', p);
        const ov = o?.[0] ?? o?.[1];
        if (ov && /^(-?\d*\.?\d+(px|%)?|left|right|top|bottom|center)(\s|$)/.test(ov)) origin = ov;
      }
    }
    const tl = segment(s, 'translate', p);
    if (tl) {
      const xy = (v: string | null): [number, number] => { const [x = '0', y = '0'] = v ? splitSpace(v) : []; return [len(x, box.w), len(y, box.h)]; };
      const a = xy(tl[0]);
      const b = xy(tl[1]);
      translate = [a[0] + (b[0] - a[0]) * tl[2], a[1] + (b[1] - a[1]) * tl[2]];
    }
    const op = segment(s, 'opacity', p);
    if (op) {
      const a = op[0] === null ? 1 : Number(op[0]);
      const b = op[1] === null ? 1 : Number(op[1]);
      opacity = a + (b - a) * op[2];
    }
  }
  const [ox, oy] = originOf(origin, box);
  let m: Mat = [1, 0, 0, 1, translate[0], translate[1]];
  if (transform) m = mul(m, mul([1, 0, 0, 1, ox, oy], mul(transform, [1, 0, 0, 1, -ox, -oy])));
  return { m, o: opacity };
}

type Track = { ms: number; m: number[]; o?: number[] };
function track(subs: Sub[], box: Box, loop: boolean): Track | null {
  if (!subs.length) return null;
  // A loop repeats its longest part; a play runs until the last part ends.
  const len = loop ? Math.max(...subs.map((s) => s.a.dur)) : Math.max(...subs.map((s) => s.a.delay + s.a.dur * s.count));
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(len / SAMPLE_MS)));
  const ms = len / n;
  const m: number[] = [];
  const o: number[] = [];
  let moves = false;
  for (let k = 0; k < n; k++) {
    const t = k * ms;
    const at = loop ? subs.map((s) => ({ ...s, a: { ...s.a, delay: 0 } })) : subs;
    const v = sampleAt(at, t, box);
    // In units of the emote's height, so the canvas can scale it to any size.
    const row = [v.m[0], v.m[1], v.m[2], v.m[3], v.m[4] / box.h, v.m[5] / box.h].map((x) => +x.toFixed(3));
    if (row.some((x, i) => x !== I[i])) moves = true;
    m.push(...row);
    o.push(+v.o.toFixed(3));
    if (v.o !== 1) moves = true;
  }
  if (!moves) return null;
  return { ms: +ms.toFixed(2), m, ...(o.some((x) => x !== 1) ? { o } : {}) };
}

// ------------------------------------------------------------------ per emote

const cssOut: string[] = [];
const kfOut: string[] = [];
const table: Record<string, { play?: Track; loop?: Track }> = {};
const summary: string[] = [];
const madeKf = new Map<string, string>();

/** One @keyframes per distinct motion: destiny.gg's hover versions are often copies. */
function kfId(name: string, frames: Frame[]) {
  const body = cssKeyframes('', frames);
  let id = madeKf.get(body);
  if (!id) {
    id = `aoe-${name}`;
    madeKf.set(body, id);
    kfOut.push(body.replace('@keyframes ', `@keyframes ${id}`));
  }
  return id;
}

for (const name of [...names].sort()) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pick = (re: RegExp) => {
    const out = new Map<string, string>();
    for (const b of all) {
      if (b.sel.startsWith('@')) continue;
      if (splitTop(b.sel).some((s) => re.test(s))) for (const [p, v] of decls(b.body)) out.set(p, v);
    }
    return out;
  };
  const base = pick(new RegExp(`^\\.emote\\.${esc}$`));
  const hover = pick(new RegExp(`^\\.emote\\.${esc}:hover$`));
  const rare = pick(new RegExp(`^\\[data-username="[^"]+"\\] \\.emote\\.${esc}$`));
  const pseudo = (which: string, hov: boolean) => pick(new RegExp(`^\\.emote\\.${esc}${hov ? ':hover' : ''}::?${which}$`));

  const spr = sprites[name]?.['1'];
  const box: Box = { w: spr?.frameW ?? 32, h: spr?.h ?? 32 };
  const origin = base.get('transform-origin') ?? '50% 50%';

  const baseY = len(splitSpace(base.get('background-position') ?? '0 0')[1] ?? '0', 0);
  const subsOf = (anims: Anim[] | 'none' | undefined, isPseudo: boolean, loop: boolean): Sub[] => {
    if (!anims || anims === 'none') return [];
    const out: Sub[] = [];
    for (const a of anims) {
      const frames = framesOf(a.name, isPseudo, a.timing, baseY);
      if (!frames) continue;
      out.push({ a, count: loop ? Infinity : playCount(a), frames, origin });
    }
    return out;
  };
  let baseAnims = base.has('animation') ? parseAnimation(base.get('animation')!) : undefined;
  let used = 'own';
  if (!subsOf(baseAnims, false, false).length && rare.has('animation')) { baseAnims = parseAnimation(rare.get('animation')!); used = 'rare'; }
  const play = subsOf(baseAnims, false, false);
  const hoverAnims = hover.has('animation') ? parseAnimation(hover.get('animation')!) : undefined;
  // A hover that stops the animation (YEEHAW, PARDNER) or has none of its own: loop the play.
  let loop = subsOf(hoverAnims, false, true);
  if (!loop.length) loop = play.map((s) => ({ ...s, count: Infinity, a: { ...s.a, delay: 0 } }));

  const sel = `.emo[data-a="${name}"]`;
  const rules: string[] = [];
  if (play.length || loop.length) {
    if (origin !== '50% 50%') rules.push(`${sel}>.emo-p{transform-origin:${scalePx(origin)}}`);
    if (play.length) rules.push(`${sel}.play>.emo-p{animation:${[...play.map((s) => cssAnim(kfId(s.a.name, s.frames), s.a, s.count)), 'var(--sp, none)'].join(',')}}`);
    if (loop.length) rules.push(`${LOOP}${sel}>.emo-p{animation:${[...loop.map((s) => cssAnim(kfId(s.a.name, s.frames), { ...s.a, delay: Math.max(0, s.a.delay) }, Infinity)), 'var(--sl, none)'].join(',')}}`);
  }
  // ::before/::after decorations (temmieDank's glowing eyes).
  for (const which of ['before', 'after']) {
    const pb = pseudo(which, false);
    if (!pb.size) continue;
    const ph = pseudo(which, true);
    const pPlay = subsOf(pb.has('animation') ? parseAnimation(pb.get('animation')!) : undefined, true, false);
    let pLoop = subsOf(ph.has('animation') ? parseAnimation(ph.get('animation')!) : undefined, true, true);
    if (!pLoop.length) pLoop = pPlay.map((s) => ({ ...s, count: Infinity }));
    if (!pPlay.length && !pLoop.length) continue;
    const look = [...pb].filter(([p]) => p !== 'animation' && KEEP_PSEUDO.has(p) || p === 'content' || p === 'position' || p === 'border-radius')
      .map(([p, v]) => `${p}:${scalePx(v, p)}`);
    rules.push(`${sel}>.emo-p::${which}{${look.join(';')}}`);
    if (pPlay.length) rules.push(`${sel}.play>.emo-p::${which}{animation:${pPlay.map((s) => cssAnim(kfId(s.a.name, s.frames), s.a, s.count)).join(',')}}`);
    if (pLoop.length) rules.push(`${LOOP}${sel}>.emo-p::${which}{animation:${pLoop.map((s) => cssAnim(kfId(s.a.name, s.frames), s.a, Infinity)).join(',')}}`);
  }
  if (!rules.length) continue;
  cssOut.push(...rules);
  const t: { play?: Track; loop?: Track } = {};
  const tp = idle.has(name) ? track(play, box, false) : null;
  const tl = track(loop, box, true);
  if (tp) t.play = tp;
  if (tl) t.loop = tl;
  if (tp || tl) table[name] = t;
  summary.push(`${name}${used === 'rare' ? ' (rare look)' : ''}: ${[...new Set([...play, ...loop].map((s) => s.a.name))].join(', ')}${tp || tl ? '' : ' [cards only]'}`);
}

const header = '/* Generated by scripts/build-emote-anims.ts from destiny.gg\'s emotes.css (content/dgg-emotes.css). Do not edit. */\n';
const cssText = `${header}${kfOut.join('\n')}\n${cssOut.join('\n')}\n`;
writeFileSync(OUT_CSS, cssText);
const jsonText = JSON.stringify(table) + '\n';
writeFileSync(OUT_JSON, jsonText);
console.log(summary.join('\n'));
console.log(`\n${Object.keys(table).length} canvas tables; ${OUT_CSS.replace(root, '.')} ${(cssText.length / 1024).toFixed(1)} KB, ${OUT_JSON.replace(root, '.')} ${(jsonText.length / 1024).toFixed(1)} KB`);
