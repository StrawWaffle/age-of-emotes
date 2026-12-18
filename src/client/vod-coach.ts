// The first-run tips (VodScreen.drawCoach shows them), and how far a browser has got. Split out of vod.ts.
import { BUY_COST, ROLL_COST, VOD_LIVES, VOD_WINS, type VodAction } from '../sim/vod';

export const COACH_KEY = 'aoe.coach';
/**
 * First-run tips, one at a time, each next to what it's about. A tip with `done` also
 * moves on when you do that; End turn moves the End turn tip on. Kept in the browser.
 */
export const COACH: { round: number; target: keyof typeof COACH_TARGET; text: string; done?: (a: VodAction) => boolean }[] = [
  { round: 1, target: 'shop', text: `Drag an emote from the shop into your squad, or tap it and then a spot. Each costs ${BUY_COST} gold.`, done: (a) => a.t === 'buy' },
  { round: 1, target: 'front', text: 'The emote on the right is your front. It fights first. Drag your emotes around to change the order.', done: (a) => a.t === 'move' || a.t === 'insert' || a.t === 'buy' },
  { round: 1, target: 'roll', text: `Roll for a new shop for ${ROLL_COST} gold. Freeze an emote to keep it for next round, or drag one of yours to Sell.`, done: (a) => a.t === 'roll' || a.t === 'freeze' || a.t === 'sell' },
  { round: 1, target: 'end', text: `Press End turn when you're ready. Your squad fights another squad from the same round. ${VOD_WINS} wins and you've won the run. ${VOD_LIVES} losses and it's over.` },
  { round: 2, target: 'line', text: 'Three copies of an emote make level 2, six make level 3. Drop a copy from the shop onto it. Tap anything to see what it does, or hold it to see the whole card.', done: (a) => a.t === 'buy' },
];
export const COACH_TARGET = {
  shop: '.vod-shop .fig', front: '.vod-line .front-tag', roll: '.vod-bar .roll', end: '.vod-bar .end', line: '.vod-line .fig',
} as const;

export function loadCoach() {
  try { return Math.min(COACH.length, Number(localStorage.getItem(COACH_KEY)) || 0); } catch { return COACH.length; }
}

export function saveCoach(n: number) {
  try { localStorage.setItem(COACH_KEY, String(n)); } catch { /* private mode */ }
}
