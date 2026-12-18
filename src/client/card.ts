// Your player card (src/sim/card.ts): the picture emote and background you picked, on top
// of your destiny.gg profile when you're signed in. Kept in this browser, and on the
// server when signed in, where other players see it on your line's card. Each pick is
// earned (src/sim/cosmetics.ts): signed in, the server counts what you've done; signed
// out, this browser does, for the card only you see.
import { ARENAS, CARD_BG_NAMES, CARD_BGS, CardSchema, DEFAULT_CARD, ENTRANCES, INKS, KOS, LOOK_NAMES, looksOf, TAPES, TAUNTS, TOYS, WINS, type Card } from '../sim/card';
import { cardOwned, COSMETIC_BY_ID, COSMETICS, lineIds, newlyOwned, NO_PROGRESS, owned, RARITY_NAMES, rollDrop, type Progress } from '../sim/cosmetics';
import type { Team } from '../sim/vod';
import { ITEM_IDS, VOD_ROSTER } from '../sim/vod-roster';
import type { VodProfile } from '../sim/vod';
import { paperDialog } from './dialogs';
import { fetchCard, saveCard } from './vod-online';
import { deskToys, fillCard, fitIcon } from './vod';

// v2 since picks became earned (18 Dec): cards from before then start over.
const KEY = 'aoe.card.v2';
const PROGRESS_KEY = 'aoe.progress';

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

function loadProgress(): Progress {
  try {
    const v = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? 'null') as Partial<Progress> & { days?: string[] } | null;
    return v ? { ...NO_PROGRESS, ...v } : { ...NO_PROGRESS };
  } catch {
    return { ...NO_PROGRESS };
  }
}

/** This browser's own tally, for signed-out play. */
let local: Progress & { days?: string[] } = loadProgress();
/** The server's tally once signed in; this browser's otherwise. */
let progress: Progress = local;
let card: Card = loadLocal();
if (!cardOwned(card, progress)) card = DEFAULT_CARD;
/** The signed-in player's profile from the server (with their card), or null signed out. */
let server: VodProfile | null = null;

/** What you've earned so far. */
export const myProgress = (): Progress => progress;

/**
 * A signed-out battle counted towards this browser's unlocks: the line as it fought, how
 * it went, and the run's state after it. Returns what it newly earned.
 */
export function countOfflineBattle(o: { team: Team; outcome: 'win' | 'loss' | 'draw'; over: 'won' | 'lost' | null; wins: number; daily: string | null }): string[] {
  const before = structuredClone(local);
  local.battles++;
  if (o.outcome === 'win') {
    local.battleWins++;
    local.wonWith = [...new Set([...local.wonWith, ...lineIds(o.team)])];
  }
  local.bestWins = Math.max(local.bestWins, o.wins);
  if (o.over) {
    if (o.over === 'won') local.runWins++;
    if (o.daily) {
      const days = [...new Set([...(local.days ?? []), o.daily])].sort();
      local.days = days;
      local.dailies = days.length;
      local.dailyStreak = Math.max(local.dailyStreak, streak(days));
    }
    const got = rollDrop(local, o.wins, Math.random);
    if (got) local.given = [...local.given, got];
  }
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(local)); } catch { /* private mode */ }
  if (server) return [];
  progress = local;
  return newlyOwned(before, local);
}

function streak(days: string[]) {
  let best = 0;
  let run = 0;
  let prev = NaN;
  for (const d of days) {
    const t = Date.parse(`${d}T00:00:00Z`);
    run = t - prev === 86_400_000 ? run + 1 : 1;
    prev = t;
    best = Math.max(best, run);
  }
  return best;
}

/** Names for "new for your card" notes. */
export function unlockName(id: string) {
  const c = COSMETIC_BY_ID.get(id);
  if (!c) return id;
  const what: Record<string, string> = {
    bg: `${c.name} background`, photo: `${c.name} picture`, taunt: `${c.name} taunt`, arena: `${c.name} arena`, entrance: `${c.name} entrance`,
    ko: `${c.name} knockout`, ink: c.name, win: `${c.name} win mark`, toy: `${c.name} desk toy`, tape: c.name,
  };
  return `${what[c.kind] ?? c.name} (${RARITY_NAMES[c.rarity]})`;
}

/** After sign-in: the server's card wins over this browser's, and the profile comes with it. */
export async function loadMyCard() {
  try {
    const got = await fetchCard();
    card = got.card;
    server = got.profile;
    progress = got.progress;
    localStorage.setItem(KEY, JSON.stringify(card));
  } catch {
    // Offline or signed out: this browser's card it is.
  }
}

/** What you picked for your card. */
export const myCard = (): Card => card;

/** Your card as the battle shows it, named for the run's team. */
export function myProfile(runName?: string): VodProfile {
  return profileWith(card, runName);
}

/** Your profile with these picks (the card editor tries pieces on with it). */
export function profileWith(c: Card, runName?: string): VodProfile {
  const base: VodProfile = server ?? {
    name: 'You', url: null, photo: 'Chatting', tier: null, since: null, bio: null, team: null, signature: null, cpu: false,
  };
  return { ...base, photo: c.photo ?? base.photo, bg: c.bg, looks: looksOf(c), runName };
}

/**
 * What's being tried on in the editor: any piece, earned or not, shows on the preview and
 * in a test battle; only earned ones are saved. Kept while a test battle plays, so the
 * editor opens again as it was.
 */
let trial: Card | null = null;

export type EditorOpts = {
  /** Plays a short battle with these picks on your side (only offered from the menu). */
  tryBattle?: (p: VodProfile) => void;
  /** Opening again after a test battle: keep what was being tried on. */
  keep?: boolean;
};

/** The card editor, from the menu: pick a picture emote and a background, saved as you go. */
export function openCardEditor(opts: EditorOpts = {}) {
  if (!opts.keep || !trial) trial = { ...card };
  const preview = h('aside', { className: 'vod-foe vod-me' });
  const status = h('p', { className: 'status small' });
  status.setAttribute('role', 'status');
  const putBack = h('button', { type: 'button', className: 'link', textContent: 'Put back what you have' });
  putBack.onclick = () => { trial = { ...card }; status.textContent = ''; draw(); mark(); };
  const desk = h('div', { className: 'desk-preview' });
  const draw = () => {
    fillCard(preview, profileWith(trial!));
    putBack.hidden = JSON.stringify(trial) === JSON.stringify(card);
    const tape = trial!.tape;
    const sample = h('div', { className: 'fig tape-sample' }, h('span', { className: 'pic' }, fitIcon(trial!.photo ?? 'YEE', null, 34, 44)),
      ...(tape !== 'none' ? [h('span', { className: `tape own-${tape}` })] : []));
    desk.replaceChildren(deskToys(trial!.toy), sample);
  };
  let saving = 0;
  const have = owned(progress);
  const cosmetic = (id: string) => COSMETIC_BY_ID.get(id)!;
  /** A locked piece is tried on and says how to get it; it isn't saved. */
  const locked = (id: string, next: Partial<Card>) => {
    if (have.has(id)) return false;
    const c = cosmetic(id);
    trial = { ...trial!, ...next };
    status.textContent = `Trying on ${unlockName(id)}, not yours yet: ${c.how}${c.exclusive ? ' Only for that.' : ''}`;
    draw();
    mark();
    return true;
  };
  const tag = (b: HTMLElement, id: string) => {
    const c = cosmetic(id);
    b.classList.add(`r-${c.rarity}`);
    if (!have.has(id)) { b.classList.add('locked'); b.title = `${b.title}: ${RARITY_NAMES[c.rarity]}. ${c.how}`; }
    else b.title = `${b.title} (${RARITY_NAMES[c.rarity]})`;
  };
  const pick = (next: Partial<Card>) => {
    card = { ...card, ...next };
    trial = { ...trial!, ...next };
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
    tag(b, `bg:${bg}`);
    b.onclick = () => { if (!locked(`bg:${bg}`, { bg })) pick({ bg }); };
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
    tag(b, `photo:${id}`);
    b.onclick = () => { if (!locked(`photo:${id}`, { photo: id })) pick({ photo: id }); };
    grid.append(b);
  }
  find.oninput = () => {
    const q = find.value.trim().toLowerCase();
    grid.querySelectorAll<HTMLElement>('.photo-pick').forEach((b) => { b.hidden = !!q && !(b.dataset.id ?? '').toLowerCase().includes(q); });
  };
  /** A row of named choices for one kind of piece (arena, entrance...). */
  type LookKind = 'arena' | 'entrance' | 'ko' | 'ink' | 'win' | 'toy' | 'tape';
  const rows: { kind: LookKind; el: HTMLElement }[] = [];
  const choices = (kind: LookKind, values: readonly string[]) => {
    const el = h('div', { className: `look-picks look-${kind}` });
    for (const v of values) {
      const name = LOOK_NAMES[kind]![v]!;
      const b = h('button', { type: 'button', className: 'look-pick', title: name }, h('i', { className: `chip ${kind}-${v}` }), name);
      b.dataset.v = v;
      tag(b, `${kind}:${v}`);
      b.onclick = () => { if (!locked(`${kind}:${v}`, { [kind]: v } as Partial<Card>)) pick({ [kind]: v } as Partial<Card>); };
      el.append(b);
    }
    rows.push({ kind, el });
    return el;
  };
  // Taunts: an emote in a speech bubble on your card in the lineup.
  const taunts = h('div', { className: 'photo-picks taunt-picks' });
  const noTaunt = h('button', { type: 'button', className: 'photo-pick team', textContent: 'None' });
  noTaunt.dataset.id = '';
  noTaunt.onclick = () => pick({ taunt: null });
  taunts.append(noTaunt);
  for (const e of TAUNTS) {
    const b = h('button', { type: 'button', className: 'photo-pick', title: e }, fitIcon(e, null, 34, 44));
    b.setAttribute('aria-label', e);
    b.dataset.id = e;
    tag(b, `taunt:${e}`);
    b.onclick = () => { if (!locked(`taunt:${e}`, { taunt: e })) pick({ taunt: e }); };
    taunts.append(b);
  }
  const mark = () => {
    const t = trial!;
    bgs.querySelectorAll<HTMLElement>('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bg === t.bg)));
    grid.querySelectorAll<HTMLElement>('.photo-pick').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.id || null) === t.photo)));
    taunts.querySelectorAll<HTMLElement>('.photo-pick').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.id || null) === t.taunt)));
    for (const r of rows) r.el.querySelectorAll<HTMLElement>('.look-pick').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === t[r.kind])));
  };
  // Three tabs: the card itself, your side of the battle, your desk in the shop.
  const pages = {
    card: h('div', { className: 'picks-page' }, h('h3', {}, 'Background'), bgs, h('h3', {}, 'Picture'), find, grid),
    battle: h('div', { className: 'picks-page' },
      h('h3', {}, 'Your half of the page'), choices('arena', ARENAS),
      h('h3', {}, 'How your emotes arrive'), choices('entrance', ENTRANCES),
      h('h3', {}, 'How they\u2019re knocked out'), choices('ko', KOS),
      h('h3', {}, 'Your ink'), choices('ink', INKS),
      h('h3', {}, 'Your win mark'), choices('win', WINS),
      h('h3', {}, 'Lineup taunt'), taunts),
    desk: h('div', { className: 'picks-page' },
      desk,
      h('h3', {}, 'Desk toy'), choices('toy', TOYS), h('p', { className: 'small' }, 'On the shop page, next to the pen. Try it.'),
      h('h3', {}, 'Tape on your line'), choices('tape', TAPES)),
  };
  const tabs = h('div', { className: 'card-tabs' });
  tabs.setAttribute('role', 'tablist');
  const show = (k: keyof typeof pages) => {
    for (const [name, page] of Object.entries(pages)) page.hidden = name !== k;
    tabs.querySelectorAll<HTMLElement>('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k)));
  };
  for (const [k, label] of [['card', 'Card'], ['battle', 'Battle'], ['desk', 'Desk']] as const) {
    const b = h('button', { type: 'button', textContent: label });
    b.setAttribute('role', 'tab');
    b.dataset.k = k;
    b.onclick = () => show(k);
    tabs.append(b);
  }

  const count = h('p', { className: 'small collected' }, `${have.size} of ${COSMETICS.length} collected. Nothing is sold: every piece is earned by playing, and the rarest only by placing first.`);
  // In the beta the pieces and how they're earned may still change, also for ones already earned.
  const beta = h('p', { className: 'small beta-note', textContent: 'The game is in beta: which pieces there are and how they\u2019re earned may still change, and that can include pieces already earned.' });
  const note = server
    ? 'Your destiny.gg profile, with the picture and background you pick. Players who meet your line see it, and your side of the battle.'
    : 'Signed out, the card stays in this browser and only you see it. Sign in to put your destiny.gg profile on it and show it to the players you meet.';
  // A short battle with what's being tried on, to see the battle pieces move.
  const tryBtn = h('button', { type: 'button', textContent: 'Watch a test battle' });
  tryBtn.title = 'A short battle with these picks on your side, earned or not';
  tryBtn.onclick = () => { d.close(); opts.tryBattle?.(profileWith(trial!)); };
  const d = paperDialog('Your card',
    h('div', { className: 'card-editor' },
      h('div', { className: 'preview' }, preview, ...(opts.tryBattle ? [tryBtn] : []), putBack, h('p', { className: 'small' }, note), count, beta, status),
      h('div', { className: 'picks' }, tabs,
        h('p', { className: 'small how-locked' }, 'Greyed pieces aren\u2019t yours yet: tap one to try it on and see how to earn it. A blue outline is rare, purple epic, gold legendary.'),
        pages.card, pages.battle, pages.desk)));
  d.classList.add('card-dialog');
  show('card');
  draw();
  mark();
}
