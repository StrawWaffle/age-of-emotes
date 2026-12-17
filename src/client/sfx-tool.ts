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
// What the game passes in: how hard, which step of a run, which era.
const controls = document.createElement('p');
controls.innerHTML = '<label>Power <input id="power" type="range" min="0" max="1" step="0.05" value="0"> <span id="pv">0</span></label> &nbsp; <label>Step <input id="step" type="number" min="0" max="6" value="0" style="width:4em"></label> &nbsp; <label>Era <select id="age"><option value="0">Ancient</option><option value="1">Igor</option><option value="2">cyver</option><option value="3">PRSEK</option></select></label> &nbsp; <button id="ramp" type="button">Hit from 0 to full power</button>';
board.before(controls);
const num = (id: string) => Number((document.getElementById(id) as HTMLInputElement).value);
document.getElementById('power')!.oninput = () => { document.getElementById('pv')!.textContent = String(num('power')); };
const opts = () => ({ power: num('power'), step: num('step'), age: num('age') });
controls.insertAdjacentHTML('beforeend', ' &nbsp; <button id="eras" type="button">One hit per era</button>');
document.getElementById('eras')!.onclick = () => { for (let k = 0; k < 4; k++) window.setTimeout(() => audio.sfx('hit', { power: num('power'), age: k }), k * 600); };
document.getElementById('ramp')!.onclick = () => { for (let k = 0; k <= 5; k++) window.setTimeout(() => audio.sfx('hit', { power: k / 5, age: num('age') }), k * 420); };
SFX_NAMES.forEach((name) => {
  const tr = document.createElement('tr');
  const play = (old: boolean) => { const b = document.createElement('button'); b.textContent = '\u25B6'; b.onclick = () => audio.sfx(name, old ? { old } : opts()); return b; };
  const cells = [document.createTextNode(name), play(false), OLD.has(name) ? play(true) : document.createTextNode(''), document.createTextNode(WHERE[name] ?? '')];
  for (const c of cells) { const td = document.createElement('td'); td.append(c); tr.append(td); }
  board.append(tr);
});
window.addEventListener('keydown', (e) => { const n = Number(e.key); if (n >= 1 && n <= 9 && SFX_NAMES[n - 1]) audio.sfx(SFX_NAMES[n - 1]!, opts()); });
