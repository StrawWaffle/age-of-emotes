/**
 * VOD balance probe: `npx tsx scripts/vod-balance.ts`.
 * - Each emote in a line of three copies against every other emote of its era.
 * - Random lines of each era against each other: which emotes are in winning lines.
 * - CPU lines from later rounds against earlier ones, and how long battles run.
 */
import { cpuTeam, runBattle, VOD_SLOTS, type Team, type VodUnit } from '../src/sim/vod';
import { VOD_ROSTER } from '../src/sim/vod-roster';
import { variantsOf } from '../src/sim/roster';

const unit = (emote: string, copies = 1): VodUnit => ({ emote, copies, look: null, item: null, atk: 0, hp: 0, copy: null });
const team = (...us: (VodUnit | null)[]): Team => [...us, ...Array(VOD_SLOTS - us.length).fill(null)].slice(0, VOD_SLOTS);

/** Score of a against b over both seat orders and a few seeds: 1 is always winning. */
function score(a: Team, b: Team, seeds = 4) {
  let s = 0;
  for (let k = 0; k < seeds; k++) {
    const ab = runBattle(a, b, k * 7 + 1);
    const ba = runBattle(b, a, k * 7 + 2);
    s += (ab.winner === 0 ? 1 : ab.winner === null ? 0.5 : 0) + (ba.winner === 1 ? 1 : ba.winner === null ? 0.5 : 0);
  }
  return s / (seeds * 2);
}

console.log('== mirror: 3 copies (level 2 merged) of each emote against each other emote of its era');
for (let era = 0; era < 4; era++) {
  const list = VOD_ROSTER.filter((d) => d.era === era);
  const rows = list.map((d) => {
    let s = 0;
    for (const o of list) if (o !== d) s += score(team(unit(d.emote, 3), unit(d.emote, 1), unit(d.emote, 1)), team(unit(o.emote, 3), unit(o.emote, 1), unit(o.emote, 1)), 1);
    return { e: d.emote, s: s / (list.length - 1) };
  }).sort((a, b) => b.s - a.s);
  console.log(`era ${era}: ` + rows.map((r) => `${r.e} ${(r.s * 100).toFixed(0)}`).join('  '));
}

console.log('\n== random 6-emote lines per era: win rate of lines holding each emote');
let rng = 12345;
const rand = () => ((rng = (Math.imul(rng, 1103515245) + 12345) >>> 0) / 4294967296);
for (let era = 0; era < 4; era++) {
  const pool = VOD_ROSTER.filter((d) => d.era <= era);
  const wins = new Map<string, [number, number]>();
  for (let g = 0; g < 600; g++) {
    const mk = () => team(...Array.from({ length: 6 }, () => {
      const d = pool[Math.floor(rand() * pool.length)]!;
      const v = variantsOf(d.emote);
      const u = unit(d.emote, 1 + Math.floor(rand() * 3));
      if (v.length && rand() < 0.3) u.look = v[Math.floor(rand() * v.length)]!;
      return u;
    }));
    const a = mk(), b = mk();
    const r = runBattle(a, b, g);
    for (const [t, w] of [[a, r.winner === 0 ? 1 : r.winner === null ? 0.5 : 0], [b, r.winner === 1 ? 1 : r.winner === null ? 0.5 : 0]] as [Team, number][]) {
      for (const e of new Set(t.filter(Boolean).map((u) => u!.emote))) {
        const x = wins.get(e) ?? [0, 0];
        wins.set(e, [x[0] + w, x[1] + 1]);
      }
    }
  }
  const rows = [...wins].map(([e, [w, n]]) => ({ e, r: w / n })).sort((a, b) => b.r - a.r);
  console.log(`up to era ${era}: top ` + rows.slice(0, 6).map((x) => `${x.e} ${(x.r * 100).toFixed(0)}`).join(' ') + ' | bottom ' + rows.slice(-6).map((x) => `${x.e} ${(x.r * 100).toFixed(0)}`).join(' '));
}

console.log('\n== CPU lines: row round against column round (% the row wins)');
const rounds = [1, 3, 5, 7, 9];
console.log('         ' + rounds.map((r) => String(r).padStart(4)).join(''));
for (const r1 of rounds) {
  const cells = rounds.map((r2) => {
    let s = 0;
    for (let k = 0; k < 10; k++) s += score(cpuTeam(100 + k, r1).team, cpuTeam(200 + k, r2).team, 1);
    return `${(s * 10).toFixed(0).padStart(4)}`;
  });
  console.log(`round ${String(r1).padStart(2)} ` + cells.join(''));
}

console.log('\n== battle length (turns) for CPU lines');
for (const r of rounds) {
  const t: number[] = [];
  for (let k = 0; k < 40; k++) t.push(runBattle(cpuTeam(300 + k, r).team, cpuTeam(400 + k, r).team, k).turns);
  t.sort((a, b) => a - b);
  console.log(`round ${r}: median ${t[20]} turns, max ${t.at(-1)}`);
}
