// The balance numbers: how lines with each emote, item and class did in VOD online,
// from the battles the server counted (vod_battles, vod_lines). Read on the admin page
// (server/admin.ts) or with `npx tsx scripts/vod-report.ts <data dir>`.
import { TeamSchema, VOD_RULES } from '../src/sim/vod';
import { vodDef } from '../src/sim/vod-roster';
import type { Db } from './db';

/** Rounds grouped by the eras open in the shop. */
export const STAGES = [
  { name: 'Rounds 1-2', from: 1, to: 2 },
  { name: 'Rounds 3-4', from: 3, to: 4 },
  { name: 'Rounds 5-6', from: 5, to: 6 },
  { name: 'Rounds 7+', from: 7, to: 999 },
] as const;

export type Tally = { battles: number; wins: number; losses: number; draws: number };
export type Row = { key: string; all: Tally; stages: Tally[] };
export type Report = {
  rules: number;
  vs: 'all' | 'player' | 'cpu';
  runs: { started: number; players: number; won: number; lost: number; going: number };
  battles: Tally & { vsPlayer: number; vsCpu: number };
  emotes: Row[];
  items: Row[];
  classes: Row[];
};

const tally = (): Tally => ({ battles: 0, wins: 0, losses: 0, draws: 0 });
const add = (t: Tally, outcome: string) => {
  t.battles++;
  if (outcome === 'win') t.wins++;
  else if (outcome === 'loss') t.losses++;
  else t.draws++;
};
/** Wins over decided battles, or null with none. */
export const winRate = (t: Tally) => (t.wins + t.losses ? t.wins / (t.wins + t.losses) : null);

const bucket = (n: number) => (n >= 4 ? '4+' : n >= 2 ? '2-3' : '1');

export function vodReport(db: Db, rules = VOD_RULES, vs: Report['vs'] = 'all'): Report {
  const runs = db.prepare(`SELECT run FROM vod_runs WHERE rules = ?`).all(rules) as { run: string }[];
  const players = db.prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM vod_runs WHERE rules = ?`).get(rules) as { n: number };
  let won = 0, lost = 0;
  for (const r of runs) {
    const over = (JSON.parse(r.run) as { over: string | null }).over;
    if (over === 'won') won++;
    else if (over === 'lost') lost++;
  }
  const where = vs === 'player' ? 'AND b.against_line IS NOT NULL' : vs === 'cpu' ? 'AND b.against_line IS NULL' : '';
  const rows = db.prepare(`SELECT b.outcome, b.against_line, l.round, l.team FROM vod_battles b
    JOIN vod_lines l ON l.id = b.line_id WHERE l.rules = ? ${where}`).all(rules) as
    { outcome: string; against_line: number | null; round: number; team: string }[];

  const battles = { ...tally(), vsPlayer: 0, vsCpu: 0 };
  const groups = { emotes: new Map<string, Row>(), items: new Map<string, Row>(), classes: new Map<string, Row>() };
  const count = (map: Map<string, Row>, key: string, stage: number, outcome: string) => {
    let row = map.get(key);
    if (!row) map.set(key, (row = { key, all: tally(), stages: STAGES.map(tally) }));
    add(row.all, outcome);
    add(row.stages[stage]!, outcome);
  };
  for (const b of rows) {
    add(battles, b.outcome);
    if (b.against_line === null) battles.vsCpu++;
    else battles.vsPlayer++;
    const team = TeamSchema.safeParse(JSON.parse(b.team));
    if (!team.success) continue;
    const stage = STAGES.findIndex((s) => b.round >= s.from && b.round <= s.to);
    const units = team.data.filter((u) => u !== null);
    // Each emote, item and class once per line, however many times it's in it.
    for (const e of new Set(units.map((u) => u.emote))) count(groups.emotes, e, stage, b.outcome);
    for (const i of new Set(units.map((u) => u.item).filter((x) => x !== null))) count(groups.items, i, stage, b.outcome);
    const classes = new Map<string, number>();
    for (const u of units) {
      const t = vodDef(u.emote)?.team;
      if (t) classes.set(t === 'yee' ? 'Yee' : 'Pepe', (classes.get(t === 'yee' ? 'Yee' : 'Pepe') ?? 0) + 1);
      if (u.look) { const k = u.look[0]!.toUpperCase() + u.look.slice(1); classes.set(k, (classes.get(k) ?? 0) + 1); }
    }
    for (const [k, n] of classes) count(groups.classes, `${k} ×${bucket(n)}`, stage, b.outcome);
  }
  const sorted = (m: Map<string, Row>) => [...m.values()].sort((a, b) => (winRate(b.all) ?? -1) - (winRate(a.all) ?? -1));
  return {
    rules, vs,
    runs: { started: runs.length, players: players.n, won, lost, going: runs.length - won - lost },
    battles, emotes: sorted(groups.emotes), items: sorted(groups.items), classes: sorted(groups.classes),
  };
}

/** Fewer battles than this and a win rate says little. */
export const FEW = 30;

const pct = (t: Tally) => { const r = winRate(t); return r === null ? '-' : `${Math.round(r * 100)}%`; };

/** The report as plain text, for the terminal. */
export function reportText(r: Report): string {
  const out = [
    `VOD rules ${r.rules}, battles against ${r.vs === 'all' ? 'players and CPU lines' : r.vs === 'player' ? 'players' : 'CPU lines'}`,
    `Runs: ${r.runs.started} by ${r.runs.players} players (${r.runs.won} won, ${r.runs.lost} lost, ${r.runs.going} going)`,
    `Battles: ${r.battles.battles} (${r.battles.vsPlayer} against players, ${r.battles.vsCpu} against CPU lines)`,
  ];
  for (const [title, rows] of [['Emotes', r.emotes], ['Items', r.items], ['Classes', r.classes]] as const) {
    out.push('', `${title} (win rate of lines with it; * = under ${FEW} battles)`,
      `${'name'.padEnd(18)}${'battles'.padStart(8)}${'win'.padStart(6)}  ${STAGES.map((s) => s.name.padStart(11)).join('')}`);
    for (const row of rows) {
      out.push(`${(row.key + (row.all.battles < FEW ? '*' : '')).padEnd(18)}${String(row.all.battles).padStart(8)}${pct(row.all).padStart(6)}  ${row.stages.map((t) => `${pct(t)} (${t.battles})`.padStart(11)).join('')}`);
    }
  }
  return out.join('\n');
}
