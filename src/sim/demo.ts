// The test battle the card editor plays to show your battle pieces: your side walks in,
// loses an emote (your knockout style), and wins (your win mark). Fixed lines, so it's
// the same short battle every time; demo.test.ts checks it still goes that way.
import type { Team } from './vod';

const u = (emote: string, copies: number, hp = 0) => ({ emote, copies, look: null, item: null, atk: 0, hp, copy: null });

export const DEMO_SEED = 1;
export const DEMO_ROUND = 2;
export const DEMO_MINE: Team = [u('Abathur', 3), u('YEEHAW', 1, 1), null, null, null, null];
export const DEMO_THEIRS: Team = [u('Abathur', 3), null, null, null, null, null];
