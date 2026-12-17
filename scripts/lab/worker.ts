/** A lab worker: holds the current pool and runs what the main thread asks. */
import { parentPort } from 'node:worker_threads';
import type { ItemId } from '../../src/sim/vod-roster';
import { playRun, poolOf, type Genome, type Line, type Pool } from './bot';
import { duoWorth, emoteWorth, itemWorth } from './tests';

export type Job =
  | { t: 'pool'; lines: Line[] }
  | { t: 'run'; g: Genome | null; seed: number; search: boolean }
  | { t: 'emote'; key: string; n: number; seed: number }
  | { t: 'item'; key: ItemId; n: number; seed: number }
  | { t: 'duo'; a: string; b: string; n: number; seed: number };

let lines: Line[] = [];
let pool: Pool = new Map();

parentPort!.on('message', ({ id, job }: { id: number; job: Job }) => {
  let out: unknown = null;
  switch (job.t) {
    case 'pool': lines = job.lines; pool = poolOf(lines); break;
    case 'run': out = playRun(job.g, job.seed, pool, job.search); break;
    case 'emote': out = emoteWorth(lines, pool, job.key, job.n, job.seed); break;
    case 'item': out = itemWorth(lines, pool, job.key, job.n, job.seed); break;
    case 'duo': out = duoWorth(lines, pool, job.a, job.b, job.n, job.seed); break;
  }
  parentPort!.postMessage({ id, out });
});
