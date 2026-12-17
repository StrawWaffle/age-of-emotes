/**
 * VOD balance probe: `npx tsx scripts/vod-balance.ts`.
 * Roles at equal gold, eras against merged earlier eras, CPU lineups against each
 * other, and how long battles run, with one lane and with three.
 */
import { AGES, ROLES, type Role } from '../src/sim/roster';
import { cpuTeam, runBattle, VOD_SLOTS, type Lanes, type Team, type VodUnit } from '../src/sim/vod';

const unit = (era: number, role: Role, i = 0, copies = 1): VodUnit => ({ emote: AGES[era]!.pool[role][i]!, era, copies, item: null });
const team = (...us: (VodUnit | null)[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)].slice(0, VOD_SLOTS);

function duel(name: string, a: Team, b: Team, lanes: Lanes = 1) {
  const ab = runBattle(a, b, lanes);
  const ba = runBattle(b, a, lanes);
  const score = (ab.winner === 0 ? 1 : ab.winner === null ? 0.5 : 0) + (ba.winner === 1 ? 1 : ba.winner === null ? 0.5 : 0);
  console.log(`${name.padEnd(44)} ${score.toFixed(1)}/2   ${(ab.ticks / 30).toFixed(1)}s  hp ${ab.hpLeft.join(' vs ')}`);
}

console.log('== roles, 3 of each, era 0 (each emote of the role in turn)');
for (const [x, y] of [['melee', 'ranged'], ['melee', 'heavy'], ['ranged', 'heavy']] as [Role, Role][]) {
  for (let i = 0; i < 3; i++) duel(`${x} vs ${y} #${i}`, team(unit(0, x, i), unit(0, x, i), unit(0, x, i)), team(unit(0, y, i), unit(0, y, i), unit(0, y, i)));
}
console.log('== mixed lineups, front order');
duel('heavy,melee,ranged vs ranged,melee,heavy', team(unit(0, 'heavy'), unit(0, 'melee'), unit(0, 'ranged')), team(unit(0, 'ranged'), unit(0, 'melee'), unit(0, 'heavy')));
console.log('== later eras against merged earlier ones (one unit each)');
for (let era = 1; era < 4; era++) {
  for (const copies of [1, 2, 3, 6]) duel(`era ${era} x1 vs era ${era - 1} x${copies}`, team(unit(era, 'melee')), team(unit(era - 1, 'melee', 0, copies)));
}

for (const lanes of [1, 3] as Lanes[]) {
  console.log(`== CPU lineups, ${lanes} lane(s): later rounds should beat earlier ones`);
  for (const [ra, rb] of [[2, 1], [4, 2], [6, 4], [9, 6], [12, 9]]) {
    let w = 0, n = 0, ticks = 0;
    for (let s = 1; s <= 60; s++) {
      const a = cpuTeam(s * 7919, ra!, lanes).team;
      const b = cpuTeam(s * 104729 + 1, rb!, lanes).team;
      const r1 = runBattle(a, b, lanes), r2 = runBattle(b, a, lanes);
      w += (r1.winner === 0 ? 1 : r1.winner === null ? 0.5 : 0) + (r2.winner === 1 ? 1 : r2.winner === null ? 0.5 : 0);
      n += 2;
      ticks += r1.ticks + r2.ticks;
    }
    console.log(`round ${ra} vs round ${rb}: ${(100 * w / n).toFixed(0)}% for the later, avg battle ${(ticks / n / 30).toFixed(1)}s`);
  }
  let draws = 0, n = 0, ticks = 0, capped = 0;
  for (let s = 1; s <= 200; s++) {
    const round = 1 + (s % 12);
    const r = runBattle(cpuTeam(s, round, lanes).team, cpuTeam(s + 9999, round, lanes).team, lanes);
    n++; ticks += r.ticks;
    if (r.winner === null) draws++;
    if (r.ticks >= 1800) capped++;
  }
  console.log(`same round: ${draws}/${n} draws, ${capped} hit the time cap, avg ${(ticks / n / 30).toFixed(1)}s`);
}

console.log('== a sample CPU lineup, round 8, three lanes');
console.log(cpuTeam(42, 8, 3).team.map((u, i) => `${i}: ${u ? `${u.emote} (era ${u.era}, x${u.copies}${u.item ? `, ${u.item}` : ''})` : '-'}`).join('\n'));
void ROLES;
