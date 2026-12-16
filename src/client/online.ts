import type { ClientMessage, GameState, PlayerIndex, PublicUser, ServerMessage } from '../sim/schema';

/** Where the game server is: same origin in development (Vite proxies), its own host in production. */
const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

export function loginUrl() {
  const back = encodeURIComponent(location.href);
  return `${API}/api/auth/login?return=${back}`;
}

export async function fetchMe(): Promise<PublicUser | null | 'offline'> {
  try {
    const r = await fetch(`${API}/api/me`, { credentials: 'include' });
    if (!r.ok) return 'offline';
    const body = (await r.json()) as { user: PublicUser | null };
    return body.user;
  } catch {
    return 'offline';
  }
}

/**
 * The game server connection. Messages from the server are trusted (it's ours);
 * what we send is checked again there.
 */
export class Online {
  private ws: WebSocket | null = null;
  private outbox: ClientMessage[] = [];
  onStart: ((you: PlayerIndex, names: [string, string]) => void) | null = null;
  onState: ((s: GameState) => void) | null = null;
  onEnd: ((winner: PlayerIndex, reason: string) => void) | null = null;
  onTaunt: ((who: PlayerIndex, n: number) => void) | null = null;
  onStatus: ((msg: string) => void) | null = null;
  onError: ((msg: string) => void) | null = null;

  private connect() {
    const base = API ? new URL(API) : new URL(location.href);
    const url = `${base.protocol === 'https:' ? 'wss' : 'ws'}://${base.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => { for (const m of this.outbox.splice(0)) ws.send(JSON.stringify(m)); };
    ws.onclose = () => { this.ws = null; };
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as ServerMessage;
      switch (m.t) {
        case 'queued': this.onStatus?.('Looking for an opponent…'); break;
        case 'hosted': {
          const link = new URL(location.href);
          link.searchParams.set('room', m.code);
          this.onStatus?.(`Room ${m.code}. Send your friend this code or ${link.toString()}`);
          break;
        }
        case 'start': this.onStart?.(m.you, m.names); break;
        case 'state': this.onState?.(m.state); break;
        case 'end': this.onEnd?.(m.winner, m.reason); break;
        case 'taunt': this.onTaunt?.(m.who, m.n); break;
        case 'error': this.onError?.(m.message); break;
        case 'hello': break;
      }
    };
  }

  send(m: ClientMessage) {
    if (!this.ws) this.connect();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
    else this.outbox.push(m);
  }
}
