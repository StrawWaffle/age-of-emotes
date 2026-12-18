// What a signed-in player has earned for their card (src/sim/cosmetics.ts). Goals are
// worked out from their runs and battles each time, so nothing has to be kept in step;
// drops and placings are kept in user_unlocks, since luck can't be worked out again.
import { randomInt } from 'node:crypto';
import { lineIds, NO_PROGRESS, rollDrop, type Progress } from '../src/sim/cosmetics';
import { dailyDay } from '../src/sim/daily';
import { VOD_WINS, type Team } from '../src/sim/vod';
import type { Db } from './db';

export function progressFor(db: Db, userId: string): Progress {
  const b = db.prepare(`
    SELECT COUNT(*) AS battles, COALESCE(SUM(b.outcome = 'win'), 0) AS wins
    FROM vod_battles b JOIN vod_runs r ON r.id = b.run_id WHERE r.user_id = ?`).get(userId) as { battles: number; wins: number };
  const runs = db.prepare(`
    SELECT COALESCE(SUM(finished_at IS NOT NULL AND wins >= ?), 0) AS run_wins, COALESCE(MAX(wins), 0) AS best
    FROM vod_runs WHERE user_id = ?`).get(VOD_WINS, userId) as { run_wins: number; best: number };
  const days = (db.prepare(`SELECT daily FROM vod_runs WHERE user_id = ? AND daily IS NOT NULL AND finished_at IS NOT NULL ORDER BY daily`)
    .all(userId) as { daily: string }[]).map((d) => d.daily);
  // Firsts count only for days that are over, so a first place can't be taken back.
  const today = dailyDay();
  const firsts = days.filter((day) => day < today && (db.prepare(`
    SELECT user_id FROM vod_runs WHERE daily = ? AND finished_at IS NOT NULL
    ORDER BY wins DESC, lives DESC, rounds ASC, finished_at ASC LIMIT 1`).get(day) as { user_id: string } | undefined)?.user_id === userId).length;
  const won = new Set<string>();
  const lines = db.prepare(`
    SELECT l.team FROM vod_battles b JOIN vod_lines l ON l.id = b.line_id
    WHERE l.user_id = ? AND b.outcome = 'win'`).all(userId) as { team: string }[];
  for (const l of lines) for (const id of lineIds(JSON.parse(l.team) as Team)) won.add(id);
  const given = (db.prepare('SELECT item FROM user_unlocks WHERE user_id = ?').all(userId) as { item: string }[]).map((r) => r.item);
  return {
    ...NO_PROGRESS,
    battles: b.battles, battleWins: b.wins, runWins: runs.run_wins, bestWins: runs.best,
    dailies: days.length, dailyStreak: longestStreak(days), dailyFirsts: firsts,
    wonWith: [...won], given,
  };
}

/** The most days in a row in a sorted list of YYYY-MM-DD days. */
export function longestStreak(days: string[]): number {
  let best = 0;
  let run = 0;
  let prev = NaN;
  for (const d of days) {
    const t = Date.parse(`${d}T00:00:00Z`);
    run = t - prev === 86_400_000 ? run + 1 : 1;
    prev = t;
    best = Math.max(best, run);
  }
  return best;
}

/** A finished run's drop, if luck gives one: kept and returned. */
export function dropFor(db: Db, userId: string, p: Progress, wins: number): string | null {
  const id = rollDrop(p, wins, () => randomInt(0, 1_000_000) / 1_000_000);
  if (!id) return null;
  db.prepare('INSERT OR IGNORE INTO user_unlocks (user_id, item, reason, created_at) VALUES (?, ?, ?, ?)').run(userId, id, 'drop', Date.now());
  return id;
}
