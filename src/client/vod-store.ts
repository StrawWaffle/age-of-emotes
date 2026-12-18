// What VOD keeps in this browser: the signed-out run and daily, the battle speed, and the
// duos seen go off. Split out of vod.ts.
import { dailySeed } from '../sim/daily';
import { VodRunSchema, type VodRun } from '../sim/vod';

export const SAVE_KEY = 'aoe-vod-run-v2';
/** A signed-out daily run: { day, run }, kept apart from the normal run. */
export const DAILY_KEY = 'aoe-vod-daily-v1';
export const SPEED_KEY = 'aoe.vod-speed';

export function save(run: VodRun) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(run)); } catch { /* private mode */ }
}

export function load(): VodRun | null {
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

export function saveDaily(day: string, run: VodRun) {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify({ day, run })); } catch { /* private mode */ }
}

/** The signed-out daily run saved for `day`, or none (another day's, or other rules). */
export function loadDaily(day: string): VodRun | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_KEY) ?? 'null') as { day?: string; run?: unknown } | null;
    if (!raw || raw.day !== day) return null;
    const parsed = VodRunSchema.safeParse(raw.run);
    return parsed.success && parsed.data.seed === dailySeed(day) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The signed-out daily for the menu: today's record, if started. */
export function savedDaily(day: string): { round: number; wins: number; lives: number; over: boolean } | null {
  const run = loadDaily(day);
  return run ? { round: run.round, wins: run.wins, lives: run.lives, over: !!run.over } : null;
}

/** A saved run to continue, for the menu. */
export function savedRun(): { round: number; wins: number; lives: number } | null {
  const run = load();
  return run && !run.over ? { round: run.round, wins: run.wins, lives: run.lives } : null;
}

/** The speed battles last played at, so 2× stays 2×. */
export function savedSpeed() {
  try { const v = Number(localStorage.getItem(SPEED_KEY)); return v === 2 || v === 4 ? v : 1; } catch { return 1; }
}

export function saveSpeed(v: number) {
  try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* private mode */ }
}

export const DUOS_KEY = 'aoe.duos';
/** The duos this browser has seen go off in a battle (on either side); the card names their partner. */
export function seenDuos(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DUOS_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}
export function seeDuos(names: string[]) {
  if (!names.length) return;
  const all = seenDuos();
  for (const n of names) all.add(n);
  try { localStorage.setItem(DUOS_KEY, JSON.stringify([...all])); } catch { /* private mode */ }
}
