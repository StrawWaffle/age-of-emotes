import { AGES, HOLIDAYS, MAX_QUEUE, SLOT_COST, SPECIALS, TICK_HZ, TURRETS, UNITS, emoteStats } from '../sim/roster';
import type { Command, GameState, Holiday, PlayerIndex } from '../sim/schema';
import { refusal, trainTicks, unitDef } from '../sim/sim';
import { sprite, spriteUrl } from './sprites';

/** A still of an emote's first frame at a given height, as an element (strips are cropped). */
export function emoteIcon(emote: string, look: Holiday | null, height: number): HTMLElement {
  const el = document.createElement('span');
  el.setAttribute('aria-hidden', 'true');
  const s = sprite(emote, look);
  if (!s) { el.textContent = emote; return el; }
  const k = height / s.h;
  Object.assign(el.style, {
    display: 'inline-block',
    width: `${Math.round(s.frameW * k)}px`,
    height: `${height}px`,
    backgroundImage: `url("${spriteUrl(s.file)}")`,
    backgroundSize: `${Math.round(s.w * k)}px ${height}px`,
    backgroundRepeat: 'no-repeat',
  });
  return el;
}

const UNIT_KEYS = ['1', '2', '3'];
const ROLE_LABEL = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' } as const;
const ROLE_HELP = {
  melee: 'fights up close at the front',
  ranged: 'shoots from behind your front line',
  heavy: 'slow, tough, hits hard up close',
} as const;
const HOLIDAY_KEYS: Record<Holiday, string> = { christmas: 'z', halloween: 'x', pride: 'c' };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

/**
 * The controls under the field. It rebuilds a group only when what it shows changes
 * (age, look, slots), and otherwise just updates numbers and disabled states.
 */
export class Hud {
  private sendCmd: (c: Command) => void;
  private toast: (msg: string) => void;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  private lastKey = '';
  private state: GameState | null = null;
  private refs: {
    gold: HTMLElement; units: HTMLButtonElement[]; ageUp: HTMLButtonElement; special: HTMLButtonElement; specialSub: HTMLElement;
    queue: HTMLElement; slots: HTMLElement; holidays: HTMLButtonElement[];
  } | null = null;

  /** T arms a taunt; a digit 1–8 within this time sends it instead of training. */
  private tauntArmedUntil = 0;
  onTaunt: ((n: number) => void) | null = null;

  constructor(private root: HTMLElement, private me: PlayerIndex, send: (c: Command) => void, toast: (msg: string) => void) {
    this.sendCmd = send;
    this.toast = toast;
    window.addEventListener('keydown', this.keyHandler);
  }

  dispose() {
    window.removeEventListener('keydown', this.keyHandler);
    this.root.replaceChildren();
  }

  private send(c: Command) {
    if (!this.state) return;
    const why = refusal(this.state, this.me, c);
    if (why) { this.toast(why); return; }
    this.sendCmd(c);
  }

  private onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 't') { this.tauntArmedUntil = performance.now() + 1500; e.preventDefault(); return; }
    if (performance.now() < this.tauntArmedUntil && /^[1-8]$/.test(k)) {
      this.tauntArmedUntil = 0;
      this.onTaunt?.(Number(k));
      e.preventDefault();
      return;
    }
    this.tauntArmedUntil = 0;
    const i = UNIT_KEYS.indexOf(k);
    if (i >= 0) this.send({ t: 'train', unit: i });
    else if (k === 'backspace') this.send({ t: 'cancel' });
    else if (k === 'q') {
      const p = this.state?.players[this.me];
      const slot = p ? p.turrets.findIndex((t, s) => !t && s < p.slots) : -1;
      if (slot >= 0) this.send({ t: 'turret', slot });
      else this.toast('No empty turret slot.');
    } else if (k === 'w') this.send({ t: 'slot' });
    else if (k === 'e') this.send({ t: 'special' });
    else if (k === 'r') this.send({ t: 'ageUp' });
    else {
      const hol = (Object.keys(HOLIDAY_KEYS) as Holiday[]).find((x) => HOLIDAY_KEYS[x] === k);
      if (hol) this.send({ t: 'upgrade', holiday: hol });
      else return;
    }
    e.preventDefault();
  }

  update(state: GameState) {
    this.state = state;
    const p = state.players[this.me];
    const key = `${p.age}|${p.loadout.join(',')}|${p.look}|${p.slots}|${p.turrets.map((t) => (t ? t.age : '-')).join('')}|${Object.values(p.upgrades).join('')}`;
    if (key !== this.lastKey || !this.refs) { this.build(state); this.lastKey = key; }
    const r = this.refs!;
    r.gold.textContent = `${p.gold}`;
    r.units.forEach((b, i) => { b.disabled = refusal(state, this.me, { t: 'train', unit: i }) !== null; });
    r.ageUp.disabled = refusal(state, this.me, { t: 'ageUp' }) !== null;
    r.ageUp.classList.toggle('ready', !r.ageUp.disabled);
    r.special.disabled = p.specialCd > 0;
    r.special.classList.toggle('ready', p.specialCd <= 0);
    r.specialSub.textContent = p.specialCd > 0 ? `${Math.ceil(p.specialCd / TICK_HZ)}s` : 'ready';
    r.holidays.forEach((b, i) => { b.disabled = refusal(state, this.me, { t: 'upgrade', holiday: HOLIDAYS[i]!.id }) !== null; });

    // Queue: MAX_QUEUE fixed slots, so nothing around it moves as it fills and empties.
    // The first slot shows its training progress.
    const q = p.queue.map((item) => unitDef(item).emote).join(',') + p.look;
    const cells = r.queue.children as HTMLCollectionOf<HTMLElement>;
    if (r.queue.dataset.key !== q) {
      r.queue.dataset.key = q;
      for (let i = 0; i < MAX_QUEUE; i++) {
        const item = p.queue[i];
        cells[i]!.replaceChildren(...(item ? [emoteIcon(unitDef(item).emote, p.look, 22)] : []));
        cells[i]!.classList.toggle('full', !!item);
      }
    }
    const bar = cells[0]!.querySelector<HTMLElement>('.train') ?? cells[0]!.appendChild(h('div', { className: 'train' }));
    bar.style.width = p.queue[0] ? `${(1 - p.trainLeft / trainTicks(p.queue[0])) * 100}%` : '0%';
    r.slots.querySelectorAll<HTMLButtonElement>('button[data-slot]').forEach((b) => {
      const s = Number(b.dataset.slot);
      if (b.dataset.mode === 'buy') b.disabled = refusal(state, this.me, { t: 'turret', slot: s }) !== null;
      if (b.dataset.mode === 'unlock') b.disabled = refusal(state, this.me, { t: 'slot' }) !== null;
    });
  }

  private build(state: GameState) {
    const p = state.players[this.me];
    const age = AGES[p.age]!;
    const gold = h('span', { className: 'gold' });
    const next = AGES[p.age + 1];
    const ageUp = h('button', { type: 'button', className: 'act age-up', title: next ? `Reach the ${next.name} era when the goal is full` : '' },
      h('span', { className: 'key' }, 'R'), h('span', { className: 'big' }, next ? 'Age up' : 'Last era'), h('span', { className: 'sub' }, next ? `${next.name} era` : `${age.name}`));
    ageUp.addEventListener('click', () => this.send({ t: 'ageUp' }));
    const units = p.loadout.map((kind) => UNITS[p.age]![kind]!).map((u, i) => {
      const s = emoteStats(u.emote);
      const title = `${u.emote}, ${ROLE_LABEL[u.role].toLowerCase()}: ${ROLE_HELP[u.role]}. ${u.hp} HP, ${u.dmg} damage, reach ${u.range}` + (s.usage ? `. Chat used it ${s.usage.uses.toLocaleString()} times in 2025–26, ${s.usage.users.toLocaleString()} people.` : '');
      const b = h('button', { type: 'button', className: 'act', title },
        h('span', { className: 'key' }, UNIT_KEYS[i]!), emoteIcon(u.emote, p.look, 28),
        h('span', { className: 'name' }, u.emote), h('span', { className: `role role-${u.role}` }, ROLE_LABEL[u.role]), h('span', { className: 'cost' }, `${u.cost}`));
      b.addEventListener('click', () => this.send({ t: 'train', unit: i }));
      return b;
    });
    const queue = h('div', { className: 'queue', title: 'Training queue' }, ...Array.from({ length: MAX_QUEUE }, () => h('span', { className: 'cell' })));
    const cancel = h('button', { type: 'button', className: 'cancel', title: 'Cancel the last one (Backspace)', ariaLabel: 'Cancel the last one' }, '✕');
    cancel.addEventListener('click', () => this.send({ t: 'cancel' }));
    const wallet = h('div', { className: 'group wallet' }, h('h3', {}, 'Gold'), gold, h('div', { className: 'row' }, queue, cancel));
    const train = h('div', { className: 'group' }, h('h3', {}, `Emotes: ${age.name} era`), h('div', { className: 'btns' }, ...units));

    const tdef = TURRETS[p.age]!;
    const slotBtns = [0, 1, 2].map((s) => {
      const t = p.turrets[s];
      let b: HTMLButtonElement;
      if (s >= p.slots) {
        b = h('button', { type: 'button', className: 'slot', title: 'Unlock this turret slot (W)' }, 'Unlock', h('span', { className: 'cost' }, `${SLOT_COST[p.slots]}`));
        if (s === p.slots) b.addEventListener('click', () => this.send({ t: 'slot' }));
        else b.disabled = true;
        b.dataset.mode = s === p.slots ? 'unlock' : 'locked';
      } else if (t) {
        const d = TURRETS[t.age]!;
        b = h('button', { type: 'button', className: 'slot', title: `Sell ${d.emote} for ${Math.floor(d.cost / 2)}` }, emoteIcon(d.emote, p.look, 24), `Sell +${Math.floor(d.cost / 2)}`);
        b.addEventListener('click', () => this.send({ t: 'sellTurret', slot: s }));
        b.dataset.mode = 'sell';
      } else {
        b = h('button', { type: 'button', className: 'slot', title: `Build ${tdef.emote} (Q)` }, emoteIcon(tdef.emote, p.look, 24), h('span', { className: 'cost' }, `${tdef.cost}`));
        b.addEventListener('click', () => this.send({ t: 'turret', slot: s }));
        b.dataset.mode = 'buy';
      }
      b.dataset.slot = String(s);
      return b;
    });
    const slots = h('div', { className: 'slots' }, ...slotBtns);
    const sp = SPECIALS[p.age]!;
    const specialSub = h('span', { className: 'sub' });
    const special = h('button', { type: 'button', className: 'act', title: `${sp.emote} rains on every enemy unit (E)` },
      h('span', { className: 'key' }, 'E'), emoteIcon(sp.emote, p.look, 28), h('span', { className: 'name' }, sp.emote), specialSub);
    special.addEventListener('click', () => this.send({ t: 'special' }));
    const defense = h('div', { className: 'group' }, h('h3', {}, 'Turrets'), slots);
    const power = h('div', { className: 'group' }, h('h3', {}, 'Special and era'), h('div', { className: 'btns' }, special, ageUp));

    const holidays = HOLIDAYS.map((hol) => {
      const lvl = p.upgrades[hol.id];
      const cost = hol.costs[lvl];
      const preview = UNITS[p.age]![0]!.emote;
      const b = h('button', { type: 'button', className: 'act', title: `${hol.name}: ${hol.effect}` },
        h('span', { className: 'key' }, HOLIDAY_KEYS[hol.id].toUpperCase()), emoteIcon(preview, hol.id, 28),
        h('span', { className: 'name' }, hol.name), h('span', { className: 'sub' }, `${lvl}/3`), h('span', { className: 'cost' }, cost === undefined ? 'max' : `${cost}`));
      b.addEventListener('click', () => this.send({ t: 'upgrade', holiday: hol.id }));
      return b;
    });
    const hol = h('div', { className: 'group' }, h('h3', {}, 'Holiday upgrades'), h('div', { className: 'btns' }, ...holidays));

    this.root.replaceChildren(wallet, train, power, defense, hol);
    this.refs = { gold, units, ageUp, special, specialSub, queue, slots, holidays };
  }
}
