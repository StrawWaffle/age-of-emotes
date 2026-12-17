// The menu's paper dialogs: feedback and patch notes.
import { VOD_RULES } from '../sim/vod';
import { PATCHES } from './patch-notes';

const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const RELEASE = (import.meta.env.VITE_RELEASE as string | undefined) || 'dev';
const SEEN_KEY = 'aoe.patch-seen';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  e.append(...kids);
  return e;
}

/** A modal on paper; removed from the page when closed. */
function paperDialog(title: string, ...body: Node[]) {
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
    el('p', { className: 'small', textContent: 'Sent with the game\u2019s version and where you were in it, and your destiny.gg name if you\u2019re signed in.' }),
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
      if (!r.ok) throw new Error(body.error ?? 'The server said no.');
      form.replaceChildren(el('p', { textContent: 'Thanks, it\u2019s in.' }), el('div', { className: 'row' }, el('button', { type: 'button', className: 'primary', textContent: 'Close', onclick: () => d.close() })));
    } catch (err) {
      send.disabled = false;
      status.textContent = err instanceof TypeError ? 'Couldn\u2019t reach the server. Try again in a bit.' : (err as Error).message;
    }
  };
}

export function openPatchNotes() {
  try { localStorage.setItem(SEEN_KEY, String(VOD_RULES)); } catch { /* private mode */ }
  paperDialog('Patch notes', ...PATCHES.map((p) => el('section', {},
    el('h3', { textContent: `Rules ${p.rules} \u00b7 ${p.date}` }),
    el('ul', { className: 'notes' }, ...noteItems(p.notes)))));
}

/** Notes as list items. "Stronger:", "Weaker:" and "Items:" notes become a marked heading
 *  (one for a run of the same kind) with each sentence on its own line. */
function noteItems(notes: string[]) {
  const out: HTMLLIElement[] = [];
  let last = null as { label: string; list: HTMLUListElement } | null;
  for (const n of notes) {
    const m = /^(Stronger|Weaker|Items):\s*(.*)$/.exec(n);
    if (!m) { out.push(el('li', { textContent: n })); last = null; continue; }
    const label = m[1]!;
    if (last?.label !== label) {
      const kind = label.toLowerCase();
      const mark = kind === 'stronger' ? '\u25b2' : kind === 'weaker' ? '\u25bc' : '\u25c6';
      last = { label, list: el('ul') };
      out.push(el('li', { className: `change ${kind}` }, el('b', {}, el('span', { className: 'mark', ariaHidden: 'true' }, mark), ` ${label}`), last.list));
    }
    for (const l of m[2]!.split(/(?<=\.)\s+(?=[A-Z])/)) last.list.append(el('li', { textContent: l }));
  }
  return out;
}

/** Shows the notes once after a new patch. A first visit just remembers the current one. */
export function patchNotesIfNew() {
  let seen: number | null = null;
  try { seen = Number(localStorage.getItem(SEEN_KEY)) || null; } catch { return; }
  if (seen === null) { try { localStorage.setItem(SEEN_KEY, String(VOD_RULES)); } catch { /* private mode */ } return; }
  if (seen < VOD_RULES) openPatchNotes();
}
