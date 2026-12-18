// The daily challenge: one run a day that everyone plays from the same seed. The
// shop opens the same (newRun(dailySeed(day))) and each round's CPU line is the same
// (cpuTeam(opponentSeed(run), round) depends only on the run's seed and the round), so
// the shops part only by what each player buys, rolls and sells.

/**
 * The daily turns over at midnight US Eastern time (EST, or EDT in summer), when most of
 * Destiny's chat is still up. The server's clock decides; the browser only uses its own when
 * it can't reach the server (a signed-out daily played offline).
 */
export const DAILY_ZONE = 'America/New_York';
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: DAILY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** Eastern wall-clock time at `t`, read as if it were UTC (for finding offsets). */
function eastern(t: number) {
  const p = Object.fromEntries(parts.formatToParts(t).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}

/** The daily's day at `t`, as YYYY-MM-DD in US Eastern time. */
export const dailyDay = (t: number = Date.now()) => new Date(eastern(t)).toISOString().slice(0, 10);

/** When the next daily opens after `t`: the next midnight in US Eastern time. */
export function nextDailyAt(now: number = Date.now()): number {
  // Whole seconds: the zone's wall clock has no milliseconds.
  const t = Math.floor(now / 1000) * 1000;
  const day = dailyDay(t);
  const midnight = Date.parse(`${day}T00:00:00Z`) + 86_400_000; // tomorrow 00:00 on the Eastern wall clock
  // The wall clock is behind UTC by the zone's offset; check it again at the answer, in case
  // the clocks change (EST/EDT) in between.
  let at = midnight + (t - eastern(t));
  at += midnight - eastern(at);
  return at;
}

/** The day before a YYYY-MM-DD day. */
export const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The run seed for a day (FNV-1a over the date), the same in every browser and on the server. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `aoe-daily:${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
}
