// The tournament (server/tournament.ts): a card on the menu with the lobby count, the lobby's
// own page (who's in, once you've joined; Join and Leave; a link to share), and the
// standings window. While you're in the lobby the page keeps a request waiting on the
// server, which answers as soon as anything changes (a hidden tab's timers can slow to once
// a minute, an answer arriving doesn't); asking also keeps your place, from any screen, so
// a player can play a run or the daily while they wait (a chip says they're queued). When it
// starts they're taken to the first shop (from a run, after a short countdown), with a
// sound, the tab's title and, if they allowed it, a browser notification.
import { MAX_ROUNDS, TOURNAMENT_SIZE } from '../sim/tournament';
import { audio } from './audio';
import { el, paperDialog } from './dialogs';
import { emoteIcon } from './hud';
import { joinTournament, leaveTournament, readyTournament, tournamentState, VodApiError, type TourMine, type TourStanding, type TourView } from './vod-online';
import { FIRST_SHOP_MS, MISSES_OUT, READY_KEEP_MS, READY_MS, SHOP_MS } from '../sim/tournament';

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** The standings: still in first (most lives), then places from the top. */
export function openStandings(list: TourStanding[], round: number, done: boolean) {
  const ol = el('ol', { className: 'board tour' });
  const left = list.filter((s) => s.out === null && s.place === null).length;
  for (const s of list) {
    const status = s.left ? 'Left' : s.place !== null ? ordinal(s.place) : s.away ? 'Away' : s.ready ? 'Ready' : 'Shopping';
    const li = el('li', { className: `${s.you ? 'you' : ''}${s.out !== null ? ' out' : ''}` },
      el('span', { className: 'rank', textContent: s.place !== null ? String(s.place) : '' }),
      el('span', { className: 'team' }, emoteIcon(s.photo, null, 22)),
      el('span', { className: 'who', textContent: s.name }, ...(s.you ? [el('small', { textContent: ' (you)' })] : [])),
      el('span', { className: 'n', textContent: s.out !== null ? `${s.left ? 'left' : 'out'} r${s.out}` : `${s.lives} \u2665` }),
      el('span', { className: 'n', textContent: `${s.wins} W` }),
      el('span', { className: 'st small', textContent: status }));
    li.setAttribute('aria-label', `${s.name}: ${s.out !== null ? `out in round ${s.out}, ${ordinal(s.place ?? 0)}` : `${s.lives} lives, ${s.wins} wins, ${status}`}`);
    ol.append(li);
  }
  const note = done ? 'The tournament is over.' : `${left} still in, shopping for round ${round}. Each round, every player still in fights another, and a loss costs a life. After round ${MAX_ROUNDS}, the most lives wins.`;
  const d = paperDialog('Standings', el('p', { className: 'small', textContent: note }), ol);
  d.classList.add('boards', 'standings');
  return d;
}

type Hooks = {
  signedIn: () => boolean;
  /** Whether the menu or the lobby page is showing (else a run or a battle is). */
  onMenu: () => boolean;
  /** Whether the tournament's own screen is up (it asks for itself then). */
  playing: () => boolean;
  /** Opens the tournament's game screen. */
  open: (mine: TourMine, now: number) => void;
  /** Shows the lobby page (true) or the menu (false). */
  page: (lobby: boolean) => void;
  /** Where Sign in goes. */
  login: () => string;
};

/** The menu card and the lobby page. Call `refresh` after signing in. */
export function tournamentCard(hooks: Hooks) {
  const status = document.getElementById('tour-status')!;
  const openBtn = document.getElementById('tour-open') as HTMLButtonElement;
  const banner = document.getElementById('tour-banner')!;
  const page = document.getElementById('lobby')!;
  let view: TourView | null = null;
  let timer = 0;
  let onPage = false;
  /** The tournament whose start this page has already acted on. */
  let opened: string | null = null;
  const titleWas = document.title;
  /** The server's clock minus this one, for the ready check's countdown. */
  let skew = 0;
  /** The ready check this page has already called the player to. */
  let alerted: number | null = null;
  /** The player lost their seat by missing a ready check. */
  let missed = false;
  let ticker = 0;
  /** The countdown before a run gives way to the tournament. */
  let goTimer = 0;
  /** "In the tournament lobby, 7 of 12", over any other screen while queued. */
  const chip = el('div', { className: 'tour-queue', role: 'status' });
  chip.hidden = true;
  document.body.append(chip);
  const checkSecs = (until: number) => Math.max(0, Math.ceil((until - (Date.now() + skew)) / 1000));
  const link = () => `${location.origin}${location.pathname}?tournament=1`;

  const running = (v: TourView | null) => (v?.mine && v.mine.state === 'running' && v.mine.out === null ? v.mine : null);

  const drawCard = () => {
    const v = view;
    const m = running(v);
    if (m) {
      status.textContent = `You\u2019re in round ${m.round}, with ${m.standings.filter((s) => s.out === null).length} players left.`;
      openBtn.textContent = 'Back to the tournament';
      openBtn.onclick = () => hooks.open(m, v!.now);
      return;
    }
    const l = v?.lobby;
    status.textContent = !l ? `It starts when ${TOURNAMENT_SIZE} have signed up.`
      : l.joined ? `You\u2019re in the lobby, ${l.count} of ${l.size}.`
      : `${l.count} of ${l.size} in the lobby.`;
    openBtn.textContent = 'Open the lobby';
    openBtn.onclick = () => show(true);
  };

  const share = () => {
    const b = el('button', { type: 'button', textContent: 'Copy link' });
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(link()); b.textContent = 'Link copied'; } catch { b.textContent = link(); }
      window.setTimeout(() => { b.textContent = 'Copy link'; }, 2500);
    };
    return b;
  };

  /** The lobby page: seats for the players (names once you're in), Join or Leave, the rules. */
  const drawPage = () => {
    if (!onPage) return;
    const v = view;
    const l: TourView['lobby'] = v?.lobby ?? { id: null, count: 0, size: TOURNAMENT_SIZE, joined: false, players: [], check: null, ready: false };
    const seats = el('ol', { className: 'seats' });
    for (let i = 0; i < l.size; i++) {
      const p = l.players[i];
      if (p) {
        const li = el('li', { className: `seat taken${p.you ? ' you' : ''}${p.ready ? ' ready' : ''}` }, emoteIcon(p.photo, null, 34), el('span', { className: 'name', textContent: p.you ? `${p.name} (you)` : p.name }));
        if (l.check) {
          const mark = el('span', { className: 'mark', textContent: p.ready ? '\u2713' : '\u2026', title: p.ready ? 'Ready' : 'Not ready yet' });
          mark.setAttribute('aria-label', p.ready ? 'ready' : 'not ready yet');
          li.append(mark);
        }
        seats.append(li);
      }
      else if (i < l.count) seats.append(el('li', { className: 'seat taken hidden-name' }, el('span', { className: 'name', textContent: 'Taken' })));
      else seats.append(el('li', { className: 'seat open' }, el('span', { className: 'name', textContent: 'Open seat' })));
    }
    seats.setAttribute('aria-label', `${l.count} of ${l.size} seats taken`);
    const msg = el('p', { className: 'status', role: 'status' });
    const act = async (b: HTMLButtonElement, f: () => Promise<TourView>) => {
      b.disabled = true;
      try { got(await f()); } catch (e) { msg.textContent = e instanceof VodApiError ? e.message : 'That didn\u2019t work. Try again.'; b.disabled = false; }
    };
    const left = l.size - l.count;
    let lead: string;
    const buttons: HTMLElement[] = [];
    if (!hooks.signedIn()) {
      lead = 'Sign in with destiny.gg to join and see who\u2019s in the lobby.';
      buttons.push(el('a', { className: 'button primary big', href: hooks.login(), textContent: 'Sign in to join' }));
    } else if (running(v)) {
      const m = running(v)!;
      lead = `Your tournament is on. Round ${m.round}.`;
      buttons.push(el('button', { type: 'button', className: 'primary big', textContent: 'Back to the tournament', onclick: () => hooks.open(m, v!.now) }));
    } else if (l.joined && l.check && !l.ready) {
      lead = 'The lobby is full! Press Ready to keep your seat.';
      const b = el('button', { type: 'button', className: 'primary big', textContent: 'I\u2019m ready' });
      b.onclick = () => void act(b, readyTournament);
      buttons.push(b);
    } else if (l.joined && l.check) {
      const more = l.size - l.check.ready;
      lead = `The lobby is full and you\u2019re ready. Waiting for ${more} ${more === 1 ? 'player' : 'players'} to press Ready. Anyone who doesn\u2019t loses their seat, and it fills again.`;
    } else if (l.joined) {
      lead = `You\u2019re in. ${left === 0 ? 'Starting\u2026' : `${left} more to go.`} Play a run or the daily while you wait. You keep your seat as long as the game is open in a tab, even in the background. When it fills you\u2019ll hear it and may need to press Ready, and when it starts you\u2019re taken to it.`;
      const b = el('button', { type: 'button', className: 'big', textContent: 'Leave' });
      b.onclick = () => void act(b, leaveTournament);
      buttons.push(b);
    } else if (l.check) {
      lead = `${missed ? 'You missed the ready check, so your seat went. ' : ''}The lobby is full and checking that everyone is there. If someone misses the check, a seat opens in a few seconds.`;
    } else {
      lead = `${missed ? 'You missed the ready check, so your seat went. Join again if you\u2019re here. ' : ''}Join to take a seat and see who\u2019s in.`;
      const b = el('button', { type: 'button', className: 'primary big', textContent: 'Join' });
      b.onclick = () => void act(b, joinTournament);
      buttons.push(b);
    }
    buttons.push(share());
    const alert = l.joined && !running(v) ? notifyRow() : [];
    const m = v?.mine;
    const last = m && (m.state === 'done' || m.out !== null)
      ? [el('p', { className: 'small' }, `Your last tournament: ${m.place ? ordinal(m.place) : 'out'} of ${m.standings.length}. `,
        el('button', { type: 'button', className: 'link', textContent: 'Standings', onclick: () => openStandings(m.standings, m.round, m.state === 'done') }))]
      : [];
    page.replaceChildren(
      el('div', { className: 'lobby-top' }, el('button', { type: 'button', textContent: 'Menu', onclick: () => show(false) }), el('h1', { textContent: 'Tournament lobby' })),
      el('div', { className: 'go-card' },
        el('h2', {}, `${l.count} of ${l.size}`),
        el('p', { textContent: lead }),
        seats,
        // The check's countdown, big; only its number changes each second (tickCheck), so the
        // Ready button isn't rebuilt under a press or a keyboard focus.
        ...(l.joined && l.check ? [el('p', { className: 'check-clock', role: 'timer' }, el('span', { className: 'check-secs' }, String(checkSecs(l.check.until))), ' s left')] : []),
        el('div', { className: 'row' }, ...buttons),
        ...alert,
        msg,
        ...last),
      el('div', { className: 'go-card rules' },
        el('h2', { textContent: 'How it works' }),
        el('ul', {},
          el('li', { textContent: `It starts once ${l.size} players are in. There's no schedule, so share the link to fill it. On a phone, the game plays sideways.` }),
          el('li', { textContent: `When it fills, everyone has ${Math.round(READY_MS / 1000)} seconds to press Ready. Anyone who joined in the last ${Math.round(READY_KEEP_MS / 60000)} minutes is already ready. Whoever doesn't press it loses their seat, and it fills again.` }),
          el('li', { textContent: `Each round you get ${Math.round(SHOP_MS / 1000)} seconds to shop. The first round gives you ${Math.round(FIRST_SHOP_MS / 1000)}, since you also name your team. Your moves are sent for you when time runs out.` }),
          el('li', { textContent: 'Each player still in is paired at random with another, and both watch the same battle. A loss costs a life.' }),
          el('li', { textContent: `Run out of lives and you\u2019re out. The last player standing wins. After round ${MAX_ROUNDS}, the most lives wins.` }),
          el('li', { textContent: `Rounds don't wait for a player whose page has closed, and ${MISSES_OUT} rounds in a row without moves puts you out, in last place.` }),
          el('li', { textContent: 'The winner earns the Trophy win mark, and the top three earn the Podium ribbon card background. There\u2019s no other way to get either.' }))));
  };

  const show = (lobby: boolean) => {
    onPage = lobby;
    hooks.page(lobby);
    const url = new URL(location.href);
    if (lobby) url.searchParams.set('tournament', '1'); else url.searchParams.delete('tournament');
    history.replaceState(history.state, '', url);
    drawPage();
    if (lobby) void ask();
  };

  /** Offers a browser notification for the start, or says it's on. Nothing is sent anywhere: the page shows it. */
  const notifyRow = (): HTMLElement[] => {
    if (!('Notification' in window)) return [];
    if (Notification.permission === 'granted') return [el('p', { className: 'small', textContent: 'You\u2019ll get a notification when it starts, even with this tab in the background.' })];
    if (Notification.permission === 'denied') return [el('p', { className: 'small', textContent: 'Notifications are blocked for this site, so keep an ear out. A sound plays when it starts.' })];
    const b = el('button', { type: 'button', className: 'link', textContent: 'Notify me when it starts' });
    b.onclick = () => void Notification.requestPermission().then(() => drawPage());
    return [el('p', { className: 'small' }, b, ' (so you can do something else while you wait)')];
  };

  /** The start, told to a player who isn't looking: the tab's title until they come back, and a notification if allowed. */
  const tellStart = () => {
    audio.sfx('victory');
    document.title = `Tournament started! ${titleWas}`;
    const back = () => { document.title = titleWas; };
    if (document.hidden) document.addEventListener('visibilitychange', back, { once: true });
    else window.setTimeout(back, 15000);
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification('The tournament has started', { body: `Your first shop is open. You have ${Math.round(FIRST_SHOP_MS / 1000)} seconds to buy and name your team.`, tag: 'aoe-tournament' });
        n.onclick = () => { window.focus(); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  };

  /** The banner over a run: what's happening and one button. */
  const showBanner = (text: string, label: string, go: () => void) => {
    window.clearInterval(goTimer);
    banner.replaceChildren(text, ' ', el('button', { type: 'button', className: 'primary', textContent: label, onclick: () => { window.clearInterval(goTimer); banner.hidden = true; go(); } }));
    banner.hidden = false;
    chip.hidden = true;
  };

  /** The start, over a run: a few seconds to see it coming, then off to the tournament. Runs are saved as they go, so nothing is lost. */
  const goSoon = (go: () => void) => {
    let n = 5;
    const text = () => `The tournament has started. Taking you there in ${n} s.`;
    showBanner(text(), 'Go now', go);
    const first = banner.firstChild!;
    goTimer = window.setInterval(() => {
      n -= 1;
      if (n > 0) { first.textContent = text(); return; }
      window.clearInterval(goTimer);
      banner.hidden = true;
      go();
    }, 1000);
  };

  /** The queue chip: shown off the menu and the lobby page while the player has a seat. */
  const drawChip = () => {
    const l = view?.lobby;
    const show = !!l?.joined && !running(view) && !hooks.playing() && banner.hidden;
    chip.hidden = !show;
    if (!show) return;
    const leave = el('button', { type: 'button', className: 'link', textContent: 'Leave' });
    leave.onclick = async () => { leave.disabled = true; try { got(await leaveTournament()); } catch { leave.disabled = false; } };
    chip.replaceChildren(l!.check ? 'Tournament lobby full, checking who\u2019s ready. ' : `In the tournament lobby, ${l!.count} of ${l!.size}. `, leave);
  };

  /** The lobby filled: call the player to press Ready, however they're looking. */
  const tellCheck = () => {
    audio.sfx('ageUp');
    document.title = `Press Ready! ${titleWas}`;
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification('The tournament lobby is full', { body: `Press Ready within ${Math.round(READY_MS / 1000)} seconds to keep your seat.`, tag: 'aoe-tournament' });
        n.onclick = () => { window.focus(); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  };

  /** The countdown on the lobby page while the check is on. */
  const tickCheck = () => {
    window.clearInterval(ticker);
    if (!view?.lobby.check || !onPage) return;
    ticker = window.setInterval(() => {
      const c = view?.lobby.check;
      if (!c) { window.clearInterval(ticker); return; }
      page.querySelectorAll('.check-secs').forEach((x) => { x.textContent = String(checkSecs(c.until)); });
    }, 1000);
  };

  const got = (v: TourView) => {
    const was = view;
    view = v;
    skew = v.now - Date.now();
    const l = v.lobby;
    // The lobby filled and wants an answer.
    if (l.joined && l.check && !l.ready && alerted !== l.check.until) {
      alerted = l.check.until;
      tellCheck();
      if (hooks.onMenu()) { if (!onPage) show(true); }
      else if (!hooks.playing()) showBanner('The tournament lobby is full. Press Ready to keep your seat.', 'I\u2019m ready', () => void readyTournament().then(got, () => show(true)));
    }
    if (!l.check || l.ready) {
      if (document.title.startsWith('Press Ready!')) document.title = titleWas;
      if (!banner.hidden && banner.textContent?.includes('press Ready')) banner.hidden = true;
    }
    // Seated in a check, and now not: the check went by.
    if (was?.lobby.joined && was.lobby.check && !l.joined && !running(v)) missed = true;
    if (l.joined) missed = false;
    const m = running(v);
    // It started: off to the first shop, or a banner over a run.
    if (m && opened !== m.id && !hooks.playing()) {
      opened = m.id;
      if (m.round === 1 && !m.sent) {
        tellStart();
        if (hooks.onMenu()) { onPage = false; hooks.open(m, v.now); }
        else goSoon(() => { onPage = false; hooks.open(m, v.now); });
      }
    }
    drawCard();
    drawPage();
    drawChip();
    tickCheck();
    schedule();
  };

  /** A request held by the server for the lobby is out; no second one is started meanwhile. */
  let holding = false;
  const inLobby = () => !!view?.lobby.joined && !running(view) && !!view.sig;
  const ask = async () => {
    if (hooks.playing()) { schedule(); return; }
    if (inLobby()) {
      if (holding) return;
      holding = true;
      window.clearTimeout(timer);
      let next: TourView | null = null;
      try { next = await tournamentState(view!.sig); } catch { /* asked again on the timer below */ }
      holding = false;
      if (next) got(next);
      else { window.clearTimeout(timer); timer = window.setTimeout(() => void ask(), 4000); }
      return;
    }
    try { got(await tournamentState()); } catch { schedule(); }
  };

  /**
   * In the lobby: straight away, from the answer (a timer would be slowed in a hidden tab).
   * Every 4 s on the lobby page or in a tournament, else every 30 s on the menu.
   */
  const schedule = () => {
    window.clearTimeout(timer);
    if (inLobby() && !hooks.playing()) { void ask(); return; }
    const waiting = onPage || !!view?.lobby.joined || !!running(view);
    if (!waiting && !hooks.onMenu()) return;
    timer = window.setTimeout(() => void ask(), waiting ? 4000 : 30000);
  };

  drawCard();
  return { refresh: () => void ask(), show, get onPage() { return onPage; } };
}
