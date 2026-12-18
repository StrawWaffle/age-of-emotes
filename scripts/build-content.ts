/**
 * Copies the roster's emote pictures (normal and holiday versions) out of the emote
 * history and writes src/client/sprites.generated.json, plus the usage numbers the
 * sim reads (src/sim/usage.generated.json, from content/emote-usage.json).
 *
 *   EMOTE_HISTORY=../dgg-dvr/site/data/emote-history npm run content
 *
 * The history is DGG DVR's mirror of every emotes.json/css since 2022 (see the wiki,
 * data-sources.md). Usage comes from scripts/emote_usage.py run against dgg-archive.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { z } from 'zod';

const root = resolve(import.meta.dirname, '..');
const hist = resolve(root, process.env.EMOTE_HISTORY ?? '../dgg-dvr/site/data/emote-history');

const IndexSchema = z.object({
  files: z.record(z.string(), z.array(z.object({ from: z.string(), until: z.string().nullable(), file: z.string() }))),
});
const EmoteSchema = z.object({
  prefix: z.string(),
  theme: z.coerce.number().nullish(),
  /** Who destiny.gg credits for the picture (its right-click menu); free text, often missing. */
  creator: z.string().nullish(),
  image: z.array(z.object({ url: z.string(), name: z.string(), width: z.number(), height: z.number() })).min(1),
});

const index = IndexSchema.parse(JSON.parse(readFileSync(join(hist, 'index.json'), 'utf8')));
const jsonVersions = index.files['emotes/emotes.json'] ?? [];
const cssVersions = index.files['emotes/emotes.css'] ?? [];

// The emote names the game uses, read straight from the roster source so there is one list.
const rosterSrc = readFileSync(join(root, 'src/sim/roster.ts'), 'utf8');
const names = new Set<string>();
for (const m of rosterSrc.matchAll(/(?:(?:melee|ranged|heavy): \[([^\]]+)\]|turret: '([^']+)'|special: '([^']+)')/g)) {
  if (m[1]) for (const n of m[1].matchAll(/'([^']+)'/g)) names.add(n[1]!);
  if (m[2]) names.add(m[2]);
  if (m[3]) names.add(m[3]);
}
// VOD mode's roster and held items (src/sim/vod-roster.ts).
const vodSrc = readFileSync(join(root, 'src/sim/vod-roster.ts'), 'utf8');
for (const m of vodSrc.matchAll(/\bd\('([^']+)'|\{ id: '([^']+)'/g)) names.add((m[1] ?? m[2])!);
// Thrown things, team emotes and chat reactions (src/client/visuals.ts).
const visualsSrc = readFileSync(join(root, 'src/client/visuals.ts'), 'utf8');
for (const list of ['EXTRA_EMOTES', 'CHAT_EMOTES']) {
  const m = new RegExp(`${list} = \\[([^\\]]+)\\]`).exec(visualsSrc);
  if (m) for (const n of m[1]!.matchAll(/'([^']+)'/g)) names.add(n[1]!);
}

type Sprite = { file: string; w: number; h: number; frameW: number; frames: number; ms?: number; still?: number; credit?: string };
const out: Record<string, Partial<Record<1 | 2 | 3 | 4, Sprite>>> = {};

/** One frame's width for an animated strip, from the CSS that was live at that time. */
function frameWidth(name: string, at: string, imgW: number): number {
  const v = [...cssVersions].reverse().find((c) => c.from <= at) ?? cssVersions[0];
  if (!v) return imgW;
  const css = readFileSync(join(hist, v.file), 'utf8');
  let best = imgW;
  const re = new RegExp(`(?<![\\w.:-])\\.emote\\.${name}\\s*\\{([^}]*)\\}`, 'g');
  for (const m of css.matchAll(re)) {
    const w = /(?<![-\w])width:\s*(\d+)px/.exec(m[1]!);
    if (w && Number(w[1]) >= 8) best = Math.min(best, Number(w[1]));
  }
  return best;
}

/** Frame times outside this are bursts or holds, not the emote's pace. */
const clampMs = (ms: number) => Math.round(Math.min(250, Math.max(30, ms)));

/**
 * Milliseconds per frame from destiny.gg's own animation (duration / steps), but only
 * when that CSS was written for this very picture (its strip width matches): the CSS
 * often still describes an older upload of the emote.
 */
function frameMs(name: string, at: string, imgW: number): number | undefined {
  const v = [...cssVersions].reverse().find((c) => c.from <= at) ?? cssVersions[0];
  if (!v) return undefined;
  const css = readFileSync(join(hist, v.file), 'utf8');
  const re = new RegExp(`(?<![\\w.:-])\\.emote\\.${name}\\s*\\{([^}]*)\\}`, 'g');
  const bodies = [...css.matchAll(re)].map((m) => m[1]!);
  const stripW = Math.max(0, ...bodies.map((b) => Number(/(?<![-\w])width:\s*(\d+)px/.exec(b)?.[1] ?? 0)));
  if (stripW !== imgW) return undefined;
  for (const b of bodies) {
    const a = /animation:\s*([^;]+)/.exec(b)?.[1];
    const steps = a && /steps\((\d+)/.exec(a);
    const dur = a && /(?<![\w-])(\d*\.?\d+)(m?s)\b/.exec(a);
    if (steps && dur) return clampMs((Number(dur[1]) * (dur[2] === 's' ? 1000 : 1)) / Number(steps[1]));
  }
  return undefined;
}

/**
 * The part of a picture destiny.gg actually shows, when that's not simply frame after
 * frame of the width in its CSS. Read from the newest CSS that names this very file:
 * - a scene shared by two emotes: the animation widens the emote to a whole cell
 *   (`width` in its keyframes) while it rests on its own part of each cell. Christmas
 *   PARDNER and YEEHAW throw snowballs across one 100 px scene a frame; PARDNER is the
 *   left 54 px, YEEHAW the right 46. A unit shows its own part.
 * - a sheet of looks that never animates, of which one is shown (holiday glorp: the
 *   costume at its background position; Cabge).
 */
type Window = { cell: number; x: number; w: number; frames: number; ms?: number; still?: number };

/**
 * Pictures whose animation is a one-off transformation in chat rather than a loop, cut
 * by hand to the part that loops well, standing still where chat ends up.
 * Halloween GIGACHAD (90 frames of 59 px) turns from GIGACHAD into a dark masked hero who
 * raises a hand, and stays on the last frame; the part from frame 30 is the masked one.
 */
const BY_HAND: Record<string, Window> = {
  '66eb8a8b77761.png': { cell: 59, x: 30 * 59, w: 59, frames: 60, ms: 30, still: 59 },
};
const cssCache = new Map<string, string>();
const cssText = (f: string) => cssCache.get(f) ?? (cssCache.set(f, readFileSync(join(hist, f), 'utf8')), cssCache.get(f)!);
const noComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '');
function windowOf(name: string, file: string, imgW: number): Window | null {
  const v = [...cssVersions].reverse().find((c) => cssText(c.file).includes(file));
  if (!v) return null;
  const css = noComments(cssText(v.file));
  const props: Record<string, string> = {};
  let animated = false;
  for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const sels = m[1]!.split(',').map((x) => x.trim());
    // Chat combos and timestamp jokes aren't the emote's own animation.
    const mine = sels.filter((x) => new RegExp(`\\.emote\\.${name}(?![\\w-])`).test(x) && !/combo|timestamp|username/.test(x));
    if (mine.length && /animation\s*:\s*(?!none)/.test(m[2]!)) animated = true;
    if (!sels.includes('.emote.' + name)) continue;
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) props[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  const w = Number(/^(\d+)px/.exec(props.width ?? '')?.[1] ?? 0);
  const x = -Number(/^(-?\d+)px/.exec(props['background-position'] ?? '0px')?.[1] ?? 0);
  const anim = props.animation && props.animation !== 'none' ? props.animation : '';
  // Newer CSS plays only part of the strip, from --start to --end (BINGQILIN: 90 frames of
  // 32 px, then a wider version only shown on one user's messages).
  const start = -Number(/^(-?\d+)px/.exec(props['--start'] ?? '')?.[1] ?? NaN);
  const end = -Number(/^(-?\d+)px/.exec(props['--end'] ?? '')?.[1] ?? NaN);
  if (w && end > start && end - start < imgW && (end - start) % w === 0) {
    const steps = Number(/steps\((\d+)/.exec(anim)?.[1] ?? 0);
    const dur = /(?<![\w-])(\d*\.?\d+)(m?s)\b/.exec(anim);
    const ms = steps && dur ? clampMs((Number(dur[1]) * (dur[2] === 's' ? 1000 : 1)) / steps) : undefined;
    return { cell: w, x: start, w, frames: (end - start) / w, ...(ms ? { ms } : {}) };
  }
  if (!w || w >= imgW) return null;
  const animName = /^([\w-]+)/.exec(anim)?.[1];
  if (animName) {
    const kf = new RegExp(`@keyframes\\s+${animName}\\s*\\{((?:[^{}]*\\{[^}]*\\})*)\\s*\\}`).exec(css)?.[1] ?? '';
    const cell = Number(/(?<![-\w])width:\s*(\d+)px/.exec(kf)?.[1] ?? 0);
    if (cell > w && imgW % cell === 0) {
      const steps = Number(/steps\((\d+)/.exec(anim)?.[1] ?? 0);
      const dur = /(?<![\w-])(\d*\.?\d+)(m?s)\b/.exec(anim);
      const ms = steps && dur ? clampMs((Number(dur[1]) * (dur[2] === 's' ? 1000 : 1)) / steps) : undefined;
      return { cell, x: ((x % cell) + cell) % cell, w, frames: imgW / cell, ...(ms ? { ms } : {}) };
    }
    return null;
  }
  if (!animated && x + w <= imgW) return { cell: imgW, x, w, frames: 1 };
  return null;
}

/**
 * The owner's sort of every picture an emote has had (content/emote-versions.json, made
 * with the versions tool): "same" is the same base image or character, so a holiday
 * "same" picture is a variant of the unit; "own" is a different emote that happens to
 * share the name, so it is never used as this one's look.
 */
const versionsPath = join(root, 'content/emote-versions.json');
const verdicts = existsSync(versionsPath)
  ? z.record(z.string(), z.object({ verdict: z.enum(['same', 'own', 'skip']) }).passthrough()).parse(JSON.parse(readFileSync(versionsPath, 'utf8')))
  : {};
const credit = (file: string) => (creditOf.has(file) ? { credit: creditOf.get(file)! } : {});
const isOwn = (file: string) => verdicts[file.slice(0, 13)]?.verdict === 'own';

mkdirSync(join(root, 'public/emotes'), { recursive: true });
/** Pictures to cut down to what destiny.gg shows, by file. */
const cuts = new Map<string, Window>();
// destiny.gg's credit for each picture, by file: credits were often filled in after the
// upload, so the newest non-empty one for that picture wins.
const creditOf = new Map<string, string>();
for (const v of jsonVersions) {
  for (const e of z.array(EmoteSchema).parse(JSON.parse(readFileSync(join(hist, v.file), 'utf8')))) {
    const c = e.creator?.trim();
    if (c) creditOf.set(e.image[0]!.name, c);
  }
}

// Newest version of each (name, theme) wins: walk oldest to newest and overwrite.
for (const v of jsonVersions) {
  const list = z.array(EmoteSchema).parse(JSON.parse(readFileSync(join(hist, v.file), 'utf8')));
  for (const e of list) {
    if (!names.has(e.prefix)) continue;
    const theme = (e.theme && e.theme >= 1 && e.theme <= 4 ? e.theme : 1) as 1 | 2 | 3 | 4;
    const img = e.image[0]!;
    const src = join(hist, 'img/emotes', img.name);
    if (!existsSync(src) || isOwn(img.name)) continue;
    const win = BY_HAND[img.name] ?? windowOf(e.prefix, img.name, img.width);
    if (win) {
      (out[e.prefix] ??= {})[theme] = { file: img.name, w: win.w * win.frames, h: img.height, frameW: win.w, frames: win.frames, ...(win.ms && win.frames > 1 ? { ms: win.ms } : {}), ...(win.still ? { still: win.still } : {}), ...credit(img.name) };
      cuts.set(img.name, win);
      continue;
    }
    const frameW = frameWidth(e.prefix, v.from, img.width);
    const frames = Math.max(1, Math.round(img.width / frameW));
    const ms = frames > 1 ? frameMs(e.prefix, v.from, img.width) : undefined;
    (out[e.prefix] ??= {})[theme] = { file: img.name, w: img.width, h: img.height, frameW: frames > 1 ? frameW : img.width, frames, ...(ms ? { ms } : {}), ...credit(img.name) };
  }
}

// An emote that only has a holiday picture (PepoTurtle) uses it as its normal look.
for (const themes of Object.values(out)) {
  if (themes[1]) continue;
  const t = ([3, 2, 4] as const).find((k) => themes[k]);
  if (t) { themes[1] = themes[t]; delete themes[t]; }
}

// destiny.gg sometimes tags the normal picture as a holiday one (Klappa's rainbow picture is
// its Pride version in June): that isn't a look of its own.
for (const themes of Object.values(out)) {
  for (const k of [2, 3, 4] as const) if (themes[k] && themes[1] && themes[k]!.file === themes[1].file) delete themes[k];
}

// Pictures are named by upload, so keep their names: a new picture is a new file.
rmSync(join(root, 'public/emotes'), { recursive: true, force: true });
mkdirSync(join(root, 'public/emotes'), { recursive: true });
for (const themes of Object.values(out)) {
  for (const s of Object.values(themes)) {
    if (s.file.endsWith('.gif')) {
      // A GIF on a canvas plays by itself and can't be stepped, so it becomes a strip like the rest.
      const png = s.file.replace(/\.gif$/, '.png');
      const r = spawnSync('python', [join(root, 'scripts/gif_strip.py'), join(hist, 'img/emotes', s.file), join(root, 'public/emotes', png)], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`gif_strip.py failed for ${s.file}: ${r.stderr}`);
      const info = JSON.parse(r.stdout) as { frames: number; frameW: number; w: number; h: number; ms: number };
      Object.assign(s, { file: png, w: info.w, h: info.h, frameW: info.frameW, frames: info.frames, ...(info.frames > 1 && info.ms > 0 ? { ms: clampMs(info.ms) } : {}) });
    } else if (cuts.has(s.file)) {
      const c = cuts.get(s.file)!;
      // A cut gets its own name, so a cached copy of the whole picture (or an older cut) is never shown instead.
      const cut = s.file.replace(/\.(\w+)$/, `-${c.x}-${c.w}x${c.frames}.png`);
      const r = spawnSync('python', [join(root, 'scripts/cut_strip.py'), join(hist, 'img/emotes', s.file), join(root, 'public/emotes', cut), ...[c.cell, c.x, c.w, c.frames].map(String)], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`cut_strip.py failed for ${s.file}: ${r.stderr}`);
      s.file = cut;
    } else copyFileSync(join(hist, 'img/emotes', s.file), join(root, 'public/emotes', s.file));
  }
}

// The frame to show standing still (scripts/strip_still.py): some strips start blank.
for (const themes of Object.values(out)) {
  for (const s of Object.values(themes)) {
    if (s.frames <= 1 || BY_HAND[s.file]?.still !== undefined) continue;
    const r = spawnSync('python', [join(root, 'scripts/strip_still.py'), join(root, 'public/emotes', s.file), String(s.frameW)], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`strip_still.py failed for ${s.file}: ${r.stderr}`);
    const still = Number(r.stdout.trim());
    if (still > 0) s.still = still;
  }
}

const missing = [...names].filter((n) => !out[n]?.[1]);
if (missing.length) console.warn('No normal picture for:', missing.join(', '));
writeFileSync(join(root, 'src/client/sprites.generated.json'), JSON.stringify(out, null, 1) + '\n');

// Which holiday variants each emote has: the sim offers exactly those.
const HOLIDAY_OF = { 2: 'christmas', 3: 'halloween', 4: 'pride' } as const;
const variants: Record<string, string[]> = {};
for (const [name, themes] of Object.entries(out).sort(([a], [b]) => a.localeCompare(b))) {
  const list = ([2, 3, 4] as const).filter((t) => themes[t]).map((t) => HOLIDAY_OF[t]);
  if (list.length) variants[name] = list;
}
writeFileSync(join(root, 'src/sim/variants.generated.json'), JSON.stringify(variants, null, 1) + '\n');

const usagePath = join(root, 'content/emote-usage.json');
if (existsSync(usagePath)) {
  const usage = JSON.parse(readFileSync(usagePath, 'utf8')) as { window: string; messages: number; emotes: Record<string, unknown> };
  writeFileSync(join(root, 'src/sim/usage.generated.json'), JSON.stringify(usage) + '\n');
}
console.log(`${Object.keys(out).length} emotes, ${Object.values(out).reduce((n, t) => n + Object.keys(t).length, 0)} pictures`);
