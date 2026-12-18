// The menu's paper dialogs: feedback and patch notes (the boards are in boards.ts).
import { VOD_RULES } from '../sim/vod';
import { PATCHES, type Change, type ChangeKind, type Patch } from './patch-notes';
import { emoteIcon } from './hud';
import { numbered } from './numbers';
import { sprite } from './sprites';

const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const RELEASE = (import.meta.env.VITE_RELEASE as string | undefined) || 'dev';
const SEEN_KEY = 'aoe.patch-seen';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  e.append(...kids);
  return e;
}

/** A modal on paper; removed from the page when closed. */
export function paperDialog(title: string, ...body: Node[]) {
  const close = el('button', { type: 'button', className: 'close', textContent: '\u00d7', ariaLabel: 'Close' });
  const d = el('dialog', { className: 'paper-dialog' }, el('h2', { textContent: title }), close, ...body);
  close.onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  // A click on the backdrop closes it too.
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}

export type FeedbackContext = { screen: 'menu' | 'vod'; round: number | null; online: boolean };

/** Bug reports and emote ideas, sent to the game's server (server/feedback.ts). */
export function openFeedback(ctx: FeedbackContext) {
  const kinds = [['bug', 'Something broke'], ['emote', 'An emote idea'], ['other', 'Something else']] as const;
  const radios = el('div', { className: 'kinds' });
  kinds.forEach(([v, label], i) => radios.append(el('label', {}, el('input', { type: 'radio', name: 'kind', value: v, checked: i === 0 }), ` ${label}`)));
  const text = el('textarea', { name: 'text', rows: 5, maxLength: 1500, required: true, minLength: 3, placeholder: 'What happened, or which emote and what it could do' });
  const status = el('p', { className: 'status' });
  status.setAttribute('role', 'status');
  const send = el('button', { type: 'submit', className: 'primary', textContent: 'Send' });
  const form = el('form', {}, radios, text,
    el('p', { className: 'small', textContent: 'Along with your message, the game sends its version, where you were in it, and your destiny.gg name if you\u2019re signed in.' }),
    el('div', { className: 'row' }, send), status);
  const d = paperDialog('Feedback', form);
  text.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const kind = (form.querySelector('input[name=kind]:checked') as HTMLInputElement).value;
    send.disabled = true;
    status.textContent = 'Sending\u2026';
    try {
      const r = await fetch(`${API}/api/feedback`, {
        method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, text: text.value, context: { release: RELEASE.slice(0, 60), rules: VOD_RULES, ...ctx, phone: matchMedia('(pointer: coarse)').matches } }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(body.error ?? 'The server refused it.');
      form.replaceChildren(el('p', { textContent: 'Thanks, it\u2019s in.' }), el('div', { className: 'row' }, el('button', { type: 'button', className: 'primary', textContent: 'Close', onclick: () => d.close() })));
    } catch (err) {
      send.disabled = false;
      status.textContent = err instanceof TypeError ? 'Couldn\u2019t reach the server. Try again in a bit.' : (err as Error).message;
    }
  };
}

const MARKS: Record<ChangeKind, { mark: string; label: string }> = {
  fix: { mark: '\u2713', label: 'Fix' },
  up: { mark: '\u25b2', label: 'Stronger' },
  down: { mark: '\u25bc', label: 'Weaker' },
  new: { mark: '\u2605', label: 'New' },
  note: { mark: '\u2022', label: '' },
};

/** One change: the emote's picture, a mark, and what changed, with numbers in the number font. */
function changeRow(c: Change) {
  const pic = el('span', { className: 'pic' });
  if (c.who && sprite(c.who)) pic.append(emoteIcon(c.who, null, 30));
  const m = MARKS[c.kind];
  const text = el('span', { className: 'text' });
  const label = c.label ?? c.who;
  if (label) text.append(el('b', { textContent: label }), ': ');
  text.append(...numbered(c.text));
  const mark = el('span', { className: 'mark', textContent: m.mark, title: m.label });
  mark.setAttribute('aria-label', m.label);
  return el('li', { className: `row ${c.kind}` }, pic, mark, text);
}

/** Balance changes (stronger, weaker) first, the rest in the order they were written. */
function patchBody(p: Patch) {
  const balance = (c: Change) => (c.kind === 'up' || c.kind === 'down' ? 0 : 1);
  return el('ul', { className: 'changes' }, ...[...p.changes].sort((a, b) => balance(a) - balance(b)).map(changeRow));
}

/** What the marks mean, once, above the patches. */
function marksLegend() {
  const kinds: ChangeKind[] = ['up', 'down', 'new', 'fix'];
  return el('p', { className: 'legend' }, ...kinds.map((k) => el('span', {},
    el('span', { className: `mark ${k}`, textContent: MARKS[k].mark, ariaHidden: 'true' }), ` ${MARKS[k].label}`)));
}

export function openPatchNotes() {
  let seen = 0;
  try { seen = Number(localStorage.getItem(SEEN_KEY)) || 0; localStorage.setItem(SEEN_KEY, String(VOD_RULES)); } catch { /* private mode */ }
  // The newest patch open; older ones folded, except those new to this player.
  const parts = PATCHES.map((p, i) => {
    const fresh = seen > 0 && p.rules > seen;
    const head = el('span', { className: 'head' },
      el('span', { className: 'rules', textContent: `Rules ${p.rules}` }),
      el('span', { className: 'title', textContent: p.title }),
      ...(fresh ? [el('span', { className: 'fresh', textContent: 'new' })] : []),
      el('span', { className: 'date', textContent: p.date.replace(/ \d{4}$/, '') }));
    if (i === 0) return el('section', { className: 'patch latest' }, head, patchBody(p));
    const d = el('details', { className: 'patch', open: fresh }, el('summary', {}, head));
    d.append(patchBody(p));
    return d;
  });
  paperDialog('Patch notes', marksLegend(), ...parts).classList.add('patch-notes');
}

/** Shows the notes once after a new patch. A first visit just remembers the current one. */
export function patchNotesIfNew() {
  let seen: number | null = null;
  try { seen = Number(localStorage.getItem(SEEN_KEY)) || null; } catch { return; }
  if (seen === null) { try { localStorage.setItem(SEEN_KEY, String(VOD_RULES)); } catch { /* private mode */ } return; }
  if (seen < VOD_RULES) openPatchNotes();
}
