import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(8787),
  /** Where the built site lives, for CORS and the default return address after sign-in. */
  SITE_ORIGIN: z.string().url().default('http://localhost:5180'),
  DATA_DIR: z.string().default('./data'),
  /** destiny.gg OAuth app (one per destiny.gg account; see OAUTH-APPS.md in the workspace). */
  DGG_CLIENT_ID: z.string().optional(),
  DGG_CLIENT_SECRET: z.string().optional(),
  DGG_REDIRECT_URI: z.string().url().optional(),
  /** https://www.destiny.gg, or dgg-radio's dev/dgg-oauth stand-in for local tests. */
  DGG_ORIGIN: z.string().url().default('https://www.destiny.gg'),
  /**
   * The StrawWaffle chat archive's API, for YEE/PEPE teams (server/team.ts). On the
   * homeserver it's http://dgg-archive:8000 on the shared dgg-archive-chat network;
   * locally the tailnet port works. Blank: nobody gets a team.
   */
  CHAT_ARCHIVE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  /** Local only: sign in with any name, no destiny.gg. Refused in production. */
  DEV_LOGIN: z.enum(['0', '1']).default('0'),
});

export type Env = z.infer<typeof EnvSchema> & { oauth: { id: string; secret: string; redirect: string } | null };

export function loadEnv(): Env {
  const env = EnvSchema.parse(process.env);
  if (env.NODE_ENV === 'production' && env.DEV_LOGIN === '1') throw new Error('DEV_LOGIN is not allowed in production');
  // Not on a real site either, whatever NODE_ENV says: sign-in as anyone is for this machine only.
  if (env.DEV_LOGIN === '1' && !['localhost', '127.0.0.1'].includes(new URL(env.SITE_ORIGIN).hostname)) throw new Error('DEV_LOGIN is only for a localhost SITE_ORIGIN');
  const oauth = env.DGG_CLIENT_ID && env.DGG_CLIENT_SECRET && env.DGG_REDIRECT_URI
    ? { id: env.DGG_CLIENT_ID, secret: env.DGG_CLIENT_SECRET, redirect: env.DGG_REDIRECT_URI }
    : null;
  if (!oauth && env.DEV_LOGIN !== '1') throw new Error('Set DGG_CLIENT_ID, DGG_CLIENT_SECRET and DGG_REDIRECT_URI, or DEV_LOGIN=1 locally');
  return { ...env, oauth };
}
