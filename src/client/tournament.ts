// The tournament on the menu (server/tournament.ts): the lobby count, Join and Leave, a link
// to share, and the standings window. While you're in the lobby the page asks every few
// seconds, which also keeps your place; when it starts you're taken to the first shop (or
// shown a banner if you're in a run).
import { MAX_ROUNDS, TOURNAMENT_SIZE } from '../sim/tournament';
import { audio } from './audio';
import { el, paperDialog } from './dialogs';
import { emoteIcon } from './hud';
import { joinTournament, leaveTournament, tournamentState, VodApiError, type TourMine, type TourStanding, type TourView } from './vod-online';

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** The standings: still in first (most lives), then places from the top. */
export function openStandings(list: TourStanding[], round: number, done: boolean) {
  const ol = el('ol', { className: 'board tour' });
  const left = list.filter((s) => s.out === null && s.place === null).length;
  for (const s of list) {
    const status = s.place !== null ? ordinal(s.place) : s.ready ? 'Ready' : 'Shopping';
    const li = el('li', { className: `${s.you ? 'you' : ''}${s.out !== null ? ' out' : ''}` },
      el('span', { className: 'rank', textContent: s.place !== null ? String(s.place) : '' }),
      el('span', { className: 'team' }, emoteIcon(s.photo, null, 22)),
      el('span', { className: 'who', textContent: s.name }, ...(s.you ? [el('small', { textContent: ' (you)' })] : [])),
      el('span', { className: 'n', textContent: s.out !== null ? `out r${s.out}` : `${s.lives} \u2665` }),
      el('span', { className: 'n', textContent: `${s.wins} W` }),
      el('span', { className: 'st small', textContent: status }));
    li.setAttribute('aria-label', `${s.name}: ${s.out !== null ? `out in round ${s.out}, ${ordinal(s.place ?? 0)}` : `${s.lives} lives, ${s.wins} wins, ${status}`}`);
    ol.append(li);
  }
  const note = done ? 'The tournament is over.' : `${left} still in, shopping for round ${round}. Each round everyone left meets another player left, and a loss costs a life. After round ${MAX_ROUNDS}, most lives wins.`;
  const d = paperDialog('Standings', el('p', { className: 'small', textContent: note }), ol);
  d.classList.add('boards', 'standings');
  return d;
}

type Hooks = {
  signedIn: () => boolean;
  /** Whether the menu is showing (else a run or a battle is). */
  onMenu: () => boolean;
  /** Whether the tournament's own screen is up (it asks for itself then). */
  playing: () => boolean;
  /** Opens the tournament's screen. */
  open: (mine: TourMine, now: number) => void;
};

/** The menu card. Call `refresh` after signing in. */
export function tournamentCard(hooks: Hooks) {
  const status = document.getElementById('tour-status')!;
  const join = document.getElementById('tour-join') as HTMLButtonElement;
  const share = document.getElementById('tour-share') as HTMLButtonElement;
  const banner = document.getElementById('tour-banner')!;
  let view: TourView | null = null;
  let timer = 0;
  /** The tournament whose start this page has already acted on. */
  let opened: string | null = null;
  const titleWas = document.title;

  const draw = () => {
    const v = view;
    join.hidden = false;
    if (!hooks.signedIn()) {
      status.textContent = v?.lobby.count ? `${v.lobby.count} of ${v.lobby.size} signed up. Sign in with destiny.gg to join.` : `Sign in with destiny.gg to join. It starts when ${TOURNAMENT_SIZE} have signed up.`;
      join.hidden = true;
      return;
    }
    const m = v?.mine;
    if (m && m.state === 'running' && m.out === null) {
      status.textContent = `You\u2019re in round ${m.round}, with ${m.standings.filter((s) => s.out === null).length} players left.`;
      join.textContent = 'Back to the tournament';
      join.onclick = () => hooks.open(m, v!.now);
      return;
    }
    const lobby = v?.lobby ?? { count: 0, size: TOURNAMENT_SIZE, joined: false };
    const done = m && (m.state === 'done' || m.out !== null) ? `Last tournament: ${m.place ? ordinal(m.place) : 'out'} of ${m.standings.length}. ` : '';
    if (lobby.joined) {
      status.textContent = `${done}You\u2019re in: ${lobby.count} of ${lobby.size}. Keep this page open; it starts as soon as ${lobby.size - lobby.count} more ${lobby.size - lobby.count === 1 ? 'joins' : 'join'}. Share the link to fill it faster.`;
      join.textContent = 'Leave';
      join.classList.remove('primary');
      join.onclick = () => void act(leaveTournament);
    } else {
      status.textContent = `${done}${lobby.count} of ${lobby.size} signed up. It starts when the lobby is full.`;
      join.textContent = 'Join';
      join.classList.add('primary');
      join.onclick = () => void act(joinTournament);
    }
  };

  const act = async (f: () => Promise<TourView>) => {
    join.disabled = true;
    try { got(await f()); } catch (e) { status.textContent = e instanceof VodApiError ? e.message : 'That didn\u2019t work. Try again.'; }
    finally { join.disabled = false; }
  };

  const got = (v: TourView) => {
    view = v;
    const m = v.mine;
    // It started: off to the first shop, or a banner over a run.
    if (m && m.state === 'running' && m.out === null && opened !== m.id && !hooks.playing()) {
      opened = m.id;
      if (m.round === 1 && !m.sent) {
        audio.sfx('victory');
        document.title = `Tournament started! ${titleWas}`;
        window.setTimeout(() => { document.title = titleWas; }, 15000);
        if (hooks.onMenu()) hooks.open(m, v.now);
        else {
          banner.hidden = false;
          banner.querySelector('button')!.onclick = () => { banner.hidden = true; hooks.open(m, v.now); };
        }
      }
    }
    draw();
    schedule();
  };

  const ask = async () => {
    if (hooks.playing()) { schedule(); return; }
    try { got(await tournamentState()); } catch { schedule(); }
  };

  /** Every 4 s in the lobby (it keeps the place), else every 30 s on the menu. */
  const schedule = () => {
    window.clearTimeout(timer);
    const waiting = !!view?.lobby.joined || (view?.mine?.state === 'running' && view.mine.out === null);
    if (!waiting && !hooks.onMenu()) return;
    timer = window.setTimeout(() => void ask(), waiting ? 4000 : 30000);
  };

  share.onclick = async () => {
    const url = `${location.origin}${location.pathname}?tournament=1`;
    try {
      await navigator.clipboard.writeText(url);
      share.textContent = 'Link copied';
    } catch {
      share.textContent = url;
    }
    window.setTimeout(() => { share.textContent = 'Copy link'; }, 2500);
  };

  draw();
  return { refresh: () => void ask() };
}
