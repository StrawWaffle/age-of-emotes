/**
 * Dev tool: for every picture an emote has had (holiday versions, redraws in later
 * eras), say whether it's the same emote (a variant) or an emote of its own (a
 * separate unit in the era it was uploaded, with its own yee/pepe team). Data from
 * scripts/versions_catalog.py; saves through the dev server (vite.config.ts) into
 * content/emote-versions.json.
 */
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-800.css';
import './style.css';
import catalog from '../../content/emote-versions.catalog.json';
import saved from '../../content/emote-versions.json';

type Verdict = 'same' | 'own' | 'skip';
type Team = 'yee' | 'pepe' | 'neither';
type Pic = { img: string; theme: string; up: string; era: number; dist: number };
type Emote = { emote: string; inGame: boolean; ref: string; team: Team; pictures: Pic[] };
type Pick = { verdict?: Verdict; team?: Team; note?: string };

const ERA = ['Ancient', 'Igor', 'cyver', 'PRSEK'];
/** Below this the picture is close enough to the reference to suggest "same". */
const LIKELY_SAME = 0.12;

const emotes = (catalog as { emotes: Emote[] }).emotes;
const notesByName = (catalog as { versionNotes: Record<string, string> }).versionNotes;
const picks: Record<string, Pick> = { ...(saved as Record<string, Pick>) };
const list = document.getElementById('list')!;
const all = document.getElementById('all') as HTMLInputElement;
const onlyOpen = document.getElementById('only-open') as HTMLInputElement;
const count = document.getElementById('count')!;
const savedEl = document.getElementById('saved')!;
/** Pictures in screen order, for the keys. */
let order: { e: Emote; p: Pic }[] = [];
let focus = 0;
let editing: string | null = null;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    savedEl.textContent = 'Saving…';
    try {
      const r = await fetch('/__dev/versions', { method: 'POST', body: JSON.stringify(picks) });
      savedEl.textContent = r.ok ? 'Saved.' : 'Save failed (is this the dev server?)';
    } catch {
      savedEl.textContent = 'Save failed (is this the dev server?)';
    }
  }, 250);
}

const others = (e: Emote) => e.pictures.filter((p) => p.img !== e.ref);
const open = (e: Emote) => others(e).some((p) => !picks[p.img]?.verdict);
const suggestion = (p: Pic): Verdict => (p.dist < LIKELY_SAME ? 'same' : 'own');

function rows() {
  return emotes.filter((e) => (all.checked || e.inGame) && others(e).length > 0 && (!onlyOpen.checked || open(e) || e.pictures.some((p) => p.img === editing)));
}

function set(p: Pic, change: Pick) {
  picks[p.img] = { ...picks[p.img], ...change };
  save();
}

function build() {
  const shown = rows();
  const scope = emotes.filter((e) => (all.checked || e.inGame) && others(e).length > 0);
  const pics = scope.flatMap(others);
  count.textContent = `${pics.filter((p) => picks[p.img]?.verdict).length} of ${pics.length} pictures sorted, ${scope.length} emotes`;
  order = [];
  list.replaceChildren(...shown.map((e) => {
    const ref = e.pictures.find((p) => p.img === e.ref)!;
    const cards = [ref, ...others(e)].map((p) => card(e, p, p === ref));
    const note = notesByName[e.emote];
    return h('section', { className: 'versions-row' },
      h('div', { className: 'versions-name' }, h('b', {}, e.emote), h('span', { className: 'muted' }, `${e.team}${e.inGame ? ' · in game' : ''}`), ...(note ? [h('span', { className: 'versions-hint' }, note)] : [])),
      h('div', { className: 'versions-cards' }, ...cards));
  }));
  focus = Math.min(focus, Math.max(0, order.length - 1));
  mark();
}

function card(e: Emote, p: Pic, isRef: boolean) {
  const pick = picks[p.img] ?? {};
  const img = h('img', { src: `/__dev/versions-img/${p.img}.png`, alt: `${e.emote}, ${p.theme} picture from ${p.up}`, loading: 'lazy' });
  const label = h('span', { className: 'muted' }, `${p.theme} · ${p.up.slice(0, 7)} · ${ERA[p.era]}`);
  if (isRef) return h('figure', { className: 'versions-card ref' }, img, label, h('span', { className: 'muted' }, 'the game uses this'));
  const i = order.length;
  order.push({ e, p });
  const guess = suggestion(p);
  const btn = (v: Verdict, text: string, key: string) => {
    const b = h('button', { type: 'button', className: pick.verdict === v ? 'primary' : !pick.verdict && guess === v ? 'guess' : '', title: `${text} (${key})` }, text);
    b.onclick = () => { focus = i; decide(v); };
    return b;
  };
  const teamSel = document.createElement('select');
  teamSel.title = 'Yee, pepe or neither, for this picture';
  for (const t of ['yee', 'pepe', 'neither'] as Team[]) {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = t;
    o.selected = (pick.team ?? e.team) === t;
    teamSel.append(o);
  }
  teamSel.onchange = () => { set(p, { team: teamSel.value as Team }); };
  teamSel.onclick = (ev) => ev.stopPropagation();
  const kids: (Node | string)[] = [img, label, h('div', { className: 'versions-btns' }, btn('same', 'Same', 'S'), btn('own', 'Own', 'O'), btn('skip', 'Skip', 'X')), teamSel];
  if (editing === p.img) kids.push(noteBox(p));
  else if (pick.note) kids.push(h('p', { className: 'facing-note' }, pick.note));
  const fig = h('figure', { className: `versions-card${pick.verdict ? ` v-${pick.verdict}` : ''}` }, ...kids);
  fig.title = `Looks ${Math.round((1 - p.dist) * 100)}% like the reference (a rough guess)`;
  fig.onclick = () => { focus = i; mark(); };
  return fig;
}

function noteBox(p: Pic) {
  const box = document.createElement('textarea');
  box.className = 'facing-note-input';
  box.rows = 2;
  box.value = picks[p.img]?.note ?? '';
  box.onclick = (e) => e.stopPropagation();
  box.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { editing = null; build(); }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      set(p, { note: box.value.trim() || undefined });
      editing = null;
      build();
    }
  };
  return box;
}

/** Records a verdict on the focused picture and moves to the next unsorted one. */
function decide(v: Verdict) {
  const cur = order[focus];
  if (!cur) return;
  set(cur.p, { verdict: v });
  const next = order.findIndex((o, i) => i > focus && !picks[o.p.img]?.verdict);
  const img = next >= 0 ? order[next]!.p.img : null;
  build();
  if (img) focus = Math.max(0, order.findIndex((o) => o.p.img === img));
  mark();
}

function mark() {
  const cards = list.querySelectorAll('.versions-card:not(.ref)');
  cards.forEach((c, i) => c.classList.toggle('focus', i === focus));
  cards[focus]?.scrollIntoView({ block: 'nearest' });
}

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
  const cur = order[focus];
  const k = e.key.toLowerCase();
  if (e.key === 'ArrowRight') { focus = Math.min(order.length - 1, focus + 1); mark(); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { focus = Math.max(0, focus - 1); mark(); e.preventDefault(); }
  else if (!cur) return;
  else if (k === 's') decide('same');
  else if (k === 'o') decide('own');
  else if (k === 'x') decide('skip');
  else if (e.key === 'Enter') { e.preventDefault(); decide(picks[cur.p.img]?.verdict ?? suggestion(cur.p)); }
  else if (k === 'y' || k === 'p' || k === 'n') { set(cur.p, { team: k === 'y' ? 'yee' : k === 'p' ? 'pepe' : 'neither' }); build(); }
  else if (k === 'e') { e.preventDefault(); editing = cur.p.img; build(); list.querySelector<HTMLTextAreaElement>('.facing-note-input')?.focus(); }
});
all.onchange = () => { focus = 0; build(); };
onlyOpen.onchange = () => { focus = 0; build(); };

build();
