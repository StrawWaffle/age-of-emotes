// Your player card (src/sim/card.ts): the picture emote and background you picked, on top
// of your destiny.gg profile when you're signed in. Kept in this browser, and on the
// server when signed in, where other players see it on your line's card.
import { CARD_BG_NAMES, CARD_BGS, CardSchema, DEFAULT_CARD, type Card } from '../sim/card';
import { ITEM_IDS, VOD_ROSTER } from '../sim/vod-roster';
import type { VodProfile } from '../sim/vod';
import { paperDialog } from './dialogs';
import { fetchCard, saveCard } from './vod-online';
import { fillCard, fitIcon } from './vod';

const KEY = 'aoe.card';

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

function loadLocal(): Card {
  try {
    const p = CardSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return p.success ? p.data : DEFAULT_CARD;
  } catch {
    return DEFAULT_CARD;
  }
}

let card: Card = loadLocal();
/** The signed-in player's profile from the server (with their card), or null signed out. */
let server: VodProfile | null = null;

/** After sign-in: the server's card wins over this browser's, and the profile comes with it. */
export async function loadMyCard() {
  try {
    const got = await fetchCard();
    card = got.card;
    server = got.profile;
    localStorage.setItem(KEY, JSON.stringify(card));
  } catch {
    // Offline or signed out: this browser's card it is.
  }
}

/** What you picked for your card. */
export const myCard = (): Card => card;

/** Your card as the battle shows it, named for the run's team. */
export function myProfile(runName?: string): VodProfile {
  const base: VodProfile = server ?? {
    name: 'You', url: null, photo: 'Chatting', tier: null, since: null, bio: null, team: null, signature: null, cpu: false,
  };
  return { ...base, photo: card.photo ?? base.photo, bg: card.bg, runName };
}

/** The card editor, from the menu: pick a picture emote and a background, saved as you go. */
export function openCardEditor() {
  const preview = h('aside', { className: 'vod-foe vod-me' });
  const status = h('p', { className: 'status small' });
  status.setAttribute('role', 'status');
  const draw = () => fillCard(preview, myProfile());
  let saving = 0;
  const pick = (next: Partial<Card>) => {
    card = { ...card, ...next };
    localStorage.setItem(KEY, JSON.stringify(card));
    draw();
    mark();
    if (!server) return;
    const id = ++saving;
    status.textContent = 'Saving\u2026';
    saveCard(card).then(
      () => { if (id === saving) status.textContent = 'Saved. Other players see it on your card.'; },
      (e: unknown) => { if (id === saving) status.textContent = e instanceof Error ? e.message : 'Could not save it.'; },
    );
  };

  const bgs = h('div', { className: 'bg-picks' });
  for (const bg of CARD_BGS) {
    const b = h('button', { type: 'button', className: `swatch bg-${bg}`, title: CARD_BG_NAMES[bg] });
    b.setAttribute('aria-label', CARD_BG_NAMES[bg]);
    b.dataset.bg = bg;
    b.onclick = () => pick({ bg });
    bgs.append(b);
  }

  const ids = [...VOD_ROSTER.map((d) => d.emote), ...ITEM_IDS];
  const find = h('input', { type: 'search', placeholder: 'Find an emote', className: 'find' });
  find.setAttribute('aria-label', 'Find an emote');
  const grid = h('div', { className: 'photo-picks' });
  const team = h('button', { type: 'button', className: 'photo-pick team', textContent: 'Team emote' });
  team.dataset.id = '';
  team.title = 'Your YEE or PEPE team emote, from chat';
  team.onclick = () => pick({ photo: null });
  grid.append(team);
  for (const id of ids) {
    const b = h('button', { type: 'button', className: 'photo-pick', title: id }, fitIcon(id, null, 34, 44));
    b.setAttribute('aria-label', id);
    b.dataset.id = id;
    b.onclick = () => pick({ photo: id });
    grid.append(b);
  }
  find.oninput = () => {
    const q = find.value.trim().toLowerCase();
    grid.querySelectorAll<HTMLElement>('.photo-pick').forEach((b) => { b.hidden = !!q && !(b.dataset.id ?? '').toLowerCase().includes(q); });
  };
  const mark = () => {
    bgs.querySelectorAll<HTMLElement>('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bg === card.bg)));
    grid.querySelectorAll<HTMLElement>('.photo-pick').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.id || null) === card.photo)));
  };

  const note = server
    ? 'Your destiny.gg profile, with the picture and background you pick. Players who meet your line see it.'
    : 'Signed out, the card stays in this browser and only you see it. Sign in to put your destiny.gg profile on it and show it to the players you meet.';
  const d = paperDialog('Your card',
    h('div', { className: 'card-editor' },
      h('div', { className: 'preview' }, preview, h('p', { className: 'small' }, note), status),
      h('div', { className: 'picks' },
        h('h3', {}, 'Background'), bgs,
        h('h3', {}, 'Picture'), find, grid)));
  d.classList.add('card-dialog');
  draw();
  mark();
}
