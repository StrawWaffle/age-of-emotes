/**
 * What moved between two balance lab reports:
 *   npx tsx scripts/lab-diff.ts content/balance/lab-rules-2.json content/balance/lab-rules-3.json [--top 15] [--all]
 *
 * For emotes, items, duos, archetypes, matchups and the game-health numbers: old, new, the
 * change, and ± (two standard errors of the change, from both reports' ±), sorted by the
 * size of the change. A change bigger than its ± is marked "moved"; the rest could be noise.
 * Numbers without a ± (medians, the policy's share) are listed without a mark. --top N shows
 * the N biggest changes per group (default 15); --all shows every row.
 */
import { readFileSync } from 'node:fs';

type Metric = { group: string; key: string; value: number; se: number | null; unit: 'pt' | 'wins' | 'turns' };
type Json = Record<string, unknown> & {
  rules?: number; date?: string;
  emotes?: { key: string; diff: number; se: number }[];
  items?: { key: string; diff: number; se: number }[];
  duos?: { key: string; diff: number; se: number }[];
  cpu?: { wins: number };
  archetypes?: { id: string; name: string; wins: number; se: number; runs: number; match: number; vsPlans: number }[];
  matrix?: { ids: string[]; share: number[][]; se: number[][] };
  health?: Health;
};
type Rate = { n: number; won: number; se: number; wins: number };
type Health = {
  luck: { runs: number; mean: number; sd: number; se: number; won: number };
  upset: Record<string, { n: number; aWin: number; draw: number }>;
  policy: { evolved: { share: number }; all: { share: number } };
  snowball: Record<'fixed' | 'all', Record<'wonBoth' | 'lostOne' | 'lostBoth', Rate>>;
  battles: { n: number; median: number; p90: number; maxTurns: number };
  draws: { rate: number; se: number };
  seat?: { era: string; edge: number; se: number }[];
  deadShops: { open: number; view: number; opens: number; views: number };
};

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith('--') && !/^\d+$/.test(a));
if (files.length !== 2) {
  console.error('Usage: npx tsx scripts/lab-diff.ts <old.json> <new.json> [--top N] [--all]');
  process.exit(1);
}
const topAt = args.indexOf('--top');
const TOP = args.includes('--all') ? Infinity : topAt >= 0 ? Number(args[topAt + 1]) : 15;
const [oldJ, newJ] = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Json) as [Json, Json];

const pSe = (p: number, n: number) => (n > 1 ? Math.sqrt((p * (1 - p)) / n) : null);

function metrics(j: Json): Metric[] {
  const out: Metric[] = [];
  const add = (group: string, key: string, value: number, se: number | null, unit: Metric['unit'] = 'pt') => out.push({ group, key, value, se, unit });
  for (const e of j.emotes ?? []) add('Emotes (worth against their era and role)', e.key, e.diff, e.se);
  for (const i of j.items ?? []) add('Items', i.key, i.diff, i.se);
  for (const d of j.duos ?? []) add('Duos', d.key, d.diff, d.se);
  for (const a of j.archetypes ?? []) {
    add('Archetypes: wins per run', a.name, a.wins, a.se, 'wins');
    add('Archetypes: matches plan', a.name, a.match, null);
    add('Archetypes: share against other plans', a.name, a.vsPlans, null);
  }
  if (j.matrix) {
    const { ids, share, se } = j.matrix;
    ids.forEach((a, i) => ids.forEach((b, k) => { if (k > i) add('Matchups (row against column)', `${a} vs ${b}`, share[i]![k]!, se[i]![k]!); }));
  }
  if (j.cpu) add('Health', "The game's CPU: wins per run against the pool", j.cpu.wins, null, 'wins');
  const h = j.health;
  if (h) {
    add('Health', 'Best bot: wins per run', h.luck.mean, h.luck.se, 'wins');
    add('Health', 'Best bot: spread of wins (sd)', h.luck.sd, null, 'wins');
    add('Health', 'Best bot: runs won', h.luck.won, pSe(h.luck.won, h.luck.runs));
    for (const [k, v] of Object.entries(h.upset)) add('Health', `Upsets: ${k} (weak side's battles won)`, v.aWin, pSe(v.aWin, 2 * v.n));
    add('Health', "Policy's share of a run (evolved bots)", h.policy.evolved.share, null);
    add('Health', "Policy's share of a run (with random bots)", h.policy.all.share, null);
    for (const who of ['fixed', 'all'] as const) for (const k of ['wonBoth', 'lostOne', 'lostBoth'] as const) {
      const r = h.snowball[who][k];
      add('Health', `Snowball (${who === 'fixed' ? 'best bot' : 'all archetypes'}): runs won after ${k === 'wonBoth' ? 'winning rounds 1-2' : k === 'lostOne' ? 'losing round 1 or 2' : 'losing rounds 1 and 2'}`, r.won, r.se);
    }
    add('Health', 'Battle turns: median', h.battles.median, null, 'turns');
    add('Health', 'Battle turns: 90th percentile', h.battles.p90, null, 'turns');
    add('Health', 'Draws', h.draws.rate, h.draws.se);
    for (const s of h.seat ?? []) add('Health', `Seat edge, ${s.era}`, s.edge, s.se);
    add('Health', 'Dead opening shops', h.deadShops.open, pSe(h.deadShops.open, h.deadShops.opens));
    add('Health', 'Dead shops, all seen', h.deadShops.view, pSe(h.deadShops.view, h.deadShops.views));
  }
  return out;
}

const fmtAbs = (x: number, unit: Metric['unit']) => (unit === 'pt' ? (x * 100).toFixed(1) : unit === 'wins' ? x.toFixed(2) : x.toFixed(0));
const fmt = (x: number, unit: Metric['unit']) => `${x < 0 ? '−' : ''}${fmtAbs(Math.abs(x), unit)}`;
const fmtD = (x: number, unit: Metric['unit']) => `${x >= 0 ? '+' : '−'}${fmtAbs(Math.abs(x), unit)}`;

const a = metrics(oldJ), b = metrics(newJ);
const groups = [...new Set([...a, ...b].map((m) => m.group))];
console.log(`# Lab diff: ${files[0]} (rules ${oldJ.rules ?? '?'}, ${oldJ.date ?? '?'}) → ${files[1]} (rules ${newJ.rules ?? '?'}, ${newJ.date ?? '?'})\n`);
console.log('Points (pt) are percentage points; ± is two standard errors of the change. "moved" means the change is bigger than its ±.\n');
for (const g of groups) {
  const keys = [...new Set([...a, ...b].filter((m) => m.group === g).map((m) => m.key))];
  const rows = keys.map((k) => {
    const o = a.find((m) => m.group === g && m.key === k);
    const n = b.find((m) => m.group === g && m.key === k);
    const d = o && n ? n.value - o.value : null;
    const pm = o && n && o.se !== null && n.se !== null ? 2 * Math.sqrt(o.se ** 2 + n.se ** 2) : null;
    return { k, o, n, d, pm, unit: (n ?? o)!.unit };
  }).sort((x, y) => Math.abs(y.d ?? Infinity) - Math.abs(x.d ?? Infinity));
  const moved = rows.filter((r) => r.d !== null && r.pm !== null && Math.abs(r.d) > r.pm).length;
  console.log(`## ${g}${rows.some((r) => r.pm !== null) ? ` (${moved} of ${rows.length} moved)` : ''}\n`);
  console.log(`| | Old | New | Change | ± | |\n|---|---|---|---|---|---|`);
  for (const r of rows.slice(0, TOP)) {
    const unit = r.unit === 'pt' ? ' pt' : '';
    if (!r.o) { console.log(`| ${r.k} | — | ${fmt(r.n!.value, r.unit)}${unit} | | | new |`); continue; }
    if (!r.n) { console.log(`| ${r.k} | ${fmt(r.o.value, r.unit)}${unit} | — | | | gone |`); continue; }
    const mark = r.pm === null ? '' : Math.abs(r.d!) > r.pm ? 'moved' : '';
    console.log(`| ${r.k} | ${fmt(r.o.value, r.unit)} | ${fmt(r.n.value, r.unit)} | ${fmtD(r.d!, r.unit)}${unit} | ${r.pm === null ? '' : fmt(r.pm, r.unit)} | ${mark} |`);
  }
  if (rows.length > TOP) console.log(`\n(${rows.length - TOP} smaller changes not shown; --all shows them.)`);
  console.log('');
}
