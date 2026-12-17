/**
 * The pause between eras: pick LOADOUT_SIZE of the era's emotes to bring. Shown over
 * the field while state.draft is open. Clicking a card adds it to the next free slot
 * (keys 1 2 3 in that order) or takes it out again; every complete pick is sent, so
 * if time runs out the last one counts. Emotes with holiday variants get a row of
 * looks under the card; choosing one also picks the emote.
 */
import { AGES, LOADOUT_SIZE, ROLES, TICK_HZ, UNITS, emoteStats, lookDef, variantsOf, type Role } from '../sim/roster';
import type { Command, GameState, Holiday, PlayerIndex } from '../sim/schema';
import { dmgOf, maxHpOf } from '../sim/sim';
import { emoteIcon } from './hud';

const ROLE_NAME: Record<Role, string> = { melee: 'Melee', ranged: 'Ranged', heavy: 'Tank' };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

export class DraftPanel {
  private open = false;
  private picks: number[] = [];
  /** The look chosen for each kind, when not the normal one. */
  private looks = new Map<number, Holiday>();
  private lookBtns = new Map<number, HTMLButtonElement[]>();
  private age = -1;
  private cards = new Map<number, HTMLButtonElement>();
  private els!: { title: HTMLElement; sub: HTMLElement; clock: HTMLElement; slots: HTMLElement; ready: HTMLButtonElement; them: HTMLElement };
  private keyHandler = (e: KeyboardEvent) => {
    if (this.open && e.key === 'Enter' && !this.els.ready.disabled) { e.preventDefault(); this.els.ready.click(); }
  };

  constructor(private root: HTMLElement, private me: PlayerIndex, private send: (c: Command) => void, private names: [string, string]) {
    root.hidden = true;
    window.addEventListener('keydown', this.keyHandler);
  }

  dispose() {
    window.removeEventListener('keydown', this.keyHandler);
    this.root.replaceChildren();
    this.root.hidden = true;
  }

  update(state: GameState) {
    const d = state.draft;
    if (!d) {
      if (this.open) { this.open = false; this.root.hidden = true; }
      return;
    }
    const p = state.players[this.me];
    if (!this.open || this.age !== p.age) {
      this.open = true;
      this.age = p.age;
      this.picks = [...p.loadout];
      this.looks.clear();
      p.loadout.forEach((k, i) => { const l = p.looks[i]; if (l) this.looks.set(k, l); });
      this.build(state);
      this.root.hidden = false;
    }
    const mine = d.waiting.includes(this.me);
    const them = this.me === 0 ? 1 : 0;
    const secs = Math.ceil(d.left / TICK_HZ);
    this.els.clock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    this.els.clock.classList.toggle('low', secs <= 5);
    this.els.ready.disabled = !mine || this.picks.length !== LOADOUT_SIZE;
    this.els.ready.textContent = mine ? 'Ready (Enter)' : 'Ready. Waiting…';
    this.els.them.textContent = `${this.names[them]}: ${d.waiting.includes(them) ? 'picking' : 'ready'}`;
    this.root.classList.toggle('done', !mine);
  }

  private build(state: GameState) {
    const d = state.draft!;
    const p = state.players[this.me];
    const era = AGES[p.age]!;
    const them = this.me === 0 ? 1 : 0;
    const newEra = d.cause === null ? state.tick === 0 || state.players[0].age === state.players[1].age : d.cause === this.me;
    const title = h('h2', {}, newEra ? `Pick your ${era.name} era emotes` : `${this.names[them]} reached the ${AGES[state.players[them].age]!.name} era`);
    const sub = h('p', { className: 'muted' }, newEra
      ? `Emotes from ${era.era}. Pick ${LOADOUT_SIZE} to train this era (keys 1 2 3, in pick order).`
      : `The game is paused while they pick. You can rework your ${era.name} era emotes meanwhile.`);
    const clock = h('span', { className: 'clock' });
    const them_ = h('span', { className: 'them muted' });
    const slots = h('div', { className: 'draft-slots' });
    const ready = h('button', { type: 'button', className: 'primary' }, 'Ready');
    ready.addEventListener('click', () => {
      this.sendLoadout();
      this.send({ t: 'ready' });
    });

    this.cards.clear();
    this.lookBtns.clear();
    const cols = ROLES.map((role) => {
      const col = h('div', { className: 'draft-col' }, h('h3', { className: `role role-${role}` }, ROLE_NAME[role]));
      UNITS[p.age]!.forEach((u, kind) => {
        if (u.role !== role) return;
        const s = emoteStats(u.emote);
        const card = h('button', { type: 'button', className: 'draft-card', title: s.usage ? `Chat used ${u.emote} ${s.usage.uses.toLocaleString()} times in 2025–26 (${s.usage.users.toLocaleString()} people).` : u.emote },
          h('span', { className: 'badge' }), h('span', { className: 'pic' }), h('b', {}), h('span', { className: 'stats' }));
        card.addEventListener('click', () => this.toggle(kind));
        this.cards.set(kind, card);
        const variants = variantsOf(u.emote);
        if (!variants.length) { col.append(card); return; }
        const btns = ([null, ...variants] as (Holiday | null)[]).map((look) => {
          const b = h('button', { type: 'button', className: 'look', title: look ? `${lookDef(look).name} ${u.emote}: ${lookDef(look).effect}` : `Normal ${u.emote}` },
            emoteIcon(u.emote, look, 20));
          b.dataset.look = look ?? '';
          b.addEventListener('click', () => this.setLook(kind, look));
          return b;
        });
        this.lookBtns.set(kind, btns);
        col.append(h('div', { className: 'draft-pick' }, card, h('div', { className: 'draft-looks', ariaLabel: `${u.emote} variants` }, ...btns)));
      });
      return col;
    });

    this.root.replaceChildren(
      h('div', { className: 'draft-box' },
        h('div', { className: 'draft-head' }, h('div', {}, title, sub), h('div', { className: 'draft-timer' }, clock, them_)),
        h('div', { className: 'draft-foot' }, h('span', { className: 'muted' }, 'Your emotes:'), slots, ready),
        h('div', { className: 'draft-cols' }, ...cols)));
    this.els = { title, sub, clock, slots, ready, them: them_ };
    this.render(state);
  }

  private sendLoadout() {
    this.send({ t: 'loadout', kinds: [...this.picks], looks: this.picks.map((k) => this.looks.get(k) ?? null) });
  }

  private toggle(kind: number) {
    const at = this.picks.indexOf(kind);
    if (at >= 0) this.picks.splice(at, 1);
    else if (this.picks.length < LOADOUT_SIZE) this.picks.push(kind);
    else return;
    if (this.picks.length === LOADOUT_SIZE) this.sendLoadout();
    this.render(null);
  }

  /** Choosing a look also brings the emote, if there's room. */
  private setLook(kind: number, look: Holiday | null) {
    if (look) this.looks.set(kind, look);
    else this.looks.delete(kind);
    if (!this.picks.includes(kind) && this.picks.length < LOADOUT_SIZE) this.picks.push(kind);
    if (this.picks.length === LOADOUT_SIZE) this.sendLoadout();
    this.render(null);
  }

  private render(state: GameState | null) {
    const units = UNITS[this.age]!;
    for (const [kind, card] of this.cards) {
      const at = this.picks.indexOf(kind);
      const u = units[kind]!;
      const look = this.looks.get(kind) ?? null;
      card.classList.toggle('on', at >= 0);
      card.querySelector('.badge')!.textContent = at >= 0 ? String(at + 1) : '';
      card.querySelector('.pic')!.replaceChildren(emoteIcon(u.emote, look, 34));
      card.querySelector('b')!.textContent = look ? `${lookDef(look).name} ${u.emote}` : u.emote;
      card.querySelector('.stats')!.replaceChildren(h('span', { className: 'cost' }, `${u.cost}g`), ` ${maxHpOf(u, look)} HP · ${dmgOf({ look }, u, 0)} dmg`);
      for (const b of this.lookBtns.get(kind) ?? []) b.classList.toggle('on', (b.dataset.look || null) === look);
    }
    this.els.slots.replaceChildren(...Array.from({ length: LOADOUT_SIZE }, (_, i) => {
      const k = this.picks[i];
      return h('span', { className: `draft-slot${k === undefined ? '' : ' full'}` }, h('i', {}, String(i + 1)),
        ...(k === undefined ? [] : [emoteIcon(units[k]!.emote, this.looks.get(k) ?? null, 24)]));
    }));
    if (state) this.update(state);
    else this.els.ready.disabled = this.picks.length !== LOADOUT_SIZE || this.root.classList.contains('done');
  }
}
