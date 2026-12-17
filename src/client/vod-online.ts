// VOD online: the run lives on the server (server/vod.ts). The browser keeps the moves
// of the turn being shopped, so a reload mid-turn picks up where it was.
import { TeamSchema, VOD_RULES, VodRunSchema, type RoundResult, type Team, type VodAction, type VodProfile, type VodRun } from '../sim/vod';

const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const KEY = 'aoe-vod-online-v1';

export type OnlineRun = { id: string; run: VodRun };
export type TurnReply = { run: VodRun; them: Team; profile: VodProfile; result: RoundResult };

/** Why a call failed: `stale` carries the server's run to adopt. */
export class VodApiError extends Error {
  /** `update`: the server is on newer rules than this page; reload to get them. */
  constructor(message: string, readonly stale: VodRun | null = null, readonly update = false) { super(message); }
}

/** How long to wait for the server. While it restarts for an update, a request can hang until Cloudflare gives up (about 100 s). */
const TIMEOUT_MS = 15_000;

async function call<T>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  let data: (T & { error?: string; run?: unknown }) | null;
  try {
    r = await fetch(`${API}/api/vod${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'include',
      // The rules this page plays by; the server turns away a page on other rules.
      headers: { 'x-aoe-rules': String(VOD_RULES), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = (await r.json().catch(() => null)) as typeof data;
  } catch (e) {
    throw new VodApiError(e instanceof DOMException && e.name === 'TimeoutError'
      ? 'The server is taking too long (it may be updating). Try again in a moment.'
      : "Couldn't reach the server. Check the connection and try again.");
  }
  // Cloudflare's own error pages while the server is down aren't JSON.
  if (!r.ok && !data) throw new VodApiError(`The server isn't answering right now (${r.status}). Try again in a moment.`);
  if (r.ok) return data as T;
  if (r.status === 426) throw new VodApiError(data?.error ?? 'The game has been updated.', null, true);
  const stale = r.status === 409 ? VodRunSchema.safeParse(data?.run) : null;
  throw new VodApiError(data?.error ?? `The server said no (${r.status}).`, stale?.success ? stale.data : null);
}

/** A run that a balance patch ended (it was on older rules). */
export type RetiredRun = { rules: number; round: number; wins: number; lives: number };

export async function currentOnlineRun(): Promise<OnlineRun | { retired: RetiredRun } | null> {
  const got = await call<OnlineRun | { retired: RetiredRun } | null>('/current');
  if (!got) return null;
  return 'retired' in got ? got : { id: got.id, run: VodRunSchema.parse(got.run) };
}

export async function startOnlineRun(): Promise<OnlineRun> {
  const got = await call<OnlineRun>('/runs', {});
  return { id: got.id, run: VodRunSchema.parse(got.run) };
}

export async function playTurn(id: string, round: number, actions: VodAction[]): Promise<TurnReply> {
  const got = await call<TurnReply>(`/runs/${encodeURIComponent(id)}/turn`, { round, actions });
  return { ...got, run: VodRunSchema.parse(got.run), them: TeamSchema.parse(got.them) };
}

/** The moves made so far this turn, on top of the run as the server last sent it. */
type Pending = { id: string; base: VodRun; log: VodAction[] };

export function clearPending() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}

export function savePending(p: Pending) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/** This turn's moves for run `id` at the server's round, or none if they belong to another turn. */
export function pendingFor(id: string, server: VodRun): VodAction[] {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null;
    return p && p.id === id && p.base.round === server.round && p.base.seed === server.seed ? p.log : [];
  } catch {
    return [];
  }
}
