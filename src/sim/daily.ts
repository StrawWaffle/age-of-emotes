// The daily challenge: one run a UTC day that everyone plays from the same seed. The
// shop opens the same (newRun(dailySeed(day))) and each round's CPU line is the same
// (cpuTeam(opponentSeed(run), round) depends only on the run's seed and the round), so
// the shops part only by what each player buys, rolls and sells.

/** The UTC day as YYYY-MM-DD: the daily turns over at midnight UTC. */
export const utcDay = (t: number = Date.now()) => new Date(t).toISOString().slice(0, 10);

/** The day before a YYYY-MM-DD day. */
export const dayBefore = (day: string) => utcDay(Date.parse(`${day}T00:00:00Z`) - 86_400_000);

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The run seed for a day (FNV-1a over the date), the same in every browser and on the server. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `aoe-daily:${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
}
