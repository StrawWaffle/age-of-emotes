// Dev only (/sfx.html): play every effect, the new recipe and the one before it.
import { audio, SFX_NAMES, type Sfx } from './audio';

const WHERE: Partial<Record<Sfx, string>> = {
  hit: 'a blow lands in battle; light shop entrance; a throw hits your heart',
  heavy: 'a heavy blow (7+ damage); a PRSEK emote slams into the line',
  throw: 'an ability throws or shoots',
  death: 'an emote is knocked out',
  buy: 'buying an emote or item',
  slide: 'moving an emote in the line',
  roll: 'rolling the shop',
  sell: 'selling (crumple), then coin',
  coin: 'the coin reaching your gold',
  merge: 'two of the same emote merge',
  levelUp: 'a merge reaches level 2 or 3',
  pen: 'a life crossed out, a win tallied',
  deny: 'a refused move',
  train: 'freeze (and Live mode)',
};
const OLD = new Set<Sfx>(['hit', 'heavy', 'throw', 'death', 'buy', 'slide', 'roll', 'sell', 'merge']);

const board = document.getElementById('board')!;
SFX_NAMES.forEach((name) => {
  const tr = document.createElement('tr');
  const play = (old: boolean) => { const b = document.createElement('button'); b.textContent = '\u25B6'; b.onclick = () => audio.sfx(name, { old }); return b; };
  const cells = [document.createTextNode(name), play(false), OLD.has(name) ? play(true) : document.createTextNode(''), document.createTextNode(WHERE[name] ?? '')];
  for (const c of cells) { const td = document.createElement('td'); td.append(c); tr.append(td); }
  board.append(tr);
});
window.addEventListener('keydown', (e) => { const n = Number(e.key); if (n >= 1 && n <= 9 && SFX_NAMES[n - 1]) audio.sfx(SFX_NAMES[n - 1]!); });
