// Bug reports and emote suggestions from the game. Signed in or not; the text, what
// kind it is and a little context (release, rules, screen, round) are kept, plus the
// destiny.gg account when signed in. Read on the admin page (server/admin.ts).
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { SESSION_COOKIE, userForSession } from './auth';
import type { Db } from './db';

export const FeedbackSchema = z.object({
  kind: z.enum(['bug', 'emote', 'other']),
  text: z.string().trim().min(3).max(1500),
  context: z.object({
    release: z.string().max(60),
    rules: z.number().int().min(0).max(10_000),
    screen: z.enum(['menu', 'vod']),
    round: z.number().int().min(0).max(200).nullable(),
    online: z.boolean(),
    phone: z.boolean(),
  }),
});

/** Sends per address per hour (kept in memory only, gone on restart), and per account per day. */
const PER_HOUR = 8;
const PER_DAY = 30;

export function feedbackRoutes(db: Db) {
  const app = new Hono();
  const recent = new Map<string, number[]>();

  app.post('/', async (c) => {
    const body = FeedbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Write at least a few words (at most 1,500 characters).' }, 400);
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    const now = Date.now();
    const times = (recent.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (times.length >= PER_HOUR) return c.json({ error: 'Thanks, that is plenty for now. Try again in an hour.' }, 429);
    const user = userForSession(db, getCookie(c, SESSION_COOKIE));
    if (user) {
      const n = db.prepare(`SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?`).get(user.id, now - 86_400_000) as { n: number };
      if (n.n >= PER_DAY) return c.json({ error: 'Thanks, that is plenty for today.' }, 429);
    }
    times.push(now);
    recent.set(ip, times);
    if (recent.size > 5000) for (const [k, v] of recent) if (now - v[v.length - 1]! > 3_600_000) recent.delete(k);
    db.prepare(`INSERT INTO feedback (user_id, kind, text, context, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(user?.id ?? null, body.data.kind, body.data.text, JSON.stringify(body.data.context), now);
    return c.json({ ok: true });
  });

  return app;
}
