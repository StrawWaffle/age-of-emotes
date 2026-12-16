/**
 * The "live on stream" frame around the field: a chat column where game events scroll
 * by and made-up viewers react with emotes, kill streaks as C-C-C-COMBOs, sub-alert
 * style popups for age-ups, a facecam that reacts, and the XP bar as a donation goal.
 * Purely cosmetic: it only reads states and fx.
 */
import { AGES, CRUMBLE_AT, HOLIDAYS, OVERTIME_AT, SPECIALS, TURRETS } from '../sim/roster';
import type { Fx, GameState, Holiday, PlayerIndex } from '../sim/schema';
import { refusal, unitDef } from '../sim/sim';
import { emoteIcon } from './hud';
import type { Team } from './visuals';

export type StreamEls = { chat: HTMLElement; alert: HTMLElement; cam: HTMLElement; goal: HTMLElement; viewers: HTMLElement };

/** A piece of a chat line: text, or an emote picture. */
type Part = string | { e: string; look?: Holiday | null };

/** Made-up viewers. Invented names, nobody real. */
const VIEWERS: [string, string][] = [
  ['grugbrain', '#e0a458'], ['lane_enjoyer', '#7fc8f8'], ['rustler2013', '#c792ea'], ['copium_dealer', '#8bd48b'],
  ['sippy_hours', '#f78c6c'], ['turret_diff', '#ffcb6b'], ['klappa_klappa', '#89ddff'], ['boomer_gang', '#f07178'],
  ['orbiter_99', '#c3e88d'], ['cabge_farmer', '#82aaff'], ['yeelander', '#ff9cac'], ['pepe_main', '#b2ccd6'],
  ['gigabrain', '#ddb6f2'], ['debate_bro', '#f5c2e7'],
];

const CHATTER = {
  any: [
    ['turret diff'], ['who wins this', { e: 'monkaS' }], [{ e: 'NODDERS' }, ' good macro'], ['day 1 viewer ', { e: 'FeelsStrongMan' }],
    ['just tuned in, who is winning'], [{ e: 'Shrugstiny' }], ['spam the tanks ', { e: 'BOOMER' }], ['save for the next era'],
    ['this lane is cooking ', { e: 'LETHIMCOOK' }], [{ e: 'GRUG' }, ' GRUG ', { e: 'GRUG' }], ['holiday upgrades are slept on'],
  ],
  ahead: [['ez ', { e: 'Clap' }], [{ e: 'POGGERS' }], ['its over for them'], [{ e: 'OMEGALUL' }, ' they are getting farmed']],
  behind: [['its so over ', { e: 'PepeHands' }], [{ e: 'WEEWOO' }, ' base under attack'], ['copium ', { e: 'COPIUM' }], ['we need turrets NOW']],
} satisfies Record<string, Part[][]>;

const MAX_LINES = 60;

export class Stream {
  private known = new Set<number>();
  private seenEmotes = new Set<string>();
  private turrets: string[] = ['', ''];
  private upgrades: string[] = ['', ''];
  private hpMarks: number[] = [1, 1];
  private combo: { n: number; at: number; el: HTMLElement | null }[] = [{ n: 0, at: 0, el: null }, { n: 0, at: 0, el: null }];
  private nextChatter = 0;
  private lastViewerLine = 0;
  private recentChatter: Part[][] = [];
  private alerts: { emote: string; title: Part[]; sub: string }[] = [];
  private alertUntil = 0;
  private camUntil = 0;
  private camEmote = '';
  private viewers = 140;
  private flags = { overtime: false, crumble: false };
  private first = true;

  constructor(private els: StreamEls, private me: PlayerIndex, private teams: [Team, Team], private names: [string, string]) {
    els.chat.replaceChildren();
    els.alert.hidden = true;
    this.sys(['Welcome to the stream. ', { e: teams[me] }, ' vs ', { e: teams[me === 0 ? 1 : 0] }, '. Be nice in chat.']);
    this.setCam(teams[me]);
  }

  dispose() {
    this.els.chat.replaceChildren();
    this.els.alert.hidden = true;
  }

  private them(): PlayerIndex { return this.me === 0 ? 1 : 0; }

  private who(p: PlayerIndex): HTMLElement {
    const b = document.createElement('b');
    b.className = p === this.me ? 'u me' : 'u them';
    b.textContent = this.names[p];
    return b;
  }

  private parts(parts: Part[], height = 20): (Node | string)[] {
    return parts.map((x) => (typeof x === 'string' ? x : emoteIcon(x.e, x.look ?? null, height)));
  }

  private push(el: HTMLElement) {
    const c = this.els.chat;
    const atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 40;
    c.append(el);
    while (c.childElementCount > MAX_LINES) c.firstElementChild!.remove();
    if (atBottom) c.scrollTop = c.scrollHeight;
    return el;
  }

  private line(from: HTMLElement | null, parts: Part[], cls = '') {
    const p = document.createElement('p');
    p.className = `line ${cls}`;
    if (from) p.append(from, ' ');
    p.append(...this.parts(parts));
    return this.push(p);
  }

  private sys(parts: Part[]) { return this.line(null, parts, 'sys'); }

  /** A made-up viewer says something, at most every so often unless forced. */
  private viewer(parts: Part[], force = false) {
    const now = performance.now();
    if (!force && now - this.lastViewerLine < 900) return;
    this.lastViewerLine = now;
    const [name, color] = VIEWERS[Math.floor(Math.random() * VIEWERS.length)]!;
    const b = document.createElement('b');
    b.className = 'u';
    b.style.color = color;
    b.textContent = name;
    this.line(b, parts);
  }

  private setCam(emote: string, ms = 0) {
    if (emote !== this.camEmote) {
      this.camEmote = emote;
      this.els.cam.querySelector('.face')?.replaceChildren(emoteIcon(emote, null, 64));
    }
    this.camUntil = ms ? performance.now() + ms : 0;
  }

  private react(emote: string, shake = false) {
    this.setCam(emote, 2200);
    if (shake) {
      this.els.cam.classList.remove('shake');
      void this.els.cam.offsetWidth;
      this.els.cam.classList.add('shake');
    }
  }

  alert(emote: string, title: Part[], sub: string) {
    this.alerts.push({ emote, title, sub });
  }

  ingest(fx: Fx[], state: GameState) {
    const now = performance.now();
    for (const f of fx) {
      switch (f.k) {
        case 'death': {
          const killer = f.owner === 0 ? 1 : 0;
          const c = this.combo[killer]!;
          c.n = now - c.at < 2200 ? c.n + 1 : 1;
          c.at = now;
          if (c.n >= 4) this.showCombo(killer, c);
          break;
        }
        case 'ageUp': {
          const era = AGES[f.age]!;
          this.alert(this.teams[f.owner], [this.names[f.owner], ' just reached the ', `${era.name} era`, '!'], `Emotes from ${era.era}. New units, turret and special.`);
          this.sys([this.who(f.owner).textContent!, ` reached the ${era.name} era`]);
          if (f.owner === this.me) { this.react('FeelsStrongMan'); this.viewer([{ e: 'POGGERS' }, ' ', { e: 'POGGERS' }, ' ', { e: 'POGGERS' }], true); }
          else { this.react('monkaS'); this.viewer([{ e: 'monkaS' }, ' they aged up'], true); }
          break;
        }
        case 'special': {
          const sp = SPECIALS[f.age]!.emote;
          this.line(this.who(f.owner), ['used the special ', { e: sp }]);
          this.viewer([{ e: sp }, ' ', { e: sp }, ' ', { e: sp }], true);
          if (f.owner === this.me) this.react(sp);
          else this.react('WEEWOO', true);
          break;
        }
        default:
          break;
      }
    }
    this.diff(state);
  }

  private showCombo(side: PlayerIndex, c: { n: number; el: HTMLElement | null }) {
    const chat = this.els.chat;
    const team = this.teams[side];
    const label = [emoteIcon(team, null, 26), ` x${c.n} `, side === this.me ? 'C-C-C-COMBO' : 'C-C-C-COMBO (them)'];
    // Grow the open combo in place while it is still near the bottom, like chat does.
    const recent = Array.from(chat.children).slice(-4);
    if (c.el && c.n > 4 && recent.includes(c.el)) {
      c.el.querySelector('.combo')!.replaceChildren(...label);
      c.el.classList.remove('pop');
      void c.el.offsetWidth;
      c.el.classList.add('pop');
      return;
    }
    const p = document.createElement('p');
    p.className = `line combo-line pop ${side === this.me ? 'mine' : 'theirs'}`;
    const span = document.createElement('span');
    span.className = 'combo';
    span.append(...label);
    p.append(span);
    c.el = this.push(p);
  }

  /** Lines for things that show up as state changes rather than fx. */
  private diff(state: GameState) {
    for (const u of state.units) {
      if (this.known.has(u.id)) continue;
      this.known.add(u.id);
      if (this.first) continue;
      const def = unitDef(u);
      if (!this.seenEmotes.has(def.emote)) {
        this.seenEmotes.add(def.emote);
        this.line(this.who(u.owner), ['sent their first ', { e: def.emote, look: state.players[u.owner].look }, ` ${def.emote}`]);
      } else if (u.owner !== this.me && def.role === 'heavy') {
        this.line(this.who(u.owner), ['sent a ', { e: def.emote, look: state.players[u.owner].look }]);
      }
    }
    if (this.known.size > 400) {
      const alive = new Set(state.units.map((u) => u.id));
      for (const id of this.known) if (!alive.has(id)) this.known.delete(id);
    }
    for (const who of [0, 1] as PlayerIndex[]) {
      const p = state.players[who];
      const tk = p.turrets.map((t) => (t ? t.age : '-')).join('');
      if (!this.first && tk !== this.turrets[who]) {
        const before = this.turrets[who]!;
        for (let s = 0; s < tk.length; s++) {
          if (tk[s] !== '-' && before[s] !== tk[s]) {
            const d = TURRETS[Number(tk[s])]!;
            this.line(this.who(who), ['built a turret ', { e: d.emote, look: p.look }]);
          }
        }
      }
      this.turrets[who] = tk;
      const uk = HOLIDAYS.map((h) => p.upgrades[h.id]).join('');
      if (!this.first && uk !== this.upgrades[who]) {
        const hol = HOLIDAYS.find((h, i) => String(p.upgrades[h.id]) !== this.upgrades[who]![i]);
        if (hol) this.line(this.who(who), [`went ${hol.name} ${p.upgrades[hol.id]}/3 `, { e: unitDef({ age: p.age, kind: 0 }).emote, look: hol.id }]);
      }
      this.upgrades[who] = uk;
      // Base HP crossing 75, 50, 25%.
      const frac = p.baseHp / p.baseMaxHp;
      for (const mark of [0.75, 0.5, 0.25]) {
        if (frac < mark && this.hpMarks[who]! >= mark) {
          this.hpMarks[who] = mark;
          if (who === this.me) {
            this.viewer(mark === 0.25 ? [{ e: 'WEEWOO' }, ' ', { e: 'WEEWOO' }, ' base is at 25%'] : [{ e: 'monkaS' }, ` base under ${mark * 100}%`], true);
            this.react(mark === 0.25 ? 'WEEWOO' : 'PepeHands', true);
          } else {
            this.viewer(mark === 0.25 ? [{ e: 'OOOO' }, ' they are almost dead'] : [{ e: 'Pog' }, ` their base is under ${mark * 100}%`], true);
            this.react('POGGERS');
          }
        }
      }
    }
    if (!this.flags.overtime && state.tick >= OVERTIME_AT) {
      this.flags.overtime = true;
      this.alert('ALARMA', ['OVERTIME'], 'Units hit 20% harder every minute.');
      this.sys(['Overtime: units hit 20% harder every minute.']);
    }
    if (!this.flags.crumble && state.tick >= CRUMBLE_AT) {
      this.flags.crumble = true;
      this.alert('RIPBOZO', ['The bases are crumbling'], 'Both bases lose 1% every 3 seconds.');
      this.sys(['The bases are crumbling.']);
    }
    this.first = false;
  }

  update(state: GameState, now: number) {
    const p = state.players[this.me];
    const them = state.players[this.them()];

    // Donation goal: XP to the next era, or the enemy base once there is none.
    const need = AGES[p.age]!.xpToNext;
    const next = AGES[p.age + 1];
    const g = this.els.goal;
    const [label, fill, nums] = [g.querySelector<HTMLElement>('.label')!, g.querySelector<HTMLElement>('.fill')!, g.querySelector<HTMLElement>('.nums')!];
    if (need === null || !next) {
      label.textContent = 'GOAL: knock their base down';
      fill.style.width = `${(1 - them.baseHp / them.baseMaxHp) * 100}%`;
      nums.textContent = `${them.baseHp} HP left`;
      g.classList.remove('ready');
    } else {
      const ready = refusal(state, this.me, { t: 'ageUp' }) === null;
      label.textContent = ready ? `GOAL REACHED: ${next.name} era (R)` : `GOAL: ${next.name} era`;
      fill.style.width = `${Math.min(100, (p.xp / need) * 100)}%`;
      nums.textContent = `${p.xp} / ${need} XP`;
      g.classList.toggle('ready', ready);
    }

    // Viewers drift up with time and action on the field.
    const target = 140 + Math.floor(state.tick / 90) * 3 + state.units.length * 40 + (p.age + them.age) * 300;
    this.viewers += (target - this.viewers) * 0.02;
    this.els.viewers.textContent = `${Math.round(this.viewers).toLocaleString()} watching`;

    if (this.camUntil && now > this.camUntil) this.setCam(this.teams[this.me]);

    // Alerts, one at a time.
    const a = this.els.alert;
    if (now > this.alertUntil) {
      const nextAlert = this.alerts.shift();
      if (nextAlert) {
        a.replaceChildren(
          emoteIcon(nextAlert.emote, null, 48),
          Object.assign(document.createElement('div'), {}),
        );
        const box = a.lastElementChild as HTMLElement;
        const title = document.createElement('strong');
        title.append(...this.parts(nextAlert.title, 22));
        const sub = document.createElement('small');
        sub.textContent = nextAlert.sub;
        box.append(title, sub);
        a.hidden = false;
        a.classList.remove('in');
        void a.offsetWidth;
        a.classList.add('in');
        this.alertUntil = now + 3400;
      } else if (!a.hidden) {
        a.hidden = true;
      }
    }

    // Idle chatter, more when it is close.
    if (now > this.nextChatter) {
      if (this.nextChatter) {
        const mine = p.baseHp / p.baseMaxHp, theirs = them.baseHp / them.baseMaxHp;
        const pool = mine - theirs > 0.2 ? CHATTER.ahead : theirs - mine > 0.2 ? CHATTER.behind : CHATTER.any;
        const fresh = pool.filter((x) => !this.recentChatter.includes(x));
        const pick = fresh[Math.floor(Math.random() * fresh.length)] ?? pool[0]!;
        this.recentChatter = [...this.recentChatter.slice(-4), pick];
        this.viewer(pick);
      }
      this.nextChatter = now + 5000 + Math.random() * 7000;
    }
  }

  /** A player's numbered taunt as their chat line, with a viewer or two reacting. */
  taunt(who: PlayerIndex, emote: string, text: string) {
    this.line(this.who(who), [{ e: emote }, ' ', text], 'taunt');
    if (Math.random() < 0.6) this.viewer(who === this.me ? [{ e: 'OMEGALUL' }] : [{ e: 'monkaS' }]);
  }

  /** The stream's last lines and alert when the game ends. */
  end(winner: PlayerIndex) {
    const won = winner === this.me;
    this.sys([`GG. ${this.names[winner]} wins.`]);
    for (let i = 0; i < 3; i++) this.viewer(won ? [{ e: 'Clap' }, ' GG ', { e: 'Clap' }] : [{ e: 'PepeHands' }, ' GG'], true);
    this.react(won ? 'POGGERS' : 'PepeHands');
    this.camUntil = 0;
  }
}
