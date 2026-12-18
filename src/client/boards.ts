// The Boards dialog: today's daily challenge and this season's online runs
// (server/boards.ts), with the YEE vs PEPE tally and the "Hide me from boards" switch.
import { nextDailyAt } from '../sim/daily';
import { VOD_LIVES } from '../sim/vod';
import { el, paperDialog } from './dialogs';
import { emoteIcon } from './hud';
import { dailyBoard, hideFromBoards, seasonBoard, VodApiError, type BoardRow, type DailyBoard, type SeasonBoard } from './vod-online';

export type BoardsTab = 'daily' | 'season';
/** A signed-out daily run's record, shown under the board since it isn't on it. */
export type OfflineDaily = { wins: number; lives: number; round: number; over: boolean };

/** The server's clock as this browser last heard it, so the daily's countdown doesn't trust the device's own. */
let skew = 0;
export function syncClock(serverNow: number) { skew = serverNow - Date.now(); }
export const serverNow = () => Date.now() + skew;

/** "Thu 17 Dec" for a YYYY-MM-DD day (the date itself, whatever the time zone). */
export function dayLabel(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Time to the next midnight US Eastern, when a new daily opens: "3 h 12 min", or "40 min". */
export function untilNextDaily(now = serverNow()) {
  const left = nextDailyAt(now) - now;
  const h = Math.floor(left / 3_600_000);
  const m = Math.max(1, Math.ceil((left % 3_600_000) / 60_000));
  return h >= 1 ? `${h} h ${m === 60 ? 59 : m} min` : `${m} min`;
}

const teamIcon = (t: BoardRow['team']) => (t ? emoteIcon(t === 'yee' ? 'YEE' : 'PEPE', null, 22) : el('span'));

/** One place: rank, team, name, then the record in the number font. */
function row(r: BoardRow, daily: boolean) {
  const lost = VOD_LIVES - r.lives;
  const cells = daily
    ? [el('span', { className: 'n', textContent: String(r.wins) }), el('span', { className: 'n', textContent: String(r.lives) }), el('span', { className: 'n', textContent: String(r.rounds) })]
    : [el('span', { className: 'n', textContent: String(r.wins) }), el('span', { className: 'n', textContent: String(lost) })];
  const li = el('li', { className: `place${r.you ? ' you' : ''}` },
    el('span', { className: 'rank', textContent: String(r.rank) }),
    el('span', { className: 'team' }, teamIcon(r.team)),
    el('span', { className: 'who', textContent: r.name }, ...(r.you ? [el('small', { textContent: ' (you)' })] : [])),
    ...cells);
  li.setAttribute('aria-label', daily
    ? `${r.rank}. ${r.name}: ${r.wins} wins, ${r.lives} lives left, ${r.rounds} rounds`
    : `${r.rank}. ${r.name}: ${r.wins} wins, ${lost} losses`);
  return li;
}

function heads(daily: boolean) {
  const li = el('li', { className: 'heads' }, el('span', { textContent: '#' }), el('span'), el('span', { textContent: 'Name' }),
    ...(daily ? ['Wins', 'Lives', 'Rounds'] : ['Wins', 'Losses']).map((t) => el('span', { textContent: t })));
  li.setAttribute('aria-hidden', 'true');
  return li;
}

/** The list, cut at the top 50, with your own place under a gap when you're lower. */
function list(rows: BoardRow[], mine: BoardRow | null, daily: boolean, cls = '') {
  const ol = el('ol', { className: `board ${daily ? 'daily' : 'season'} ${cls}` }, heads(daily), ...rows.map((r) => row(r, daily)));
  if (mine && !rows.some((r) => r.you)) ol.append(el('li', { className: 'gap', textContent: '\u22ef' }), row(mine, daily));
  return ol;
}

function dailyPanel(b: DailyBoard, offline: OfflineDaily | null) {
  const out: Node[] = [el('p', { className: 'small', textContent: `${dayLabel(b.day)}. Same shops and CPU squads for everyone. Finished runs rank by wins, then lives left, then fewest rounds. A new daily in ${untilNextDaily()}.` })];
  out.push(b.top.length ? list(b.top, b.mine, true) : el('p', { textContent: 'Nobody has finished today\u2019s daily yet.' }));
  if (offline) {
    out.push(el('p', { className: 'small', textContent: offline.over
      ? `Your signed-out run: ${offline.wins} wins, ${offline.lives} lives left. It\u2019s not on the board.`
      : `Your signed-out run is at round ${offline.round}. Signed-out runs don\u2019t go on the board.` }));
  }
  return out;
}

function seasonPanel(b: SeasonBoard) {
  const out: Node[] = [el('p', { className: 'small', textContent: `Rules ${b.rules}. The season lasts until the next balance patch. Shows each player's best online run. Dailies don't count.` })];
  const total = b.war.yee + b.war.pepe;
  const share = total ? b.war.yee / total : 0.5;
  const track = el('span', { className: 'track' }, el('span', { className: 'yee' }));
  (track.firstChild as HTMLElement).style.width = `${share * 100}%`;
  const war = el('div', { className: 'tally' },
    el('span', { className: 'side' }, emoteIcon('YEE', null, 26), el('b', { className: 'n', textContent: total ? b.war.yee.toLocaleString() : '0' })),
    track,
    el('span', { className: 'side' }, el('b', { className: 'n', textContent: total ? b.war.pepe.toLocaleString() : '0' }), emoteIcon('PEPE', null, 26)));
  war.setAttribute('aria-label', `Rounds won this season: YEE ${b.war.yee}, PEPE ${b.war.pepe}`);
  out.push(el('h3', { textContent: 'YEE vs PEPE' }), war,
    el('p', { className: 'small', textContent: total ? `Rounds won this season by each team\u2019s players. ${b.war.yee === b.war.pepe ? 'Dead even.' : `${b.war.yee > b.war.pepe ? 'YEE' : 'PEPE'} leads.`}` : 'No rounds won by a team yet this season.' }));
  const won = b.top.filter((r) => r.wins >= b.wins);
  const rest = b.top.filter((r) => r.wins < b.wins);
  const mineLow = b.mine && !b.top.some((r) => r.you) ? b.mine : null;
  if (!b.top.length) out.push(el('p', { textContent: 'No online runs yet this season.' }));
  if (won.length) out.push(el('h3', { textContent: `${b.wins} wins: fewest losses first` }), list(won, null, false));
  if (rest.length || mineLow) out.push(el('h3', { textContent: won.length ? 'Best records' : 'Best records: most wins, then fewest losses' }), list(rest, mineLow, false));
  return out;
}

/** The Boards dialog. Readable signed out; signed in, the hide switch is at the bottom. */
export function openBoards(opts: { tab?: BoardsTab; signedIn: boolean; offline?: OfflineDaily | null; day?: string }) {
  let tab: BoardsTab = opts.tab ?? 'daily';
  const tabs = el('div', { className: 'tabs' });
  tabs.setAttribute('role', 'tablist');
  const panel = el('div', { className: 'bd-panel' });
  panel.setAttribute('role', 'tabpanel');
  const foot = el('div', { className: 'foot' });
  const d = paperDialog('Boards', tabs, panel, foot);
  d.classList.add('boards');

  const tabBtn = (t: BoardsTab, label: string) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => { tab = t; void show(); } });
    b.setAttribute('role', 'tab');
    return b;
  };
  const buttons = { daily: tabBtn('daily', 'Today\u2019s daily'), season: tabBtn('season', 'This season') };
  tabs.append(buttons.daily, buttons.season);

  let hidden: boolean | null = null;
  const show = async () => {
    for (const [t, b] of Object.entries(buttons)) { b.setAttribute('aria-selected', String(t === tab)); b.classList.toggle('on', t === tab); }
    panel.replaceChildren(el('p', { className: 'small', textContent: 'Loading\u2026' }));
    const want = tab;
    try {
      const board = want === 'daily' ? await dailyBoard(opts.day) : await seasonBoard();
      if (want !== tab) return;
      // Either board says whether you're hidden.
      hidden = board.hidden;
      panel.replaceChildren(...('day' in board ? dailyPanel(board, opts.offline ?? null) : seasonPanel(board)));
    } catch (e) {
      if (want !== tab) return;
      panel.replaceChildren(el('p', { textContent: e instanceof VodApiError ? e.message : 'Couldn\u2019t load the board.' }));
    }
    drawFoot();
  };

  const drawFoot = () => {
    if (!opts.signedIn) {
      foot.replaceChildren(el('p', { className: 'small', textContent: 'Sign in with destiny.gg to get on the boards. Your name is shown unless you choose to hide it.' }));
      return;
    }
    if (hidden === null) return;
    const box = el('input', { type: 'checkbox', checked: hidden });
    const status = el('span', { className: 'small' });
    box.onchange = async () => {
      box.disabled = true;
      try {
        hidden = (await hideFromBoards(box.checked)).hidden;
        void show();
      } catch (e) {
        box.checked = !box.checked;
        status.textContent = e instanceof Error ? e.message : 'That didn\u2019t work.';
      } finally {
        box.disabled = false;
      }
    };
    foot.replaceChildren(
      el('label', { className: 'hide' }, box, ' Hide me from boards'),
      el('p', { className: 'small', textContent: hidden
        ? 'You\u2019re hidden. Other players don\u2019t see you on any board, but you still see your own place.'
        : 'Boards show your destiny.gg name and team to everyone.' }),
      status);
  };

  void show();
  return d;
}
