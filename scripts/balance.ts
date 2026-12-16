/**
 * CPU against CPU, many seeds: who wins, how long games take, when each age arrives.
 *   npm run balance -- [games] [difficultyA] [difficultyB]
 */
import { createCpu, type Difficulty } from '../src/sim/ai';
import { AGES, TICK_HZ, UNITS, TURRETS, SPECIALS } from '../src/sim/roster';
import { newGame, step } from '../src/sim/sim';

const games = Number(process.argv[2] ?? 40);
const da = (process.argv[3] ?? 'normal') as Difficulty;
const db = (process.argv[4] ?? 'normal') as Difficulty;

console.log('Units (cost/hp/dmg/cd):');
UNITS.forEach((age, i) => console.log(`  ${AGES[i]!.name.padEnd(8)}`, age.map((u) => `${u.emote} ${u.cost}/${u.hp}/${u.dmg}/${u.cd}`).join('  '),
  ` turret ${TURRETS[i]!.emote} ${TURRETS[i]!.cost}/${TURRETS[i]!.dmg}`, ` special ${SPECIALS[i]!.emote} ${SPECIALS[i]!.dmg}`));

const wins = [0, 0];
let draws = 0;
const lengths: number[] = [];
const ageTimes: number[][] = [[], [], []];
for (let g = 0; g < games; g++) {
  const s = newGame();
  const a = createCpu(0, da, g * 2 + 1);
  const b = createCpu(1, db, g * 2 + 2);
  const seen = [0, 0];
  while (s.winner === null && s.tick < TICK_HZ * 60 * 40) {
    step(s, [...a(s).map((cmd) => ({ who: 0 as const, cmd })), ...b(s).map((cmd) => ({ who: 1 as const, cmd }))]);
    for (const w of [0, 1] as const) {
      while (s.players[w].age > seen[w]!) { ageTimes[seen[w]!]!.push(s.tick / TICK_HZ); seen[w]! += 1; }
    }
  }
  if (s.winner === null) draws++;
  else { wins[s.winner]! += 1; lengths.push(s.tick / TICK_HZ / 60); }
}
const med = (xs: number[]) => (xs.length ? [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]! : NaN);
console.log(`\n${da} vs ${db}: ${wins[0]}-${wins[1]}, ${draws} unfinished after 40 min`);
console.log(`median game ${med(lengths).toFixed(1)} min`);
ageTimes.forEach((t, i) => console.log(`reached ${AGES[i + 1]!.name}: ${t.length} times, median ${(med(t) / 60).toFixed(1)} min`));
