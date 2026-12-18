// The compendium: every emote, item, class, duo and status in VOD, from the menu.
// Built from the same data the game uses (vod-roster.ts, vod.ts), so it can't drift.
// Duos stay secret until this browser has seen them in a battle, like on the cards.
import { AGES } from '../sim/roster';
import { variantsOf, lookDef } from '../sim/roster';
import { BUY_COST, DUOS, duoName, ERA_ROUND, ITEM_COST, MAX_COPIES, ROLL_COST, VOD_LIVES, VOD_WINS } from '../sim/vod';
import { baseStats, ITEMS, VOD_ROSTER, type VodDef } from '../sim/vod-roster';
import { emoteCreditLine, openCredits } from './credits';
import { paperDialog } from './dialogs';
import { abilityText, CLASSES, eraDie, fitIcon, KEYWORDS, ROLE_NAME, seenDuos } from './vod';

/** The ability line alone; the keywords are explained once, on the Basics tab. */
const ability = (text: string) => abilityText(text)[0]!;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

const eraHead = (era: number) => h('h3', {}, eraDie(era), ` ${AGES[era]!.name}`, h('span', { className: 'when' }, ` from round ${ERA_ROUND[era]}`));

/** destiny.gg's credit for the pictures, when it has one. */
const credit = (emote: string) => {
  const line = emoteCreditLine(emote);
  return line ? [h('p', { className: 'credit' }, line)] : [];
};

function emoteRow(d: VodDef) {
  const st = baseStats(d.emote);
  const looks = variantsOf(d.emote).map((l) => lookDef(l).name);
  const tags = [ROLE_NAME[d.role], d.team === 'yee' ? 'Yee' : d.team === 'pepe' ? 'Pepe' : null].filter(Boolean).join(' · ');
  const row = h('div', { className: 'entry' },
    h('span', { className: 'pic' }, fitIcon(d.emote, null, 40, 64)),
    h('div', { className: 'body' },
      h('div', { className: 'top' }, h('b', {}, d.emote), h('span', { className: 'tags' }, tags),
        h('span', { className: 'stats' }, h('span', { className: 'badge atk' }, String(st.atk)), h('span', { className: 'badge hp' }, String(st.hp)))),
      ability(d.text),
      ...(looks.length ? [h('p', { className: 'looks' }, `Holiday looks: ${looks.join(', ')}`)] : []),
      ...credit(d.emote)));
  row.dataset.team = d.team ?? 'none';
  return row;
}

function emotesTab() {
  const list = h('div', { className: 'list' });
  const filters = h('div', { className: 'filters', role: 'group' });
  filters.setAttribute('aria-label', 'Show');
  const show = (team: string) => {
    for (const b of filters.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.team === team));
    for (const r of list.querySelectorAll<HTMLElement>('.entry')) r.hidden = team !== 'all' && r.dataset.team !== team;
    for (const sec of list.querySelectorAll<HTMLElement>('section')) sec.hidden = !sec.querySelector('.entry:not([hidden])');
  };
  for (const [team, label] of [['all', 'All'], ['yee', 'Yee'], ['pepe', 'Pepe'], ['none', 'Neither']] as const) {
    const b = h('button', { type: 'button', textContent: label, onclick: () => show(team) });
    b.dataset.team = team;
    filters.append(b);
  }
  AGES.forEach((_, era) => {
    const ds = VOD_ROSTER.filter((d) => d.era === era);
    if (ds.length) list.append(h('section', {}, eraHead(era), ...ds.map(emoteRow)));
  });
  show('all');
  return [h('p', { className: 'intro' }, `${VOD_ROSTER.length} emotes. Stats shown are for level 1. 3 copies make level 2 and ${MAX_COPIES} make level 3, which raises the stats and the ability numbers, written as 1/2/3. Later eras open in later rounds.`), filters, list];
}

function itemsTab() {
  const list = h('div', { className: 'list' });
  AGES.forEach((_, era) => {
    const xs = ITEMS.filter((x) => x.era === era);
    if (!xs.length) return;
    list.append(h('section', {}, eraHead(era), ...xs.map((x) => h('div', { className: 'entry' },
      h('span', { className: 'pic' }, fitIcon(x.id, null, 36, 56)),
      h('div', { className: 'body' }, h('div', { className: 'top' }, h('b', {}, x.id)), ability(x.text), ...credit(x.id))))));
  });
  return [h('p', { className: 'intro' }, `Held items cost ${ITEM_COST} gold. Give one to an emote in your squad. It replaces whatever that emote held.`), list];
}

function classesTab() {
  const seen = seenDuos();
  const members = (name: string) => name === 'Yee' || name === 'Pepe'
    ? VOD_ROSTER.filter((d) => d.team === name.toLowerCase()).map((d) => d.emote)
    : VOD_ROSTER.filter((d) => variantsOf(d.emote).some((l) => lookDef(l).name === name)).map((d) => d.emote);
  const classes = CLASSES.map((c) => {
    const who = members(c.name);
    return h('div', { className: 'entry class' },
      h('div', { className: 'body' },
        h('div', { className: 'top' }, h('b', {}, c.name)),
        ability(c.text),
        h('div', { className: 'who' }, ...who.map((e) => { const s = h('span', { title: e }, fitIcon(e, null, 26, 40)); return s; }))));
  });
  const duos = DUOS.map((d) => seen.has(duoName(d))
    ? h('div', { className: 'entry' }, h('span', { className: 'pic duo' }, fitIcon(d.a, null, 30, 44), fitIcon(d.b, null, 30, 44)),
      h('div', { className: 'body' }, h('div', { className: 'top' }, h('b', {}, duoName(d))), ability(d.text)))
    : h('div', { className: 'entry' }, h('span', { className: 'pic duo secret' }, '?'),
      h('div', { className: 'body' }, h('div', { className: 'top' }, h('b', {}, 'A secret duo')), h('p', { className: 'ability' }, 'Two emotes that get stronger next to each other. It shows up here once you\u2019ve seen it in a battle.'))));
  return [
    h('p', { className: 'intro' }, 'Two or more of a class in your squad switch on its bonus. Yee and Pepe go by the emote. Christmas, Halloween and Pride go by the holiday look, the taped stripe on a card.'),
    h('div', { className: 'list' }, ...classes),
    h('h3', {}, 'Duos'),
    h('div', { className: 'list' }, ...duos),
  ];
}

function basicsTab() {
  const p = (b: string, t: string) => h('p', {}, h('b', {}, `${b} `), t);
  return [h('div', { className: 'basics' },
    h('p', { className: 'intro' }, 'Emote pictures are destiny.gg\u2019s, made by its community. Music and voices are AI-generated. ', h('button', { type: 'button', className: 'link', textContent: 'All credits', onclick: () => openCredits() })),
    p('A run:', `win ${VOD_WINS} battles before you lose ${VOD_LIVES} lives. Each round you shop, then your squad fights another player's squad from the same round, or a CPU's.`),
    p('Gold:', `emotes cost ${BUY_COST}, items ${ITEM_COST}, a roll ${ROLL_COST}. Selling an emote gives back 1 gold per level. Freeze keeps a shop card for next round.`),
    p('Merging:', `drop an emote on the same emote. 3 copies make level 2, ${MAX_COPIES} make level 3.`),
    p('Cards:', `the die in a card's corner is its era, 1 to ${AGES.length}: ${AGES.map((a) => a.name).join(', ')}. Later eras open in the shop on rounds ${ERA_ROUND.slice(1).join(', ')} and hit harder. A taped stripe is a holiday look.`),
    p('Classes:', 'two or more Yee, Pepe, Christmas, Halloween or Pride emotes in your squad switch on a bonus. The Classes and duos tab lists them.'),
    p('Help on the board:', 'tap or hover anything to see what it does. Hold a card to see all of it.'),
    p('Battle:', 'the two front emotes hit each other at the same time, every turn, until one squad is empty. Other abilities, ranged ones too, go off when their text says. If both sides would act at once, a coin flip decides who goes first.'),
    h('h3', {}, 'Keywords and statuses'),
    ...KEYWORDS.map(([, name, text]) => p(`${name}:`, text)),
  )];
}

/** Opens the compendium on a tab. */
export function openCompendium(tab = 0) {
  const tabs = [['Emotes', emotesTab], ['Items', itemsTab], ['Classes and duos', classesTab], ['Basics', basicsTab]] as const;
  const bar = h('div', { className: 'tabs', role: 'tablist' });
  const pane = h('div', { className: 'pane', role: 'tabpanel' });
  const pick = (i: number) => {
    bar.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
    pane.replaceChildren(...tabs[i]![1]());
    pane.scrollTop = 0;
  };
  tabs.forEach(([name], i) => {
    const b = h('button', { type: 'button', textContent: name, onclick: () => pick(i) });
    b.setAttribute('role', 'tab');
    bar.append(b);
  });
  const d = paperDialog('Compendium', bar, pane);
  d.classList.add('compendium');
  pick(tab);
  return d;
}
