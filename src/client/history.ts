// The History dialog: who you met in your runs, and who met your lines while you were away
// (GET /api/vod/history). Any battle on these rules can be watched again.
import { el, paperDialog } from './dialogs';
import { emoteIcon } from './hud';
import type { Replay } from './replay';
import { fetchBattle, fetchHistory, VodApiError, type HistoryRow } from './vod-online';

type Tab = 'mine' | 'theirs';

const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const OUTCOME = { win: 'Won', loss: 'Lost', draw: 'Draw' } as const;

export function openHistory(onWatch: (rep: Replay) => void) {
  let tab: Tab = 'mine';
  let data: Awaited<ReturnType<typeof fetchHistory>> | null = null;
  const tabs = el('div', { className: 'tabs' });
  tabs.setAttribute('role', 'tablist');
  const panel = el('div', { className: 'bd-panel' });
  panel.setAttribute('role', 'tabpanel');
  const d = paperDialog('History', tabs, panel);
  d.classList.add('boards', 'history');

  const tabBtn = (t: Tab, label: string) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => { tab = t; draw(); } });
    b.setAttribute('role', 'tab');
    return b;
  };
  const buttons = { mine: tabBtn('mine', 'You met'), theirs: tabBtn('theirs', 'Met your lines') };
  tabs.append(buttons.mine, buttons.theirs);

  const watch = async (r: HistoryRow, b: HTMLButtonElement) => {
    b.disabled = true;
    b.textContent = 'Loading\u2026';
    try {
      const rep = await fetchBattle(r.battle);
      d.close();
      onWatch(rep);
    } catch (e) {
      b.disabled = false;
      b.textContent = 'Watch';
      b.title = e instanceof VodApiError ? e.message : 'Could not load that battle.';
    }
  };

  const row = (r: HistoryRow, rules: number) => {
    const name = r.vs.url
      ? el('a', { href: r.vs.url, target: '_blank', rel: 'noopener', textContent: r.vs.name })
      : el('span', { textContent: r.vs.name });
    const old = r.rules !== rules;
    const b = el('button', { type: 'button', textContent: 'Watch', disabled: old });
    b.title = old ? 'Played before a balance patch, so it would not play out the same any more.' : 'Watch this battle again';
    b.onclick = () => void watch(r, b);
    const li = el('li', { className: `meet ${r.outcome}` },
      el('span', { className: 'at small', textContent: when(r.at) }),
      el('span', { className: 'n', textContent: String(r.round) }),
      el('span', { className: 'team' }, emoteIcon(r.vs.photo, null, 22)),
      el('span', { className: 'who' }, name, r.vs.cpu ? el('small', { textContent: ' (CPU)' }) : '', r.daily ? el('small', { textContent: ' (daily)' }) : '',
        el('small', { className: 'run', textContent: r.vs.runName })),
      el('span', { className: 'out', textContent: OUTCOME[r.outcome] }),
      b);
    li.setAttribute('aria-label', `${when(r.at)}, round ${r.round}: ${OUTCOME[r.outcome]} against ${r.vs.name}${r.vs.cpu ? ' (CPU)' : ''}, ${r.vs.runName}`);
    return li;
  };

  const heads = () => {
    const li = el('li', { className: 'heads' }, el('span', { textContent: 'When' }), el('span', { textContent: 'Round' }), el('span'),
      el('span', { textContent: tab === 'mine' ? 'Against' : 'Played by' }), el('span', { textContent: 'You' }), el('span'));
    li.setAttribute('aria-hidden', 'true');
    return li;
  };

  const draw = () => {
    for (const [t, b] of Object.entries(buttons)) { b.setAttribute('aria-selected', String(t === tab)); b.classList.toggle('on', t === tab); }
    if (!data) return;
    const rows = data[tab];
    const note = tab === 'mine'
      ? 'Your last 50 battles, online. Players\u2019 lines are what they had at that round.'
      : 'Other players who met one of your lines in their runs, and how your line did. Your lines keep fighting while you\u2019re away.';
    panel.replaceChildren(el('p', { className: 'small', textContent: note }),
      rows.length
        ? el('ol', { className: 'board meets' }, heads(), ...rows.map((r) => row(r, data!.rules)))
        : el('p', { textContent: tab === 'mine' ? 'No online battles yet.' : 'Nobody has met your lines yet.' }));
  };

  draw();
  panel.replaceChildren(el('p', { className: 'small', textContent: 'Loading\u2026' }));
  fetchHistory().then((h) => { data = h; draw(); }, (e: unknown) => {
    panel.replaceChildren(el('p', { textContent: e instanceof VodApiError ? e.message : 'Couldn\u2019t load your history.' }));
  });
  return d;
}
