// Suspended accounts (set on the admin page): until the date, the account can't start
// online or daily runs or play in tournaments, and its lines and records are kept away
// from other players (the online pool and the boards). It can still sign in, see its
// history and card, and send feedback. "Banned" is a suspension with no end.
import type { Db } from './db';

/** A suspension with no end. */
export const FOREVER = 8_640_000_000_000_000;

export type Suspension = { until: number; reason: string };

/** The account's suspension if it's still on, else null. */
export function suspensionOf(db: Db, userId: string, now = Date.now()): Suspension | null {
  const r = db.prepare('SELECT suspended_until AS until, suspended_reason AS reason FROM users WHERE id = ?').get(userId) as { until: number | null; reason: string | null } | undefined;
  return r && r.until !== null && r.until > now ? { until: r.until, reason: r.reason ?? '' } : null;
}

/** What a suspended player is told when the server turns them away. */
export function suspendedText(s: Suspension) {
  const when = s.until >= FOREVER ? 'This account can\u2019t play online.' : `This account can\u2019t play online until ${new Date(s.until).toISOString().slice(0, 10)}.`;
  return `${when}${s.reason ? ` Reason: ${s.reason}` : ''} Send feedback from the menu if you think it\u2019s a mistake.`;
}

/** SQL for "this users row (alias u) isn't suspended now"; bind the time. */
export const NOT_SUSPENDED = '(u.suspended_until IS NULL OR u.suspended_until <= ?)';
