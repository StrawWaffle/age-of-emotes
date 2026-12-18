// Battle replays by link. A battle is its two lines, its seed and its round (runBattle in
// src/sim/vod.ts plays it the same every time), so that's all a link needs:
// - an online battle: ?replay=<token>, made by the server for its player (server/vod.ts),
//   which shows both players' cards as the server knows them;
// - an offline one (signed out, always against a CPU): #replay=<data>, the lines packed
//   into the address itself, nothing kept anywhere; the player shows as "A player" with
//   their card picks and team name.
import { z } from 'zod';
import { CardSchema, looksOf } from '../sim/card';
import { cpuTeam, TeamSchema, VOD_RULES, type Team, type VodProfile } from '../sim/vod';

/** `mirror`: a tournament battle seen from the second player's side (the sim's lot turned over). */
export type Replay = { rules: number; round: number; seed: number; mirror?: boolean; a: Team; b: Team; left: VodProfile; right: VodProfile; label?: string };

const OfflineSchema = z.object({
  v: z.literal(1), rules: z.number().int(), round: z.number().int().min(1).max(200), seed: z.number().int(),
  a: TeamSchema, cpu: z.number().int(), name: z.string().max(40).optional(), card: CardSchema.optional(),
});
type Offline = z.infer<typeof OfflineSchema>;

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));

async function squeeze(text: string, way: 'in' | 'out'): Promise<Uint8Array> {
  const data = way === 'in' ? new TextEncoder().encode(text) : fromB64(text);
  const stream = new Blob([data]).stream().pipeThrough(way === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The address of an offline battle: everything packed into the part after #. */
export async function offlineLink(o: Omit<Offline, 'v' | 'rules'>) {
  const packed = toB64(await squeeze(JSON.stringify({ v: 1, rules: VOD_RULES, ...o }), 'in'));
  return `${location.origin}${location.pathname}#replay=${packed}`;
}

export const onlineLink = (token: string) => `${location.origin}${location.pathname}?replay=${encodeURIComponent(token)}`;

/** The replay this page was opened for, if any; throws with a reason when it can't be read. */
export async function replayFromAddress(fetchOnline: (token: string) => Promise<Replay>): Promise<Replay | null> {
  const token = new URLSearchParams(location.search).get('replay');
  if (token) return fetchOnline(token);
  const packed = /[#&]replay=([\w-]+)/.exec(location.hash)?.[1];
  if (!packed) return null;
  let o: Offline;
  try {
    o = OfflineSchema.parse(JSON.parse(new TextDecoder().decode(await squeeze(packed, 'out'))));
  } catch {
    throw new Error('This replay link is broken. Part of it may be missing.');
  }
  const cpu = o.rules === VOD_RULES ? cpuTeam(o.cpu, o.round) : null;
  const left: VodProfile = {
    name: 'A player', url: null, photo: o.card?.photo ?? 'Chatting', tier: null, since: null, bio: null, team: null, signature: null, cpu: false,
    bg: o.card?.bg, looks: o.card ? looksOf(o.card) : undefined, runName: o.name,
  };
  return { rules: o.rules, round: o.round, seed: o.seed, a: o.a, b: cpu?.team ?? [], left, right: cpu?.profile ?? left };
}

/** Takes the replay out of the address, so a reload or the menu doesn't open it again. */
export function clearReplayAddress() {
  const u = new URL(location.href);
  u.searchParams.delete('replay');
  u.hash = '';
  history.replaceState(null, '', u);
}
