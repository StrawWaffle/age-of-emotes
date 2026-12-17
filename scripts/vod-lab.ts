/**
 * The balance lab: `npm run lab` (options: --pop 16 --gens 30 --runs 6 --repeats 2
 * --eval 400 --luck 1000 --policy 8 --random 32 --matrix 4000 --samples 3000 --scale 1
 * --plans meta,yee,... --seed 1 --workers N --out content/balance --no-cpu-start --save-cpu).
 * About 3½ minutes on the 32-thread dev machine with the defaults.
 *
 * 1. Self-play evolution by plan. Each archetype in scripts/lab/plans.ts (Yee stack, Pepe
 *    stack, holiday classes, items, roll and merge, economy and freeze, tall front, and a
 *    free "meta" bot) is its own population of --pop bots, each a genome of wants evolved
 *    within its plan. All of them play whole runs against one shared pool, the lines the
 *    previous generation of every plan left, matched as the server matches (same round,
 *    closest record). Selection is within each plan, so one meta can't wipe the others out.
 *    The whole evolution runs --repeats times from different seeds: which plans come out on
 *    top varies between evolutions, and the report shows each one's numbers next to the total.
 * 2. Archetypes: each plan's best bots play --eval runs against the final pool (viability),
 *    and the plans' final lines fight each other by round, both seats (the matchup matrix).
 * 3. Game health: one fixed bot over --luck seeds (luck), every final bot and --random
 *    random bots --policy runs each (how much of a run the policy explains), single-battle
 *    upsets, snowballing, battle length, draws and dead shops.
 * 4. Paired tests over the final pool (scripts/lab/tests.ts): swap one emote of an era for
 *    another, give or take an item, put a duo side by side or apart, and fight the changed
 *    and unchanged lines against the same opponents with the same seeds.
 * 5. A report in content/balance/lab-rules-<VOD_RULES>.md, with the same numbers as JSON.
 *    Compare two of them with `npx tsx scripts/lab-diff.ts old.json new.json`.
 *
 * --scale multiplies every count (generations, runs, evaluation, luck, policy, matrix, samples) at once: 0.3 for a
 * quick look, 2 or more for tighter numbers. No player data and nothing leaves the machine.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { CPU_GENOME, DUOS, ERA_ROUND, MAX_TURNS, VOD_RULES, duoName } from '../src/sim/vod';
import { ITEM_IDS, ITEMS, VOD_ROSTER } from '../src/sim/vod-roster';
import { EMOTES, rng, type Line, type RunOut } from './lab/bot';
import { LATE, PLANS, fixPlan, fromGenome, pcross, pmutate, randomPGenome, type PGenome, type Plan, type PlanId, type PlanRunOut } from './lab/plans';
import type { Delta, Versus } from './lab/tests';
import type { Job } from './lab/worker';

const arg = (name: string, d: number) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const argS = (name: string, d: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : d; };
const SCALE = arg('scale', 1);
const sc = (n: number, min = 1) => Math.max(min, Math.round(n * SCALE));
const POP = arg('pop', 16);
const GENS = arg('gens', sc(30, 3));
const RUNS = arg('runs', sc(6, 2));
const SAMPLES = arg('samples', sc(3000, 100));
const EVAL = arg('eval', sc(400, 20));
const LUCK = arg('luck', sc(1000, 40));
const POLICY = arg('policy', sc(8, 3));
const RANDOM = arg('random', 32);
const MATRIX = arg('matrix', sc(4000, 100));
/** Independent evolutions: plans' fortunes vary between them, so verdicts need more than one. */
const REPEATS = arg('repeats', 2);
const SEED = arg('seed', 1);
const WORKERS = arg('workers', Math.max(1, availableParallelism() - 2));
const OUT = resolve(argS('out', 'content/balance'));
const ONLY = argS('plans', '').split(',').filter(Boolean);
const plans: Plan[] = ONLY.length ? PLANS.filter((p) => ONLY.includes(p.id)) : PLANS;
/**
 * Each population starts with the game's CPU genome (and a mutation of it) among its random
 * bots, so plans start from a sound shopper and evolution spends its time on the plan.
 * --no-cpu-start starts every bot random.
 */
const CPU_START = !process.argv.includes('--no-cpu-start');
/** --save-cpu: write the best meta bot to src/sim/cpu-genome.json, for the game's CPU lines. */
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
/** Sends a job to every worker; only call it when none is busy. */
async function broadcast(job: Job) {
  await Promise.all(workers.map((w) => new Promise<void>((res) => {
    const id = nextId++;
    waiting.set(id, () => res());
    idle.splice(idle.indexOf(w), 1);
    w.postMessage({ id, job });
  })));
}

const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
const strip = (out: PlanRunOut, rep: number) => out.lines.map(({ round, wins, lives, team, plan }) => ({ round, wins, lives, team, plan, rep }));
const fitness = (o: PlanRunOut) => o.wins + o.lives * 0.1;

/* ---- 1. evolution, one population per plan, one shared pool; --repeats independent times */
type History = { gen: number; avg: number; won: number; plans: Record<string, number> };
async function evolve(rep: number) {
  const r = rng(SEED + rep * 7919);
  let pops = new Map<PlanId, PGenome[]>(plans.map((p) => {
    const start = Array.from({ length: POP }, () => fixPlan(randomPGenome(r), p));
    if (CPU_START) { const c = fromGenome(CPU_GENOME, r); start[0] = fixPlan(c, p); if (POP > 1) start[1] = fixPlan(pmutate(c, r), p); }
    return [p.id, start];
  }));
  let prev: Line[] = [];
  let before: Line[] = [];
  let last: Line[] = [];
  let gen0: Line[] = [];
  const history: History[] = [];
  await broadcast({ t: 'pool', lines: [] });
  for (let gen = 0; gen < GENS; gen++) {
    const jobs = plans.flatMap((p, pi) => pops.get(p.id)!.flatMap((g, i) => Array.from({ length: RUNS }, (_, j) =>
      call<PlanRunOut>({ t: 'prun', g, plan: p.id, seed: (SEED * 1_000_003 + rep * 50_000_017 + gen * 100_003 + pi * 10_007 + i * 101 + j) >>> 0, search: true }))));
    const runs = await Promise.all(jobs);
    const lines = runs.flatMap((o) => strip(o, rep));
    const avg = runs.reduce((n, o) => n + o.wins, 0) / runs.length;
    const won = runs.filter((o) => o.wins >= 10).length / runs.length;
    const byPlan: Record<string, number> = {};
    const next = new Map<PlanId, PGenome[]>();
    plans.forEach((p, pi) => {
      const mine = runs.slice(pi * POP * RUNS, (pi + 1) * POP * RUNS);
      byPlan[p.id] = mine.reduce((n, o) => n + o.wins, 0) / mine.length;
      const genomes = pops.get(p.id)!;
      const fit = genomes.map((_, i) => mine.slice(i * RUNS, (i + 1) * RUNS).reduce((n, o) => n + fitness(o), 0) / RUNS);
      const ranked = genomes.map((g, i) => [g, fit[i]!] as const).sort((a, b) => b[1] - a[1]).map(([g]) => g);
      if (gen === GENS - 1) { next.set(p.id, ranked); return; }
      const keep = ranked.slice(0, Math.ceil(POP / 4));
      const parent = () => { const a = Math.floor(r() * ranked.length), b = Math.floor(r() * ranked.length); return ranked[Math.min(a, b)]!; };
      next.set(p.id, [...keep, ...Array.from({ length: POP - keep.length }, () => fixPlan(pmutate(pcross(parent(), parent(), r), r), p))]);
    });
    pops = next;
    history.push({ gen, avg, won, plans: byPlan });
    console.log(`${REPEATS > 1 ? `repeat ${rep + 1}, ` : ''}gen ${String(gen).padStart(2)}: average ${avg.toFixed(2)} wins, ${(won * 100).toFixed(0)}% won | ${plans.map((p) => `${p.id} ${byPlan[p.id]!.toFixed(1)}`).join(' ')}  (${secs()})`);
    if (gen === 0) gen0 = lines;
    // The next generation meets this one's lines and the one before's.
    await broadcast({ t: 'pool', lines: [...prev, ...lines] });
    before = prev;
    prev = lines;
    last = lines;
  }
  return { pops, pool: [...before, ...last], last, gen0, history };
}
const reps: Awaited<ReturnType<typeof evolve>>[] = [];
for (let k = 0; k < REPEATS; k++) reps.push(await evolve(k));
// The final pool: every repeat's last two generations, so the measurements meet all of them.
await broadcast({ t: 'pool', lines: reps.flatMap((x) => x.pool) });
const finalLines = reps.flatMap((x) => x.last);
await broadcast({ t: 'store', key: 'final', lines: finalLines });
await broadcast({ t: 'store', key: 'gen0', lines: reps.flatMap((x) => x.gen0) });
const history: History[] = reps[0]!.history.map((_, gen) => ({
  gen, avg: mean(reps.map((x) => x.history[gen]!.avg)), won: mean(reps.map((x) => x.history[gen]!.won)),
  plans: Object.fromEntries(plans.map((p) => [p.id, mean(reps.map((x) => x.history[gen]!.plans[p.id]!))])),
}));
const r = rng(SEED ^ 0x5eed);

/* ---- 2. each plan's best bots (from every repeat) against the final pool */
const TOP = Math.min(4, POP);
const PER = Math.ceil(EVAL / (TOP * REPEATS));
const evalRuns = new Map<PlanId, PlanRunOut[]>();
const evalByRep = new Map<PlanId, number[]>();
const genomeScores: { plan: Plan; g: PGenome; wins: number; rep: number }[] = [];
await Promise.all(plans.map(async (p, pi) => {
  const top = reps.flatMap((x, rep) => x.pops.get(p.id)!.slice(0, TOP).map((g) => ({ g, rep })));
  const outs = await Promise.all(top.flatMap(({ g }, i) => Array.from({ length: PER }, (_, j) =>
    call<PlanRunOut>({ t: 'prun', g, plan: p.id, seed: 2_000_000 + pi * 100_000 + i * 1000 + j, search: true }))));
  evalRuns.set(p.id, outs);
  top.forEach(({ g, rep }, i) => genomeScores.push({ plan: p, g, rep, wins: mean(outs.slice(i * PER, (i + 1) * PER).map((o) => o.wins)) }));
  evalByRep.set(p.id, reps.map((_, rep) => mean(outs.filter((_, k) => top[Math.floor(k / PER)]!.rep === rep).map((o) => o.wins))));
}));
console.log(`archetypes evaluated (${secs()})`);

/* ---- 3. game health */
// Luck: the best bot found, over many seeds.
const bestBot = [...genomeScores].sort((a, b) => b.wins - a.wins)[0]!;
const luckRuns = await Promise.all(Array.from({ length: LUCK }, (_, j) => call<PlanRunOut>({ t: 'prun', g: bestBot.g, plan: bestBot.plan.id, seed: 900_000 + j, search: true })));
// The policy's share: every final bot, and random ones, a few runs each.
const randomBots = Array.from({ length: RANDOM }, () => randomPGenome(r));
const policyBots: { kind: 'evolved' | 'random'; plan: Plan; g: PGenome }[] = [
  ...reps.flatMap((x) => plans.flatMap((p) => x.pops.get(p.id)!.map((g) => ({ kind: 'evolved' as const, plan: p, g })))),
  ...randomBots.map((g) => ({ kind: 'random' as const, plan: PLANS[0]!, g })),
];
const policyRuns = await Promise.all(policyBots.map((b, i) => Promise.all(Array.from({ length: POLICY }, (_, j) =>
  call<PlanRunOut>({ t: 'prun', g: b.g, plan: b.plan.id, seed: 3_000_000 + i * 1000 + j, search: true })))));
console.log(`luck and policy runs done (${secs()})`);
await broadcast({ t: 'store', key: 'best', lines: luckRuns.flatMap((o) => strip(o, -1)) });
await broadcast({ t: 'store', key: 'random', lines: policyRuns.filter((_, i) => policyBots[i]!.kind === 'random').flat().flatMap((o) => strip(o, -1)) });

/* ---- the matchup matrix (all repeats together, and each on its own) and single-battle upsets */
async function matrixOf(rep: number | undefined, n: number, seed: number) {
  const m: (Versus | null)[][] = plans.map(() => plans.map(() => null));
  const jobs: Promise<void>[] = [];
  plans.forEach((a, i) => plans.forEach((b, j) => {
    if (j <= i) return;
    jobs.push(call<Versus>({ t: 'vs', a: { set: 'final', plan: a.id, rep }, b: { set: 'final', plan: b.id, rep }, n, seed: seed + i * 100 + j }).then((v) => {
      m[i]![j] = v;
      m[j]![i] = { ...v, share: 1 - v.share, aWin: v.bWin, bWin: v.aWin };
    }));
  }));
  await Promise.all(jobs);
  return m;
}
const UPSET_N = MATRIX * 2;
const [matrix, repMatrices, [randomVsBest, gen0VsBest, poolVsBest], seat] = await Promise.all([
  matrixOf(undefined, MATRIX, 11_000),
  REPEATS > 1 ? Promise.all(reps.map((_, rep) => matrixOf(rep, MATRIX, 20_000 + rep * 1000))) : Promise.resolve([]),
  Promise.all([
    call<Versus>({ t: 'vs', a: { set: 'random' }, b: { set: 'best' }, n: UPSET_N, seed: 12_001 }),
    call<Versus>({ t: 'vs', a: { set: 'gen0' }, b: { set: 'best' }, n: UPSET_N, seed: 12_002 }),
    call<Versus>({ t: 'vs', a: { set: 'final' }, b: { set: 'best' }, n: UPSET_N, seed: 12_003 }),
  ]),
  // The seat edge: final lines against final lines, by era (the player is always side 0).
  Promise.all(ERA_ROUND.map((from, e) => call<Versus>({ t: 'vs', a: { set: 'final', from, to: (ERA_ROUND[e + 1] ?? 99) - 1 }, b: { set: 'final', from, to: (ERA_ROUND[e + 1] ?? 99) - 1 }, n: MATRIX, seed: 13_000 + e }))),
]);
console.log(`matrix done (${secs()})`);

/* ---- the CPU against the final pool */
const cpuOuts = await Promise.all(Array.from({ length: 200 }, (_, j) => call<RunOut>({ t: 'run', g: null, seed: 900_000 + j, search: true })));
const cpu = { wins: mean(cpuOuts.map((o) => o.wins)), won: cpuOuts.filter((o) => o.wins >= 10).length / cpuOuts.length };
const best = { wins: mean(luckRuns.map((o) => o.wins)), won: luckRuns.filter((o) => o.wins >= 10).length / luckRuns.length, duos: luckRuns.flatMap((o) => o.lines.flatMap((l) => l.duos)) };
console.log(`CPU shopper: ${cpu.wins.toFixed(2)} wins; best bot (${bestBot.plan.id}): ${best.wins.toFixed(2)} wins`);

/* ---- 4. paired tests */
const emotes = await Promise.all(EMOTES.map((e, i) => call<Delta>({ t: 'emote', key: e, n: SAMPLES, seed: 5000 + i })));
const items = await Promise.all(ITEM_IDS.map((it, i) => call<Delta>({ t: 'item', key: it, n: SAMPLES, seed: 7000 + i })));
const duos = await Promise.all(DUOS.map((d, i) => call<Delta>({ t: 'duo', a: d.a, b: d.b, n: SAMPLES, seed: 9000 + i })));
for (const w of workers) void w.terminate();
console.log(`paired tests done (${secs()})`);

/* ---- numbers */
function mean(xs: number[]) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; }
function sd(xs: number[]) { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0; }
const se = (xs: number[]) => (xs.length > 1 ? sd(xs) / Math.sqrt(xs.length) : 0);
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : 0; };
const share = (n: number, d: number) => (d ? n / d : 0);
const pSe = (p: number, n: number) => (n > 1 ? Math.sqrt((p * (1 - p)) / n) : 0);

/* archetypes */
const metaRuns = evalRuns.get('meta') ?? [];
const matchShare = (outs: PlanRunOut[], id: PlanId) => share(outs.reduce((n, o) => n + o.meets[id], 0), outs.reduce((n, o) => n + o.late, 0));
const archetypes = plans.map((p, i) => {
  const outs = evalRuns.get(p.id)!;
  const ws = outs.map((o) => o.wins);
  const st = outs.reduce((a, o) => ({ freezes: a.freezes + o.stats.freezes, opens: a.opens + o.stats.opens, deadOpens: a.deadOpens + o.stats.deadOpens, views: a.views + o.stats.views, deadViews: a.deadViews + o.stats.deadViews }), { freezes: 0, opens: 0, deadOpens: 0, views: 0, deadViews: 0 });
  const others = matrix[i]!.filter((v, j) => j !== i && v) as Versus[];
  const early = outs.flatMap((o) => o.lines.slice(0, 2).map((l) => l.outcome));
  return {
    id: p.id, name: p.name, rule: p.rule, goal: p.goal,
    runs: outs.length, wins: mean(ws), se: se(ws), won: share(outs.filter((o) => o.wins >= 10).length, outs.length),
    match: matchShare(outs, p.id),
    metaMatch: metaRuns.length ? matchShare(metaRuns, p.id) : null,
    earlyWin: share(early.filter((x) => x === 'win').length, early.length), earlyLoss: share(early.filter((x) => x === 'loss').length, early.length),
    freezes: st.freezes / outs.length, deadOpen: share(st.deadOpens, st.opens), deadView: share(st.deadViews, st.views),
    vsPlans: others.length ? mean(others.map((v) => v.share)) : 0.5,
    byRep: evalByRep.get(p.id)!,
    history: history.map((h) => h.plans[p.id]!),
  };
});
const topWins = Math.max(...archetypes.map((a) => a.wins));
const VIABLE = 1;
const viable = (a: (typeof archetypes)[number]) => a.wins >= topWins - VIABLE;
type Matrix = (Versus | null)[][];
const beatsIn = (m: Matrix, i: number, j: number) => { const v = m[i]![j]; return !!v && v.share - 2 * v.se > 0.5; };
const beats = (i: number, j: number) => beatsIn(matrix, i, j);
/** Plans that beat every other plan, and A > B > C > A cycles, each edge by more than two standard errors. */
function verdicts(m: Matrix) {
  const dominant = plans.filter((_, i) => plans.every((_, j) => j === i || beatsIn(m, i, j))).map((p) => p.id);
  const cycles: string[][] = [];
  for (let a = 0; a < plans.length; a++) for (let b = 0; b < plans.length; b++) for (let c = 0; c < plans.length; c++) {
    if (a < b && a < c && b !== c && beatsIn(m, a, b) && beatsIn(m, b, c) && beatsIn(m, c, a)) cycles.push([plans[a]!.id, plans[b]!.id, plans[c]!.id]);
  }
  return { dominant, cycles };
}
const { dominant, cycles } = verdicts(matrix);
const repVerdicts = repMatrices.map(verdicts);

/* health */
const luckWins = luckRuns.map((o) => o.wins);
const hist = Array.from({ length: 11 }, (_, k) => luckWins.filter((w) => w === k).length / luckWins.length);
function policyShare(groups: number[][]) {
  const M = mean(groups.map((g) => g.length));
  const within = mean(groups.map((g) => sd(g) ** 2));
  const between = Math.max(0, sd(groups.map(mean)) ** 2 - within / M);
  return { share: between + within > 0 ? between / (between + within) : 0, betweenSd: Math.sqrt(between), withinSd: Math.sqrt(within), bots: groups.length, runsEach: M };
}
const evolvedGroups = policyRuns.filter((_, i) => policyBots[i]!.kind === 'evolved').map((rs) => rs.map((o) => o.wins));
const allGroups = policyRuns.map((rs) => rs.map((o) => o.wins));
const randomWins = mean(policyRuns.filter((_, i) => policyBots[i]!.kind === 'random').flat().map((o) => o.wins));
function snowball(runs: PlanRunOut[]) {
  const two = runs.filter((o) => o.lines.length >= 2);
  const grp = (f: (a: string, b: string) => boolean) => {
    const g = two.filter((o) => f(o.lines[0]!.outcome, o.lines[1]!.outcome));
    const p = share(g.filter((o) => o.wins >= 10).length, g.length);
    return { n: g.length, won: p, se: pSe(p, g.length), wins: mean(g.map((o) => o.wins)) };
  };
  return {
    wonBoth: grp((a, b) => a === 'win' && b === 'win'),
    lostOne: grp((a, b) => a === 'loss' || b === 'loss'),
    lostBoth: grp((a, b) => a === 'loss' && b === 'loss'),
  };
}
const allRuns = [...[...evalRuns.values()].flat(), ...luckRuns];
const battles = allRuns.flatMap((o) => o.lines.map((l, k) => ({ round: l.round, outcome: l.outcome, turns: o.turns[k]! })));
const ERA_NAMES = ['Ancient', 'Igor', 'cyver', 'PRSEK'];
const eraOfRound = (round: number) => ERA_ROUND.filter((x) => round >= x).length - 1;
const byEra = ERA_NAMES.map((name, e) => {
  const bs = battles.filter((b) => eraOfRound(b.round) === e);
  const t = bs.map((b) => b.turns);
  return { era: name, rounds: `${ERA_ROUND[e]}${e < 3 ? `–${ERA_ROUND[e + 1]! - 1}` : '+'}`, n: bs.length, median: quantile(t, 0.5), p90: quantile(t, 0.9), draws: share(bs.filter((b) => b.outcome === 'draw').length, bs.length) };
});
const allTurns = battles.map((b) => b.turns);
const drawRate = share(battles.filter((b) => b.outcome === 'draw').length, battles.length);
const totals = allRuns.reduce((a, o) => ({ opens: a.opens + o.stats.opens, deadOpens: a.deadOpens + o.stats.deadOpens, views: a.views + o.stats.views, deadViews: a.deadViews + o.stats.deadViews }), { opens: 0, deadOpens: 0, views: 0, deadViews: 0 });
const health = {
  luck: { plan: bestBot.plan.id, runs: luckRuns.length, mean: mean(luckWins), sd: sd(luckWins), se: se(luckWins), won: best.won, hist, p10: quantile(luckWins, 0.1), p90: quantile(luckWins, 0.9) },
  upset: { randomVsBest, gen0VsBest, poolVsBest },
  policy: { evolved: policyShare(evolvedGroups), all: policyShare(allGroups), randomWins },
  snowball: { fixed: snowball(luckRuns), all: snowball(allRuns) },
  battles: { n: battles.length, median: quantile(allTurns, 0.5), p90: quantile(allTurns, 0.9), maxTurns: share(allTurns.filter((t) => t >= MAX_TURNS).length, allTurns.length), byEra },
  draws: { rate: drawRate, se: pSe(drawRate, battles.length) },
  seat: ERA_NAMES.map((era, e) => ({ era, n: 2 * seat[e]!.n, side0: seat[e]!.side0, side1: seat[e]!.side1, edge: seat[e]!.side0 - seat[e]!.side1, se: Math.sqrt((seat[e]!.side0 + seat[e]!.side1) / Math.max(1, 2 * seat[e]!.n)) })),
  deadShops: { open: share(totals.deadOpens, totals.opens), view: share(totals.deadViews, totals.views), opens: totals.opens, views: totals.views },
};

/* ---- what the final lines hold */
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
  const m = peers.reduce((n, x) => n + x.diff, 0) / peers.length;
  return { ...d, era: def.era, role: def.role, raw: d.diff, diff: d.diff - m };
});

/* ---- the report */
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;
const verdict = (d: Delta, edge = 0.04) => (d.diff - 2 * d.se > edge ? 'strong' : d.diff + 2 * d.se < -edge ? 'weak' : '');
const date = new Date().toISOString().slice(0, 10);
const name = (id: string) => plans.find((p) => p.id === id)!.name;

let md = `# Balance lab, rules ${VOD_RULES}\n\n`;
md += `Made by \`npm run lab\` on ${date}: ${plans.length} archetypes of ${POP} bots, ${GENS} generations, ${RUNS} runs each per generation, evolved ${REPEATS === 1 ? 'once' : `${REPEATS} times independently`}; `;
md += `${EVAL} runs per archetype to judge it, ${LUCK} runs of one bot for luck, ${POLICY} runs each of ${policyBots.length} bots for the policy's share, `;
md += `${MATRIX} paired lines per matchup, ${SAMPLES} paired battles per emote, item and duo test, seed ${SEED}. `;
md += CPU_START ? `Every population started with the game's CPU genome and a mutation of it among random bots. ` : `Every bot started random. `;
md += `Simulated players only; no player data. How it works is at the top of \`scripts/vod-lab.ts\`; the archetypes are in \`scripts/lab/plans.ts\`.\n\n`;

md += `## How the bots did\n\nAverage wins per run (out of 10) against the generation before, all archetypes together and each on its own; the share of runs that reached 10 wins${REPEATS > 1 ? `; averaged over the ${REPEATS} evolutions` : ''}.\n\n`;
md += `| Generation | Average | Runs won | ${plans.map((p) => p.id).join(' | ')} |\n|---|---|---|${plans.map(() => '---|').join('')}\n`;
for (const h of history.filter((_, i) => i % Math.max(1, Math.floor(GENS / 8)) === 0 || i === GENS - 1)) md += `| ${h.gen} | ${h.avg.toFixed(2)} | ${pct(h.won)} | ${plans.map((p) => h.plans[p.id]!.toFixed(1)).join(' | ')} |\n`;
md += `\nAgainst the final pool (the last two generations of every archetype${REPEATS > 1 ? ' in every evolution' : ''}), **the game's CPU (the genome in \`src/sim/cpu-genome.json\`) averages ${cpu.wins.toFixed(2)} wins** (${pct(cpu.won)} of runs won), `;
md += `and **the best evolved bot (${name(bestBot.plan.id)}) ${best.wins.toFixed(2)}** (${pct(best.won)}). The pool mixes every plan, strong and weak, so it is easier than a pool of only the best plan.\n\n`;

md += `## Archetypes\n\nEach archetype's ${TOP} best bots${REPEATS > 1 ? ' from each evolution' : ''}, ${PER * TOP * REPEATS} runs in all against the final pool. *Wins*: average wins per run, ± two standard errors${REPEATS > 1 ? '; *by evolution*: the same for the bots of each evolution, which shows how much a plan\'s fortune depends on how its evolution went' : ''}. `;
md += `*Matches plan*: the share of its lines from round ${LATE} on (the cyver era) that meet the plan's goal; *meta*: the same share for the free meta bot's lines, for comparison. `;
md += `*Rounds 1–2*: the share of its first two battles it won and lost. *Vs plans*: its average share of points against the other archetypes in the matrix below. *Frozen*: offers and items it carried frozen into the next turn, per run. `;
md += `*Dead shops*: the share of shops (opening shop; every shop seen with gold to buy) offering nothing it wants above its bar. `;
md += `*Viable* means within ${VIABLE} win per run of the best archetype.\n\n`;
md += `| Archetype | Wins | ± |${REPEATS > 1 ? ' By evolution |' : ''} Runs won | Matches plan | meta | Rounds 1–2 won; lost | Vs plans | Frozen | Dead shops | Viable |\n|---|---|---|${REPEATS > 1 ? '---|' : ''}---|---|---|---|---|---|---|---|\n`;
for (const a of [...archetypes].sort((x, y) => y.wins - x.wins)) {
  md += `| ${a.name} | ${a.wins.toFixed(2)} | ${(2 * a.se).toFixed(2)} |${REPEATS > 1 ? ` ${a.byRep.map((w) => w.toFixed(1)).join(' / ')} |` : ''} ${pct(a.won)} | ${a.id === 'meta' ? '—' : pct(a.match)} | ${a.id === 'meta' || a.metaMatch === null ? '—' : pct(a.metaMatch)} | ${pct(a.earlyWin)}; ${pct(a.earlyLoss)} | ${pct(a.vsPlans)} | ${a.freezes.toFixed(1)} | ${pct(a.deadOpen)}; ${pct(a.deadView)} | ${viable(a) ? 'yes' : 'no'} |\n`;
}
md += `\nThe plans and their goals:\n\n`;
for (const p of plans) md += `- **${p.name}**: ${p.rule}${p.id === 'meta' ? '' : ` Goal: ${p.goal}.`}\n`;

md += `\n## Matchups\n\nThe row archetype's share of points against the column archetype: final-generation lines from the same round, `;
md += `each pair fought from both seats, ${MATRIX} pairs a cell. Rounds are drawn by how many lines both have there, so late rounds count less. `;
md += `**Bold** means the row wins the matchup by more than two standard errors (about ±${(2 * mean(matrix.flat().filter((v): v is Versus => !!v).map((v) => v.se)) * 100).toFixed(1)} points here).\n\n`;
md += `| | ${plans.map((p) => p.id).join(' | ')} |\n|---|${plans.map(() => '---|').join('')}\n`;
plans.forEach((p, i) => { md += `| ${p.id} | ${plans.map((_, j) => (i === j ? '—' : beats(i, j) ? `**${pct(matrix[i]![j]!.share)}**` : pct(matrix[i]![j]!.share))).join(' | ')} |\n`; });
md += `\n- Dominant plan (beats every other one): ${dominant.length ? dominant.map(name).join(', ') : 'none'}.\n`;
md += `- Rock-paper-scissors cycles (A beats B beats C beats A, each by more than two standard errors): ${cycles.length ? cycles.map((c) => c.join(' > ') + ` > ${c[0]}`).join('; ') : 'none'}.\n`;
repVerdicts.forEach((v, k) => {
  md += `- Evolution ${k + 1} alone: dominant ${v.dominant.length ? v.dominant.map(name).join(', ') : 'none'}; cycles ${v.cycles.length ? v.cycles.map((c) => c.join(' > ') + ` > ${c[0]}`).join('; ') : 'none'}.\n`;
});

const sb = health.snowball;
md += `\n## Game health\n\n### Luck against skill\n\n`;
md += `- **One bot, many seeds.** The best bot (${name(bestBot.plan.id)}) over ${LUCK} runs: ${health.luck.mean.toFixed(2)} wins on average, standard deviation ${health.luck.sd.toFixed(2)}, `;
md += `10th to 90th percentile ${health.luck.p10} to ${health.luck.p90} wins; ${pct(health.luck.won)} of its runs reach 10.\n\n`;
md += `  | Wins | ${hist.map((_, k) => k).join(' | ')} |\n  |---|${hist.map(() => '---|').join('')}\n  | Runs | ${hist.map((h) => pct(h)).join(' | ')} |\n\n`;
md += `- **Upsets in one battle** (same round, either seat): a random bot's line beats the best bot's line in ${pct1(randomVsBest.aWin)} of battles (draws ${pct1(randomVsBest.draw)}); `;
md += `a generation-0 line in ${pct1(gen0VsBest.aWin)}; an average line of the final pool in ${pct1(poolVsBest.aWin)} (draws ${pct1(poolVsBest.draw)}). `;
md += `Random bots die early, so their battles are mostly in the first rounds.\n`;
md += `- **How much of a run the policy explains**: of the variance in one run's wins, the share that is down to which bot played it. `;
md += `Among the ${health.policy.evolved.bots} evolved bots: ${pct(health.policy.evolved.share)} (spread between bots ${health.policy.evolved.betweenSd.toFixed(2)} wins, within a bot ${health.policy.evolved.withinSd.toFixed(2)}). `;
md += `With ${RANDOM} random bots added (they average ${health.policy.randomWins.toFixed(2)} wins): ${pct(health.policy.all.share)}. ${POLICY} runs a bot, so these are rough.\n`;
md += `\n### Snowballing\n\nP(run reaches 10 wins) by the first two rounds, ± two standard errors.\n\n| First two rounds | Best bot: runs | Won | Avg wins | All archetypes: runs | Won | Avg wins |\n|---|---|---|---|---|---|---|\n`;
for (const [label, k] of [['won both', 'wonBoth'], ['lost at least one', 'lostOne'], ['lost both', 'lostBoth']] as const) {
  const f = sb.fixed[k], a = sb.all[k];
  md += `| ${label} | ${f.n} | ${pct(f.won)} ± ${pct(2 * f.se)} | ${f.wins.toFixed(2)} | ${a.n} | ${pct(a.won)} ± ${pct(2 * a.se)} | ${a.wins.toFixed(2)} |\n`;
}
md += `\nA lost round also costs the win itself, so some gap is built in; the matchmaker then pairs a worse record with worse lines, which pulls the other way.\n`;
md += `\n### Battles\n\n${health.battles.n} battles from the archetype and luck runs. Turns: median ${health.battles.median}, 90th percentile ${health.battles.p90}; `;
md += `${pct1(health.battles.maxTurns)} reach the ${MAX_TURNS}-turn limit. Draws: ${pct1(health.draws.rate)} ± ${pct1(2 * health.draws.se)}.\n\n`;
md += `| Rounds | Era | Battles | Median turns | 90th percentile | Draws |\n|---|---|---|---|---|---|\n`;
for (const e of byEra) md += `| ${e.rounds} | ${e.era} | ${e.n} | ${e.median} | ${e.p90} | ${pct1(e.draws)} |\n`;
md += `\n### Seats\n\nThe player's line is always side 0 (\`finishRound\`), the saved line side 1. Final lines against final lines from the same era, ${MATRIX} pairs fought from both seats; *edge* is side 0's wins minus side 1's, in points of all battles, ± two standard errors.\n\n| Era | Battles | Side 0 wins | Side 1 wins | Edge | ± |\n|---|---|---|---|---|---|\n`;
for (const x of health.seat) md += `| ${x.era} | ${x.n} | ${pct1(x.side0)} | ${pct1(x.side1)} | ${signed(x.edge)} | ${(2 * x.se * 100).toFixed(1)} |\n`;
md += `\n### Dead shops\n\nAll archetypes together: ${pct(health.deadShops.open)} of opening shops and ${pct(health.deadShops.view)} of all shops seen with gold to buy offered nothing above the bot's bar (per archetype in the table above). `;
md += `The bar is evolved, so a bot that learned to wait for better offers sees more dead shops.\n\n`;

md += `## Emotes\n\n*Worth*: percentage points of battles won when this emote takes the place of another emote of its era and role in an evolved line `;
md += `(same place, copies, item and gains), against the same opponents with the same seeds, then compared with the average of its era and role: `;
md += `0 is an average emote of its kind. ± is two standard errors. *Picked*: the share of final-generation lines, from the round its era opens, that hold it. `;
md += `A *strong* or *weak* mark means the worth is more than 4 points from 0 even at the edge of ±. Lines come from every archetype, so plan emotes are picked more than a single meta would.\n\n`;
for (let era = 0; era < 4; era++) {
  md += `### ${ERA_NAMES[era]}\n\n| Emote | Role | Worth | ± | Picked | |\n|---|---|---|---|---|---|\n`;
  for (const d of relative.filter((d) => d.era === era).sort((a, b) => b.diff - a.diff)) md += `| ${d.key} | ${ROLE[d.role]} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} | ${pct(pickRate.get(d.key)!)} | ${verdict(d)} |\n`;
  md += '\n';
}
md += `## Items\n\n*Worth*: points gained when a random emote of an evolved line holds the item instead of nothing.\n\n| Item | Effect | Worth | ± |\n|---|---|---|---|\n`;
for (const d of [...items].sort((a, b) => b.diff - a.diff)) md += `| ${d.key} | ${ITEMS.find((i) => i.id === d.key)!.text} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} |\n`;
md += `\n## Duos\n\n*Worth*: points gained by standing the pair side by side rather than one slot apart, in evolved lines.\n\n| Duo | Worth | ± | Times the best bot formed it in ${LUCK} runs |\n|---|---|---|---|\n`;
for (const d of duos) md += `| ${d.key} | ${signed(d.diff)} | ${(2 * d.se * 100).toFixed(1)} | ${best.duos.filter((x) => x === d.key).length} |\n`;
md += `\n## Limits\n\n- Each plan is a fixed bias plus a few shop rules. A human playing the same plan would adapt it to the shop; these bots commit to it, so a plan's numbers are a floor.\n`;
md += `- The archetypes' share of the pool is equal by construction, which real players won't be. A plan's numbers depend on what else is in the pool.\n`;
if (REPEATS > 1) {
  const gap = [...archetypes].map((a) => ({ a, d: Math.max(...a.byRep) - Math.min(...a.byRep) })).sort((x, y) => y.d - x.d)[0]!;
  md += `- The ± values cover the sampling of runs and battles, not how evolution went. The ${REPEATS} evolutions disagree on a plan's wins by up to ${gap.d.toFixed(1)} per run (${gap.a.name}), so read a plan's place in the order, and a dominant plan in one evolution, with that in mind. Compare reports made with the same seed and options; more \`--repeats\` narrows it.\n`;
}
md += `- Worth is measured in the lines these bots build. An emote that only shines in a plan no archetype covers looks weaker than it is.\n`;
md += `- Real players will play differently. Once the beta has enough runs, compare with the balance page on the server (\`/api/admin/balance\`).\n`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `lab-rules-${VOD_RULES}.md`), md);
const r2 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]));
writeFileSync(join(OUT, `lab-rules-${VOD_RULES}.json`), JSON.stringify({
  rules: VOD_RULES, date, pop: POP, gens: GENS, runs: RUNS, samples: SAMPLES, eval: EVAL, luck: LUCK, policy: POLICY, matrixN: MATRIX, seed: SEED,
  history, cpu, best: { plan: bestBot.plan.id, wins: best.wins, won: best.won },
  archetypes, matrix: { ids: plans.map((p) => p.id), share: matrix.map((row) => row.map((v) => (v ? v.share : 0.5))), se: matrix.map((row) => row.map((v) => (v ? v.se : 0))) },
  dominant, cycles, repeats: REPEATS, byEvolution: repVerdicts.map((v, k) => ({ ...v, matrix: repMatrices[k]!.map((row) => row.map((x) => (x ? x.share : 0.5))) })), health,
  emotes: relative.map((d) => ({ ...d, picked: pickRate.get(d.key) })), items,
  duos: duos.map((d, i) => ({ ...d, formed: best.duos.filter((x) => x === duoName(DUOS[i]!)).length })),
  genome: bestBot.g,
}, null, 1));
if (SAVE_CPU) {
  // The CPU shops with the game's botShop, which reads only the base genes (no freezing, no
  // item fit, no looks), so it takes the best free (meta) bot's base genes.
  const metaBest = genomeScores.filter((s) => s.plan.id === 'meta').sort((a, b) => b.wins - a.wins)[0]?.g ?? bestBot.g;
  const g = metaBest;
  writeFileSync(resolve('src/sim/cpu-genome.json'), JSON.stringify({ val: r2(g.val), pos: r2(g.pos), item: r2(g.item), merge: +g.merge.toFixed(2), keep: +g.keep.toFixed(2), giga: +g.giga.toFixed(2), bar: +g.bar.toFixed(2) }, null, 1) + '\n');
  console.log('Wrote src/sim/cpu-genome.json: the CPU now plays the best meta bot.');
  // CPU opponents' personalities: each plan's best bot, all genes (cpuTeam in src/sim/vod.ts).
  const byPlan: Record<string, unknown> = {};
  for (const p of plans) {
    const top = genomeScores.filter((s) => s.plan.id === p.id).sort((a, b) => b.wins - a.wins)[0];
    if (!top) continue;
    const q = top.g;
    byPlan[p.id] = { val: r2(q.val), pos: r2(q.pos), item: r2(q.item), merge: +q.merge.toFixed(2), keep: +q.keep.toFixed(2), giga: +q.giga.toFixed(2), bar: +q.bar.toFixed(2), freeze: +q.freeze.toFixed(2), fit: r2(q.fit), hol: r2(q.hol), wins: +top.wins.toFixed(2) };
  }
  writeFileSync(resolve('src/sim/cpu-plans.json'), JSON.stringify(byPlan) + '\n');
  console.log(`Wrote src/sim/cpu-plans.json: ${Object.keys(byPlan).length} CPU personalities.`);
}
console.log(`Wrote ${join(OUT, `lab-rules-${VOD_RULES}.md`)} in ${secs()}`);
