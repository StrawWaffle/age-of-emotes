import { z } from 'zod';
import type { DggTeam } from '../src/sim/schema';
import type { Db } from './db';

/**
 * Someone's YEE or PEPE side, read from how they talk in Destiny chat, the same way
 * dgg-radio does it (dgg-radio/src/server/chat.ts) so a person has one team across
 * both: the StrawWaffle chat archive (dgg-archive) counts their messages from the
 * last 12 months that say yee or pepe as a whole word. Three out of four one way
 * picks that side; more mixed, or silent, is no side. destiny.gg's OAuth carries no
 * team. A failed lookup leaves the stored team alone.
 */

/** A clear majority, rather than a bare one, decides a side. */
const MAJORITY = 0.75;
/** The archive rebuilds its counts about once a day. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

const Counts = z.object({
  windows: z.object({ '12m': z.object({ yee: z.number().int().nonnegative(), pepe: z.number().int().nonnegative() }) }),
});

export function teamFromCounts(yee: number, pepe: number): DggTeam {
  const total = yee + pepe;
  if (total === 0) return null;
  if (yee / total >= MAJORITY) return 'yee';
  if (pepe / total >= MAJORITY) return 'pepe';
  return null;
}

/** The team for a destiny.gg name, or undefined when the archive can't say right now. */
export async function lookupTeam(archiveUrl: string, nick: string, fetcher: typeof fetch = fetch): Promise<DggTeam | undefined> {
  if (!/^[A-Za-z0-9_]{3,20}$/.test(nick)) return null;
  try {
    const r = await fetcher(`${archiveUrl.replace(/\/+$/, '')}/counts/${encodeURIComponent(nick)}`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return undefined;
    const c = Counts.safeParse(await r.json());
    if (!c.success) return undefined;
    const w = c.data.windows['12m'];
    return teamFromCounts(w.yee, w.pepe);
  } catch {
    return undefined;
  }
}

/** Looks the team up again if it's never been checked or the last check is a day old. */
export async function refreshTeam(db: Db, archiveUrl: string | undefined, user: { id: string; name: string }) {
  if (!archiveUrl) return;
  const row = db.prepare('SELECT team_checked_at FROM users WHERE id = ?').get(user.id) as { team_checked_at: number | null } | undefined;
  if (row?.team_checked_at && Date.now() - row.team_checked_at < CHECK_EVERY_MS) return;
  const team = await lookupTeam(archiveUrl, user.name);
  if (team === undefined) return;
  db.prepare('UPDATE users SET team = ?, team_checked_at = ? WHERE id = ?').run(team, Date.now(), user.id);
}

/** Online wins by the winner's team: the YEE vs PEPE war. */
export function warTally(db: Db) {
  const rows = db.prepare(`SELECT winner_team AS team, count(*) AS n FROM matches WHERE winner_team IS NOT NULL GROUP BY winner_team`).all() as { team: string; n: number }[];
  const n = (t: string) => rows.find((r) => r.team === t)?.n ?? 0;
  return { yee: n('yee'), pepe: n('pepe') };
}
