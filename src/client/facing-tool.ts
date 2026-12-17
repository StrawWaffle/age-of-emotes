/**
 * Dev tool: sort which way each emote faces. Shows the picture as is, then how the
 * game would draw it on each side with the current pick. Saves through the dev
 * server into src/client/facing.json (see vite.config.ts). Instead of a pick, an
 * emote can get a note (content/facing-notes.json), for ones that need something else.
 */
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-800.css';
import './style.css';
import data from './sprites.generated.json';
import { FACING, type Facing } from './facing';
import { frameX, sprite } from './sprites';
import savedNotes from '../../content/facing-notes.json';

const picks: Record<string, Facing> = { ...FACING };
const notes: Record<string, string> = { ...(savedNotes as Record<string, string>) };
/** The emote whose note is being written, if any. */
let editing: string | null = null;
const emotes = Object.keys(data).sort((a, b) => a.localeCompare(b));
const list = document.getElementById('list')!;
const onlyOpen = document.getElementById('only-open') as HTMLInputElement;
const count = document.getElementById('count')!;
const saved = document.getElementById('saved')!;
const canvases: { emote: string; c: HTMLCanvasElement; side: 'raw' | 'left' | 'right' }[] = [];
let focus = 0;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

async function save() {
  saved.textContent = 'Saving…';
  try {
    const r = await fetch('/__dev/facing', { method: 'POST', body: JSON.stringify({ facing: picks, notes }) });
    saved.textContent = r.ok ? `Saved ${Object.keys(picks).length} picks, ${Object.keys(notes).length} notes.` : 'Save failed (is this the dev server?)';
  } catch {
    saved.textContent = 'Save failed (is this the dev server?)';
  }
}

function shown() {
  return emotes.filter((e) => !onlyOpen.checked || !(picks[e] || notes[e]) || e === editing);
}

function set(emote: string, f: Facing) {
  picks[emote] = f;
  void save();
  const rows = shown();
  if (onlyOpen.checked) {
    build();
    focus = Math.min(focus, rows.length - 1);
  } else {
    focus = Math.min(emotes.indexOf(emote) + 1, emotes.length - 1);
    build();
  }
}

function build() {
  canvases.length = 0;
  const rows = shown();
  count.textContent = `${emotes.filter((e) => picks[e] || notes[e]).length} of ${emotes.length} sorted or noted`;
  list.replaceChildren(...rows.map((emote, i) => {
    const cv = (side: 'raw' | 'left' | 'right', label: string) => {
      const c = h('canvas', { width: 120, height: 72 });
      canvases.push({ emote, c, side });
      return h('figure', {}, c, h('figcaption', { className: 'muted' }, label));
    };
    const btn = (f: Facing, label: string, key: string) => {
      const b = h('button', { type: 'button', className: picks[emote] === f ? 'primary' : '' }, label, h('kbd', {}, key));
      b.onclick = () => { focus = i; set(emote, f); };
      return b;
    };
    const noteBtn = h('button', { type: 'button', className: notes[emote] ? 'primary' : '' }, notes[emote] ? 'Edit note' : 'Note', h('kbd', {}, 'E'));
    noteBtn.onclick = (e) => { e.stopPropagation(); focus = i; startNote(emote); };
    const btns = h('div', { className: 'facing-btns' }, btn('left', 'Faces left', '←'), btn('right', 'Faces right', '→'), btn('none', 'Never flip', 'N'), noteBtn);
    if (editing === emote) btns.append(noteInput(emote));
    else if (notes[emote]) btns.append(Object.assign(document.createElement('p'), { className: 'facing-note', textContent: notes[emote]! }));
    const row = h('section', { className: `facing-row${i === focus ? ' focus' : ''}` },
      h('b', { className: 'name' }, emote),
      cv('raw', 'The picture'),
      btns,
      cv('left', 'Your side (walks →)'),
      cv('right', 'Their side (walks ←)'),
    );
    row.onclick = () => { focus = i; mark(); };
    return row;
  }));
  mark();
}

function startNote(emote: string) {
  editing = emote;
  build();
  list.querySelector<HTMLTextAreaElement>('.facing-note-input')?.focus();
}

/** A note box: Enter saves and moves on, Shift+Enter is a new line, Escape cancels. An empty note removes it. */
function noteInput(emote: string) {
  const box = document.createElement('textarea');
  box.className = 'facing-note-input';
  box.rows = 2;
  box.value = notes[emote] ?? '';
  box.placeholder = 'What should happen with this one?';
  box.onclick = (e) => e.stopPropagation();
  box.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { editing = null; build(); }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = box.value.trim();
      if (text) notes[emote] = text; else delete notes[emote];
      editing = null;
      void save();
      if (!onlyOpen.checked) focus = Math.min(emotes.indexOf(emote) + 1, emotes.length - 1);
      build();
    }
  };
  return box;
}

function mark() {
  [...list.children].forEach((r, i) => r.classList.toggle('focus', i === focus));
  list.children[focus]?.scrollIntoView({ block: 'nearest' });
}

window.addEventListener('keydown', (e) => {
  const rows = shown();
  const emote = rows[focus];
  if (e.key === 'ArrowDown' || e.key === 'j') { focus = Math.min(rows.length - 1, focus + 1); mark(); e.preventDefault(); }
  else if (e.key === 'ArrowUp' || e.key === 'k') { focus = Math.max(0, focus - 1); mark(); e.preventDefault(); }
  else if (!emote) return;
  else if (e.key === 'ArrowLeft') { set(emote, 'left'); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { set(emote, 'right'); e.preventDefault(); }
  else if (e.key === 'n' || e.key === 'N') set(emote, 'none');
  else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); startNote(emote); }
});
onlyOpen.onchange = () => { focus = 0; build(); };

function paint(now: number) {
  requestAnimationFrame(paint);
  for (const { emote, c, side } of canvases) {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    const s = sprite(emote);
    if (!s?.ready) continue;
    let hh = 64;
    let ww = hh * s.frameW / s.h;
    if (ww > 116) { ww = 116; hh = ww * s.h / s.frameW; }
    // The game's pick for each side: yours wants to face right, theirs left.
    const mirror = side === 'raw' ? false : side === 'left' ? mirrorFor2(emote, false) : mirrorFor2(emote, true);
    g.save();
    g.translate(c.width / 2, c.height - 4);
    if (mirror) g.scale(-1, 1);
    g.drawImage(s.img, frameX(s, now), 0, s.frameW, s.h, -ww / 2, -hh, ww, hh);
    g.restore();
  }
}

/** mirrorFor over the picks being made here, not the ones loaded with the page. */
function mirrorFor2(emote: string, towardLeft: boolean) {
  const f = picks[emote] ?? 'right';
  if (f === 'none') return false;
  return f === 'left' ? !towardLeft : towardLeft;
}

build();
requestAnimationFrame(paint);
