/** A lab worker: holds the current pool (and named sets of lines) and runs what the main thread asks. */
import { parentPort } from 'node:worker_threads';
import type { ItemId } from '../../src/sim/vod-roster';
import { playRun, poolOf, type Genome, type Line, type Pool } from './bot';
import { planOf, playPlanRun, type PGenome } from './plans';
import { duoWorth, emoteWorth, itemWorth, versusSets } from './tests';

/** Picks lines out of a stored set, optionally only one plan's. */
export type SetRef = { set: string; plan?: string; rep?: number; from?: number; to?: number };

export type Job =
  | { t: 'pool'; lines: Line[] }
  | { t: 'store'; key: string; lines: Line[] }
  | { t: 'run'; g: Genome | null; seed: number; search: boolean }
  | { t: 'prun'; g: PGenome; plan: string; seed: number; search: boolean }
  | { t: 'vs'; a: SetRef; b: SetRef; n: number; seed: number }
  | { t: 'emote'; key: string; n: number; seed: number }
  | { t: 'item'; key: ItemId; n: number; seed: number }
  | { t: 'duo'; a: string; b: string; n: number; seed: number };

let lines: Line[] = [];
let pool: Pool = new Map();
const sets = new Map<string, Line[]>();
const pick = (s: SetRef) => (sets.get(s.set) ?? []).filter((l) =>
  (!s.plan || (l as Line & { plan?: string }).plan === s.plan) && (s.rep === undefined || (l as Line & { rep?: number }).rep === s.rep) && l.round >= (s.from ?? 0) && l.round <= (s.to ?? Infinity));

parentPort!.on('message', ({ id, job }: { id: number; job: Job }) => {
  let out: unknown = null;
  switch (job.t) {
    case 'pool': lines = job.lines; pool = poolOf(lines); sets.set('pool', lines); break;
    case 'store': sets.set(job.key, job.lines); break;
    case 'run': out = playRun(job.g, job.seed, pool, job.search); break;
    case 'prun': out = playPlanRun(job.g, planOf(job.plan), job.seed, pool, job.search); break;
    case 'vs': out = versusSets(pick(job.a), pick(job.b), job.n, job.seed); break;
    case 'emote': out = emoteWorth(lines, pool, job.key, job.n, job.seed); break;
    case 'item': out = itemWorth(lines, pool, job.key, job.n, job.seed); break;
    case 'duo': out = duoWorth(lines, pool, job.a, job.b, job.n, job.seed); break;
  }
  parentPort!.postMessage({ id, out });
});
