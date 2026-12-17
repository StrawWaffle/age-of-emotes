/**
 * The balance lab: `npm run lab` (options: --pop 48 --gens 30 --runs 6 --samples 2000
 * --seed 1 --workers N --out content/balance).
 *
 * 1. Self-play evolution. A population of bots, each a genome of wants (scripts/lab/bot.ts),
 *    plays whole runs against the lines the previous generation left, matched as the server
 *    matches (same round, closest record). The bots that win most are kept, crossed and
 *    mutated. Over the generations they find what wins, the way players would.
 * 2. Paired tests over the last generation's lines (scripts/lab/tests.ts): swap one emote of
 *    an era for another, give or take an item, put a duo side by side or apart, and fight the
 *    changed and unchanged lines against the same opponents with the same seeds. The
 *    difference is that emote's, item's or duo's worth in the lines people would actually build.
 * 3. A report in content/balance/lab-rules-<VOD_RULES>.md, with the same numbers as JSON.
 *
 * No player data and nothing leaves the machine; it only runs the game's own rules.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { DUOS, ERA_ROUND, VOD_RULES, duoName } from '../src/sim/vod';
import { ITEM_IDS, ITEMS, VOD_ROSTER } from '../src/sim/vod-roster';
import { EMOTES, cross, mutate, randomGenome, rng, type Genome, type Line, type RunOut } from './lab/bot';
import type { Delta } from './lab/tests';
import type { Job } from './lab/worker';

const arg = (name: string, d: number) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const argS = (name: string, d: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : d; };
const POP = arg('pop', 48);
const GENS = arg('gens', 30);
const RUNS = arg('runs', 6);
const SAMPLES = arg('samples', 2000);
const SEED = arg('seed', 1);
const WORKERS = arg('workers', Math.max(1, availableParallelism() - 2));
const OUT = resolve(argS('out', 'content/balance'));
/** --save-cpu: write the best bot to src/sim/cpu-genome.json, for the game's CPU lines. */
const SAVE_CPU = process.argv.includes('--save-cpu');

/* ---- workers */
const workers = Array.from({ length: WORKERS }, () => new Worker(new URL('./lab/worker.ts', import.meta.url), { execArgv: ['--import', 'tsx'] }));
const waiting = new Map<number, (v: unknown) => void>();
let nextId = 1;
const idle: Worker[] = [...workers];
const queue: { id: number; job: Job }[] = [];
for (const w of workers) w.on('message', ({ id, out }) => { waiting.get(id)!(out); waiting.delete(id); idle.push(w); pump(); });
function pump() { while (idle.length && queue.length) idle.pop()!.postMessage(queue.shift()!); }
const call = <T>(job: Job): Promise<T> => new Promise((res) => { const id = nextId++; waiting.set(id, res as (v: unknown) => void); queue.push({ id, job }); pump(); });
async function setPool(lines: Line[]) {
  await Promise.all(workers.map((w) => new Promise<void>((res) => {
    const id = nextId++;
    waiting.set(id, () => res());
    idle.splice(idle.indexOf(w), 1);
    w.postMessage({ id, job: { t: 'pool', lines } });
  })));
}

/* ---- evolution */
const r = rng(SEED);
let genomes: Genome[] = Array.from({ length: POP }, () => randomGenome(r));
let prev: Line[] = [];
let lastLines: Line[] = [];
const history: { gen: number; avg: number; best: number; won: number }[] = [];
const t0 = Date.now();

const strip = (out: RunOut) => out.lines.map(({ round, wins, lives, team }) => ({ round, wins, lives, team }));

for (let gen = 0; gen < GENS; gen++) {
  const runs = await Promise.all(genomes.flatMap((g, i) => Array.from({ length: RUNS }, (_, j) =>
    call<RunOut>({ t: 'run', g, seed: (SEED * 1_000_003 + gen * 10_007 + i * 101 + j) >>> 0, search: true }))));
  const fit = genomes.map((_, i) => {
    const mine = runs.slice(i * RUNS, (i + 1) * RUNS);
    return mine.reduce((n, o) => n + o.wins + o.lives * 0.1, 0) / RUNS;
  });
  const lines = runs.flatMap(strip);
  const avg = runs.reduce((n, o) => n + o.wins, 0) / runs.length;
  const won = runs.filter((o) => o.wins >= 10).length / runs.length;
  history.push({ gen, avg, best: Math.max(...fit), won });
  console.log(`gen ${String(gen).padStart(2)}: average ${avg.toFixed(2)} wins, ${(won * 100).toFixed(0)}% of runs won, best bot ${Math.max(...fit).toFixed(2)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  // The next generation meets this one's lines and the one before's.
  await setPool([...prev, ...lines]);
  prev = lines;
  lastLines = lines;
  const ranked = genomes.map((g, i) => [g, fit[i]!] as const).sort((a, b) => b[1] - a[1]).map(([g]) => g);
  if (gen === GENS - 1) { genomes = ranked; break; }
  const keep = ranked.slice(0, Math.ceil(POP / 4));
  const pickParent = () => { const a = Math.floor(r() * ranked.length), b = Math.floor(r() * ranked.length); return ranked[Math.min(a, b)]!; };
  genomes = [...keep, ...Array.from({ length: POP - keep.length }, () => mutate(cross(pickParent(), pickParent(), r), r))];
}

/* ---- the pool everyone is measured in: the last two generations (already in the workers) */
const finalLines = lastLines;

/* ---- how the game's CPU and the best bot do against it */
const vs = async (g: Genome | null, n: number) => {
  const outs = await Promise.all(Array.from({ length: n }, (_, j) => call<RunOut>({ t: 'run', g, seed: 900_000 + j, search: true })));
  return { wins: outs.reduce((a, o) => a + o.wins, 0) / n, won: outs.filter((o) => o.wins >= 10).length / n, duos: outs.flatMap((o) => o.lines.flatMap((l) => l.duos)) };
};
const cpu = await vs(null, 200);
const best = await vs(genomes[0]!, 200);
console.log(`CPU shopper: ${cpu.wins.toFixed(2)} wins; best bot: ${best.wins.toFixed(2)} wins`);

/* ---- paired tests */
const emotes = await Promise.all(EMOTES.map((e, i) => call<Delta>({ t: 'emote', key: e, n: SAMPLES, seed: 5000 + i })));
const items = await Promise.all(ITEM_IDS.map((it, i) => call<Delta>({ t: 'item', key: it, n: SAMPLES, seed: 7000 + i })));
const duos = await Promise.all(DUOS.map((d, i) => call<Delta>({ t: 'duo', a: d.a, b: d.b, n: SAMPLES, seed: 9000 + i })));
for (const w of workers) void w.terminate();

/* ---- what the evolved lines hold */
const pickRate = new Map<string, number>();
for (const e of EMOTES) {
  const era = VOD_ROSTER.find((d) => d.emote === e)!.era;
  const open = finalLines.filter((l) => l.round >= ERA_ROUND[era]!);
  const has = open.filter((l) => l.team.some((u) => u?.emote === e));
  pickRate.set(e, open.length ? has.length / open.length : 0);
}

/* ---- worth against the average emote of the same era and role */
const ROLE = { melee: 'melee', ranged: 'ranged', heavy: 'tank' } as const;
const relative = emotes.map((d) => {
  const def = VOD_ROSTER.find((x) => x.emote === d.key)!;
  const peers = emotes.filter((x) => { const p = VOD_ROSTER.find((y) => y.emote === x.key)!; return p.era === def.era && p.role === def.role; });
  const mean = peers.reduce((n, x) => n + x.diff, 0) / peers.length;
  return { ...d, era: def.era, role: def.role, raw: d.diff, diff: d.diff - mean };
});

/* ---- the report */
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;
const verdict = (d: Delta, edge = 0.04) => (d.diff - 2 * d.se > edge ? 'strong' : d.diff + 2 * d.se < -edge ? 'weak' : '');
const ERA_NAMES = ['Ancient', 'Igor', 'cyver', 'PRSEK'];
const date = new Date().toISOString().slice(0, 10);

let md = `# Balance lab, rules ${VOD_RULES}\n\n`;
md += `Made by \`npm run lab\` on ${date}: ${POP} bots, ${GENS} generations, ${RUNS} runs each per generation, ${SAMPLES} paired battles per test, seed ${SEED}. `;
md += `Simulated players only; no player data. How it works is at the top of \`scripts/vod-lab.ts\`.\n\n`;
md += `## How the bots did\n\nAverage wins per run (out of 10) against the generation before; the share of runs that reached 10 wins.\n\n| Generation | Average wins | Runs won |\n|---|---|---|\n`;
for (const h of history.filter((_, i) => i % Math.max(1, Math.floor(GENS / 10)) === 0 || i === GENS - 1)) md += `| ${h.gen} | ${h.avg.toFixed(2)} | ${pct(h.won)} |\n`;
md += `\nAgainst the last generation's lines, **the game's CPU (the genome in \`src/sim/cpu-genome.json\`) averages ${cpu.wins.toFixed(2)} wins** (${pct(cpu.won)} of runs won), and **the best evolved bot ${best.wins.toFixed(2)}** (${pct(best.won)}).\n\n`;
md += `## Emotes\n\n*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line `;
md += `(same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: `;
md += `0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of lines, from the round its era opens, that hold it. `;
md += `A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±.\n\n`;
for (let era = 0; era < 4; era++) {
  md += `### ${ERA_NAMES[era]}\n\n| Emote | Role | Worth | ± | Picked | |\n|---|---|---|---|---|---|\n`;
  for (const d of relative.filter((d) => d.era === era).sort((a, b) => b.diff - a.diff)) md += `| ${d.key} | ${ROLE[d.role]} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} | ${pct(pickRate.get(d.key)!)} | ${verdict(d)} |\n`;
  md += '\n';
}
md += `## Items\n\n*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.\n\n| Item | Effect | Worth | ± |\n|---|---|---|---|\n`;
for (const d of [...items].sort((a, b) => b.diff - a.diff)) md += `| ${d.key} | ${ITEMS.find((i) => i.id === d.key)!.text} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} |\n`;
md += `\n## Duos\n\n*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.\n\n| Duo | Worth | ± | Times the best bot formed it in 200 runs |\n|---|---|---|---|\n`;
for (const d of duos) md += `| ${d.key} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} | ${best.duos.filter((x) => x === d.key).length} |\n`;
md += `\n## Limits\n\n- The bots never freeze shop offers and judge items by a single want each, so freeze-heavy and item-heavy plans are under-explored.\n`;
md += `- Worth is measured in the lines these bots build. An emote that only shines in a plan they never found looks weaker than it is.\n`;
md += `- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (\`/api/admin/balance\`).\n`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `lab-rules-${VOD_RULES}.md`), md);
writeFileSync(join(OUT, `lab-rules-${VOD_RULES}.json`), JSON.stringify({ rules: VOD_RULES, date, pop: POP, gens: GENS, runs: RUNS, samples: SAMPLES, seed: SEED, history, cpu: { wins: cpu.wins, won: cpu.won }, best: { wins: best.wins, won: best.won }, emotes: relative.map((d) => ({ ...d, picked: pickRate.get(d.key) })), items, duos: duos.map((d, i) => ({ ...d, formed: best.duos.filter((x) => x === duoName(DUOS[i]!)).length })), genome: genomes[0] }, null, 1));
if (SAVE_CPU) {
  const g = genomes[0]!;
  const r2 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  writeFileSync(resolve('src/sim/cpu-genome.json'), JSON.stringify({ val: r2(g.val), pos: r2(g.pos), item: r2(g.item), merge: +g.merge.toFixed(2), keep: +g.keep.toFixed(2), giga: +g.giga.toFixed(2), bar: +g.bar.toFixed(2) }, null, 1) + '\n');
  console.log('Wrote src/sim/cpu-genome.json: the CPU now plays the best bot.');
}
console.log(`Wrote ${join(OUT, `lab-rules-${VOD_RULES}.md`)} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
