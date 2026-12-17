// Credits: everything in the game that came from someone else, said plainly, more than any
// licence asks. Opened from the menu; the compendium shows each emote's credit too.
// CREDITS.md in the repo says the same for people reading the code.
import { ITEMS, VOD_ROSTER } from '../sim/vod-roster';
import { paperDialog } from './dialogs';
import { creditsOf } from './sprites';

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
}

const LOOK_NAME = { normal: '', christmas: 'Christmas', halloween: 'Halloween', pride: 'Pride' } as const;

/** "Credited on destiny.gg: Igor (Christmas: cybervegan)", or null when nothing is credited. */
export function emoteCreditLine(emote: string): string | null {
  const cs = creditsOf(emote);
  if (!cs.length) return null;
  const normal = cs.find((c) => c.look === 'normal');
  const rest = cs.filter((c) => c.look !== 'normal').map((c) => `${LOOK_NAME[c.look]}: ${c.credit}`);
  return `Credited on destiny.gg: ${[normal?.credit, ...rest].filter(Boolean).join('; ')}`;
}

const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener', textContent: text });

export function openCredits() {
  const names = [...VOD_ROSTER.map((d) => d.emote), ...ITEMS.map((i) => i.id)];
  const credited = names.map((n) => [n, emoteCreditLine(n)] as const).filter((x): x is [string, string] => !!x[1]);
  const list = h('ul', { className: 'credit-list' }, ...credited.map(([n, line]) => h('li', {}, h('b', {}, `${n}:`), ' ', line.replace(/^Credited on destiny\.gg: /, ''))));
  const body = h('div', { className: 'credits' },
    h('h3', {}, 'Emotes'),
    h('p', {}, 'Every emote picture is destiny.gg\u2019s, made by its community. The game shows them as destiny.gg does; it only mirrors some to face the fight and turns GIFs into frame strips. Below is who destiny.gg credits for each picture (its right-click menu shows the same); that can mean who drew it or who added it, and ',
      `${names.length - credited.length} of the ${names.length} emotes and items here have no credit there yet. If you made one, tell me with Feedback and I\u2019ll add you.`),
    list,
    h('h3', {}, 'Music'),
    h('p', {}, 'The music is AI-generated, made with ', link('https://suno.com', 'Suno'), '.'),
    h('h3', {}, 'Voice lines'),
    h('p', {}, 'The voice lines are AI-generated imitations of DGG voices (Destiny, PRSEK and cyver). None of them recorded these lines or wrote them.'),
    h('h3', {}, 'Sound effects'),
    h('p', {}, 'Made in code as the game runs; no recordings.'),
    h('h3', {}, 'Fonts'),
    h('p', {}, link('https://fonts.google.com/specimen/Patrick+Hand', 'Patrick Hand'), ' by Patrick Wagesreiter, ',
      link('https://fonts.google.com/specimen/Rubik', 'Rubik'), ' by Hubert and Fischer, and ',
      link('https://fonts.google.com/specimen/Share+Tech+Mono', 'Share Tech Mono'), ' by Carrois Apostrophe, all under the SIL Open Font License.'),
    h('h3', {}, 'The game'),
    h('p', {}, 'Made by StrawWaffle for the DGG community; not affiliated with destiny.gg. The game\u2019s ideas borrow from Super Auto Pets. ', link('https://github.com/StrawWaffle/age-of-emotes', 'Source code'), '.'),
  );
  const d = paperDialog('Credits', body);
  d.classList.add('credits-dialog');
  return d;
}
