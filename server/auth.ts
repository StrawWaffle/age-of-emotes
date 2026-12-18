import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PublicUser } from '../src/sim/schema';
import type { Db } from './db';
import type { Env } from './env';
import { refreshTeam } from './team';

export const SESSION_COOKIE = 'aoe_session';
const LOGIN_TTL_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const sha256Hex = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');
const token = (bytes = 32) => randomBytes(bytes).toString('base64url');

const TokenResponse = z.object({ access_token: z.string().min(1) });
const UserInfo = z.object({
  nick: z.string().min(1),
  userId: z.union([z.number(), z.string()]).transform(String),
});

/** destiny.gg's PKCE variant: the challenge mixes in a hash of the client secret. */
function codeChallenge(verifier: string, secret: string) {
  const digestHex = sha256Hex(verifier + sha256Hex(secret));
  return Buffer.from(digestHex, 'utf8').toString('base64');
}

/** Only send people back to our own site after sign-in. */
export function safeReturn(env: Env, to: string | undefined) {
  try {
    const u = new URL(to ?? env.SITE_ORIGIN);
    return u.origin === new URL(env.SITE_ORIGIN).origin ? u.toString() : env.SITE_ORIGIN;
  } catch {
    return env.SITE_ORIGIN;
  }
}

/** The address to send the browser to, and the state to keep in a cookie so only this browser can finish it. */
export function startLogin(db: Db, env: Env, returnTo: string | undefined): { url: string; state: string } {
  const oauth = env.oauth;
  if (!oauth) throw new Error('No destiny.gg app configured');
  const state = token();
  const verifier = token(48);
  const now = Date.now();
  db.prepare('DELETE FROM logins WHERE expires_at < ?').run(now);
  db.prepare('INSERT INTO logins (state_hash, verifier, return_to, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256Hex(state), verifier, safeReturn(env, returnTo), now + LOGIN_TTL_MS);
  const url = new URL('/oauth/authorize', env.DGG_ORIGIN);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', oauth.id);
  url.searchParams.set('redirect_uri', oauth.redirect);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge(verifier, oauth.secret));
  url.searchParams.set('code_challenge_method', 'S256');
  return { url: url.toString(), state };
}

export async function finishLogin(db: Db, env: Env, code: string, state: string) {
  const oauth = env.oauth;
  if (!oauth) throw new Error('No destiny.gg app configured');
  const row = db.prepare('DELETE FROM logins WHERE state_hash = ? AND expires_at > ? RETURNING verifier, return_to')
    .get(sha256Hex(state), Date.now()) as { verifier: string; return_to: string } | undefined;
  if (!row) throw new Error('This sign-in expired or was already used.');

  const tokenUrl = new URL('/oauth/token', env.DGG_ORIGIN);
  tokenUrl.searchParams.set('grant_type', 'authorization_code');
  tokenUrl.searchParams.set('code', code);
  tokenUrl.searchParams.set('client_id', oauth.id);
  tokenUrl.searchParams.set('redirect_uri', oauth.redirect);
  tokenUrl.searchParams.set('code_verifier', row.verifier);
  const tr = await fetch(tokenUrl, { signal: AbortSignal.timeout(8000) });
  const tok = TokenResponse.safeParse(await tr.json().catch(() => null));
  if (!tr.ok || !tok.success) throw new Error('destiny.gg could not complete the sign-in.');

  const infoUrl = new URL('/api/userinfo', env.DGG_ORIGIN);
  infoUrl.searchParams.set('token', tok.data.access_token);
  const ir = await fetch(infoUrl, { signal: AbortSignal.timeout(8000) });
  const info = UserInfo.safeParse(await ir.json().catch(() => null));
  if (!ir.ok || !info.success) throw new Error('destiny.gg returned an unexpected profile.');

  const session = createSession(db, info.data.userId, info.data.nick);
  await refreshTeam(db, env.CHAT_ARCHIVE_URL, { id: info.data.userId, name: info.data.nick });
  return { session, returnTo: row.return_to };
}

export function createSession(db: Db, userId: string, name: string) {
  const now = Date.now();
  db.prepare(`INSERT INTO users (id, name, created_at, last_seen_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_seen_at = excluded.last_seen_at`)
    .run(userId, name, now, now);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  const t = token();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256Hex(t), userId, now + SESSION_TTL_MS);
  return t;
}

export function userForSession(db: Db, sessionToken: string | undefined): PublicUser | null {
  if (!sessionToken) return null;
  const row = db.prepare(`SELECT u.id, u.name, u.team FROM sessions s JOIN users u ON u.id = s.user_id
                          WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256Hex(sessionToken), Date.now()) as
    { id: string; name: string; team: string | null } | undefined;
  return row ? { id: row.id, name: row.name, team: row.team === 'yee' || row.team === 'pepe' ? row.team : null } : null;
}

export function endSession(db: Db, sessionToken: string | undefined) {
  if (sessionToken) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(sessionToken));
}

export function readCookie(header: string | undefined, name: string) {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) { try { return decodeURIComponent(v.join('=')); } catch { return undefined; } }
  }
  return undefined;
}
