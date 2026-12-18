// VOD online: the run lives on the server (server/vod.ts). The browser keeps the moves
// of the turn being shopped, so a reload mid-turn picks up where it was.
import type { Progress } from '../sim/cosmetics';
import type { Card } from '../sim/card';
import type { Replay } from './replay';
import { TeamSchema, VOD_RULES, VodRunSchema, type RoundResult, type Team, type VodAction, type VodProfile, type VodRun } from '../sim/vod';

const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const KEY = 'aoe-vod-online-v1';

export type OnlineRun = { id: string; run: VodRun };
/** Where a finished daily run placed on the day's board (only on the reply that finishes it). */
export type DailyPlace = { day: string; rank: number; of: number };
export type TurnReply = {
  run: VodRun; them: Team; profile: VodProfile; result: RoundResult; daily?: DailyPlace | null; battle?: number; unlocked?: string[];
  /**
   * The battle's seed and the next shop's random state, dealt by the server; in a tournament
   * also whether this side is the mirrored one, and a place once out (or over).
   */
  seed?: number; reseed?: number; mirror?: boolean; place?: number | null; done?: boolean;
};

/** Why a call failed: `stale` carries the server's run to adopt. */
export class VodApiError extends Error {
  /** `update`: the server is on newer rules than this page; reload to get them. */
  constructor(message: string, readonly stale: VodRun | null = null, readonly update = false) { super(message); }
}

/** How long to wait for the server. While it restarts for an update, a request can hang until Cloudflare gives up (about 100 s). */
const TIMEOUT_MS = 15_000;

async function call<T>(path: string, body?: unknown, method?: 'PUT', timeout = TIMEOUT_MS): Promise<T> {
  let r: Response;
  let data: (T & { error?: string; run?: unknown }) | null;
  try {
    r = await fetch(`${API}/api/vod${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'), credentials: 'include',
      // The rules this page plays by; the server turns away a page on other rules.
      headers: { 'x-aoe-rules': String(VOD_RULES), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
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

/** The signed-in player's card: what they picked, and their profile with it. */
export const fetchCard = () => call<{ card: Card; profile: VodProfile; progress: Progress }>('/card');
export const saveCard = (card: Card) => call<{ card: Card }>('/card', card, 'PUT');

/** A link token for one of your battles (made once, then the same). */
export const shareBattle = (id: number) => call<{ token: string }>(`/battles/${id}/share`, {});
/** A shared battle; anyone can read it. */
export async function fetchReplay(token: string): Promise<Replay> {
  const r = await call<Replay>(`/replays/${encodeURIComponent(token)}`);
  return { ...r, a: TeamSchema.parse(r.a), b: TeamSchema.parse(r.b) };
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

/* ---------------------------------------------------------------- daily challenge and boards */

/** A signed-in player's daily attempt: `place` once it's finished. */
export type DailyRun = { id: string; day: string; run: VodRun; finished: boolean; place: DailyPlace | null };
/** Today's daily for the menu; `carry` is yesterday's attempt still to finish. */
export type DailyStatus = { day: string; mine: DailyRun | null; carry: DailyRun | null; now?: number; next?: number };

export async function dailyStatus(): Promise<DailyStatus> {
  const got = await call<DailyStatus>('/daily');
  const fix = (d: DailyRun | null) => (d ? { ...d, run: VodRunSchema.parse(d.run) } : null);
  return { day: got.day, mine: fix(got.mine), carry: fix(got.carry), now: got.now, next: got.next };
}

/** Starts today's daily on the server, or picks up the attempt already started. */
export async function startDaily(): Promise<DailyRun> {
  const got = await call<DailyRun>('/daily', {});
  return { ...got, run: VodRunSchema.parse(got.run) };
}

export type BoardRow = { rank: number; name: string; team: 'yee' | 'pepe' | null; wins: number; lives: number; rounds: number; you?: true };
type BoardBase = { total: number; top: BoardRow[]; mine: BoardRow | null; hidden: boolean | null };
export type DailyBoard = BoardBase & { day: string };
export type SeasonBoard = BoardBase & { rules: number; wins: number; war: { yee: number; pepe: number } };

export const dailyBoard = (day?: string) => call<DailyBoard>(`/boards/daily${day ? `?day=${encodeURIComponent(day)}` : ''}`);
export const seasonBoard = () => call<SeasonBoard>('/boards/season');
export const hideFromBoards = (hide: boolean) => call<{ hidden: boolean }>('/boards/hide', { hide });

/** Who was on the other side of a battle in your history. */
export type HistoryFoe = { name: string; url: string | null; cpu: boolean; photo: string; runName: string };
export type HistoryRow = { battle: number; outcome: 'win' | 'loss' | 'draw'; at: number; round: number; rules: number; daily: boolean; tournament?: boolean; vs: HistoryFoe };
/** Your last 50 battles, and the last 50 other players fought against your lines (outcomes from your side). */
export const fetchHistory = () => call<{ rules: number; mine: HistoryRow[]; theirs: HistoryRow[] }>('/history');
/** A battle from your history, to watch again. */
export async function fetchBattle(id: number): Promise<Replay> {
  const r = await call<Replay>(`/battles/${id}`);
  return { ...r, a: TeamSchema.parse(r.a), b: TeamSchema.parse(r.b) };
}

/** One player in a tournament's standings. */
/** `away`: the page has gone quiet; `left`: out for sending no moves two rounds running. */
export type TourStanding = { name: string; photo: string; lives: number; wins: number; out: number | null; place: number | null; ready: boolean; you: boolean; away?: boolean; left?: boolean };
/** The tournament you're in (running, or finished in the last hour). */
export type TourMine = {
  id: string; state: 'running' | 'done'; round: number; deadline: number | null; runId: string; run: VodRun;
  sent: boolean; out: number | null; place: number | null; last: TurnReply | null; standings: TourStanding[];
};
export type TourLobbyPlayer = { name: string; photo: string; you: boolean; ready?: boolean };
/** `sig` stands for what this view shows; sent back as ?wait=, the server answers once it changes (or after 25 s). */
/** `check`: the ready check while it's on (until when, and how many have answered); `ready`: you have. */
export type TourView = {
  now: number; mine: TourMine | null; sig?: string;
  lobby: { id: string | null; size: number; count: number; joined: boolean; players: TourLobbyPlayer[]; check?: { until: number; ready: number } | null; ready?: boolean };
};

const tourView = (v: TourView): TourView => (v.mine ? { ...v, mine: { ...v.mine, run: VodRunSchema.parse(v.mine.run) } } : v);
export const tournamentState = async (wait?: string) =>
  tourView(await call<TourView>(wait ? `/tournament?wait=${encodeURIComponent(wait)}` : '/tournament', undefined, undefined, wait ? 40_000 : TIMEOUT_MS));
export const joinTournament = async () => tourView(await call<TourView>('/tournament/join', {}));
export const readyTournament = async () => tourView(await call<TourView>('/tournament/ready', {}));
export const leaveTournament = async () => tourView(await call<TourView>('/tournament/leave', {}));
export const sendTournamentTurn = async (round: number, actions: VodAction[]) => tourView(await call<TourView>('/tournament/turn', { round, actions }));
