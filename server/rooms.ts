import { randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { DRAFT_TICKS_ONLINE, TICK_HZ } from '../src/sim/roster';
import { ClientMessageSchema, type Command, type DggTeam, type Fx, type PlayerIndex, type PublicUser, type ServerMessage } from '../src/sim/schema';
import { newGame, step } from '../src/sim/sim';
import type { Db } from './db';

/** Snapshots go out every this many ticks (15 a second). */
const SEND_EVERY = 2;
/** Commands a player may send per second; more are dropped. */
const CMDS_PER_SEC = 20;
/** How long a dropped player has to come back before they lose. */
const RECONNECT_MS = 20_000;
/** A player may taunt once every this many ms; taunts sent sooner are dropped. */
const TAUNT_GAP_MS = 2_500;

type Conn = { ws: WebSocket; user: PublicUser };

function send(ws: WebSocket | null | undefined, m: ServerMessage) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
}

class Room {
  readonly state = newGame({ draftTicks: DRAFT_TICKS_ONLINE });
  private inputs: { who: PlayerIndex; cmd: Command }[] = [];
  private fx: Fx[] = [];
  private timer: NodeJS.Timeout;
  private started = Date.now();
  /**
   * Steps taken. Paced off this rather than state.tick, which stands still during the
   * pause between eras.
   */
  private steps = 0;
  private budget: [number, number] = [CMDS_PER_SEC, CMDS_PER_SEC];
  private dropTimers: [NodeJS.Timeout | null, NodeJS.Timeout | null] = [null, null];
  private lastTaunt: [number, number] = [0, 0];
  ended = false;

  constructor(readonly players: [Conn, Conn], private db: Db, private onEnd: (r: Room) => void) {
    const names: [string, string] = [players[0].user.name, players[1].user.name];
    players.forEach((p, i) => send(p.ws, { t: 'start', you: i as PlayerIndex, names, teams: this.teams() }));
    // Ticks are paced off the wall clock so a slow interval doesn't slow the game down.
    this.timer = setInterval(() => this.catchUp(), 1000 / TICK_HZ / 2);
  }

  private catchUp() {
    const due = Math.floor(((Date.now() - this.started) / 1000) * TICK_HZ);
    let n = 0;
    while (this.steps < due && n++ < 10 && !this.ended) this.tick();
  }

  private tick() {
    if (this.steps % TICK_HZ === 0) this.budget = [CMDS_PER_SEC, CMDS_PER_SEC];
    this.steps += 1;
    step(this.state, this.inputs.splice(0));
    this.fx.push(...this.state.fx);
    if (this.steps % SEND_EVERY === 0 || this.state.winner !== null) {
      const msg: ServerMessage = { t: 'state', state: { ...this.state, fx: this.fx } };
      const json = JSON.stringify(msg);
      for (const p of this.players) if (p.ws.readyState === p.ws.OPEN) p.ws.send(json);
      this.fx = [];
    }
    if (this.state.winner !== null) this.end(this.state.winner, 'base');
  }

  teams(): [DggTeam, DggTeam] { return [this.players[0].user.team, this.players[1].user.team]; }

  indexOf(userId: string): PlayerIndex | -1 {
    return this.players[0].user.id === userId ? 0 : this.players[1].user.id === userId ? 1 : -1;
  }

  command(who: PlayerIndex, cmd: Command) {
    if (this.ended || this.budget[who] <= 0) return;
    this.budget[who] -= 1;
    this.inputs.push({ who, cmd });
  }

  taunt(who: PlayerIndex, n: number) {
    const now = Date.now();
    if (this.ended || now - this.lastTaunt[who] < TAUNT_GAP_MS) return;
    this.lastTaunt[who] = now;
    for (const p of this.players) send(p.ws, { t: 'taunt', who, n });
  }

  disconnected(who: PlayerIndex) {
    if (this.ended) return;
    this.dropTimers[who] = setTimeout(() => this.end(who === 0 ? 1 : 0, 'disconnect'), RECONNECT_MS);
  }

  reconnected(who: PlayerIndex, ws: WebSocket) {
    const t = this.dropTimers[who];
    if (t) clearTimeout(t);
    this.dropTimers[who] = null;
    this.players[who] = { ...this.players[who], ws };
    send(ws, { t: 'start', you: who, names: [this.players[0].user.name, this.players[1].user.name], teams: this.teams() });
  }

  end(winner: PlayerIndex, reason: 'base' | 'surrender' | 'disconnect') {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    this.dropTimers.forEach((t) => t && clearTimeout(t));
    for (const p of this.players) send(p.ws, { t: 'end', winner, reason });
    // The war counts wins over the other side or over the teamless, not PEPE beating PEPE.
    const [wt, lt] = [this.players[winner].user.team, this.players[winner === 0 ? 1 : 0].user.team];
    this.db.prepare('INSERT INTO matches (p0, p1, winner, reason, ticks, ended_at, winner_team) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(this.players[0].user.id, this.players[1].user.id, winner, reason, this.state.tick, Date.now(), wt && wt !== lt ? wt : null);
    this.onEnd(this);
  }
}

/** Matchmaking queue, private rooms by code, and the games in progress. */
export class Lobby {
  private queue: Conn[] = [];
  private hosted = new Map<string, Conn>();
  private rooms = new Set<Room>();
  private byUser = new Map<string, Room>();

  constructor(private db: Db) {}

  connect(ws: WebSocket, user: PublicUser) {
    const conn: Conn = { ws, user };
    send(ws, { t: 'hello', user });
    // Back into a game they dropped out of.
    const room = this.byUser.get(user.id);
    if (room && !room.ended) {
      const who = room.indexOf(user.id);
      if (who !== -1) room.reconnected(who, ws);
    }

    ws.on('message', (raw) => {
      let parsed: unknown;
      try { parsed = JSON.parse(String(raw)); } catch { return; }
      const m = ClientMessageSchema.safeParse(parsed);
      if (!m.success) { send(ws, { t: 'error', message: 'Bad message.' }); return; }
      const msg = m.data;
      const current = this.byUser.get(user.id);
      const inGame = current && !current.ended ? current : null;
      switch (msg.t) {
        case 'cmd': {
          const who = inGame?.indexOf(user.id);
          if (inGame && who !== undefined && who !== -1) inGame.command(who, msg.cmd);
          break;
        }
        case 'taunt': {
          const who = inGame?.indexOf(user.id);
          if (inGame && who !== undefined && who !== -1) inGame.taunt(who, msg.n);
          break;
        }
        case 'surrender': {
          const who = inGame?.indexOf(user.id);
          if (inGame && who !== undefined && who !== -1) inGame.end(who === 0 ? 1 : 0, 'surrender');
          break;
        }
        case 'queue': {
          if (inGame) { send(ws, { t: 'error', message: 'You are already in a game.' }); break; }
          this.leaveQueues(user.id);
          const other = this.queue.find((c) => c.user.id !== user.id && c.ws.readyState === c.ws.OPEN);
          if (other) {
            this.queue = this.queue.filter((c) => c !== other);
            this.start([other, conn]);
          } else {
            this.queue.push(conn);
            send(ws, { t: 'queued' });
          }
          break;
        }
        case 'leaveQueue':
          this.leaveQueues(user.id);
          break;
        case 'host': {
          if (inGame) { send(ws, { t: 'error', message: 'You are already in a game.' }); break; }
          this.leaveQueues(user.id);
          const code = this.newCode();
          this.hosted.set(code, conn);
          send(ws, { t: 'hosted', code });
          break;
        }
        case 'join': {
          const host = this.hosted.get(msg.code);
          if (!host || host.ws.readyState !== host.ws.OPEN) { send(ws, { t: 'error', message: 'No room with that code.' }); break; }
          if (host.user.id === user.id) { send(ws, { t: 'error', message: 'That is your own room.' }); break; }
          this.hosted.delete(msg.code);
          this.leaveQueues(user.id);
          this.start([host, conn]);
          break;
        }
      }
    });

    ws.on('close', () => {
      this.leaveQueues(user.id, ws);
      const room = this.byUser.get(user.id);
      if (room && !room.ended) {
        const who = room.indexOf(user.id);
        if (who !== -1 && room.players[who].ws === ws) room.disconnected(who);
      }
    });
  }

  private leaveQueues(userId: string, onlyWs?: WebSocket) {
    const match = (c: Conn) => c.user.id === userId && (!onlyWs || c.ws === onlyWs);
    this.queue = this.queue.filter((c) => !match(c));
    for (const [code, c] of this.hosted) if (match(c)) this.hosted.delete(code);
  }

  private newCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    do { code = Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join(''); } while (this.hosted.has(code));
    return code;
  }

  private start(players: [Conn, Conn]) {
    // Who gets which side is a coin flip; each sees their own base on the left anyway.
    if (randomInt(2) === 1) players.reverse();
    const room = new Room(players, this.db, (r) => {
      this.rooms.delete(r);
      for (const p of r.players) if (this.byUser.get(p.user.id) === r) this.byUser.delete(p.user.id);
    });
    this.rooms.add(room);
    for (const p of players) this.byUser.set(p.user.id, room);
  }

  get stats() {
    return { games: this.rooms.size, queued: this.queue.length };
  }
}
