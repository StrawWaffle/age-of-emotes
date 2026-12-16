/**
 * When the game's music changes and which voice line goes with what happens. Voice ids
 * are the ones in content/voice-lines.md; a line plays only once its file is rendered.
 */
import { AGES, CRUMBLE_AT, OVERTIME_AT, SPECIALS } from '../sim/roster';
import type { Fx, GameState, PlayerIndex } from '../sim/schema';
import { unitDef } from '../sim/sim';
import { audio, eraTrack } from './audio';

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;

/** Voice lines for units when you train them (a line now and then, not every time). */
const SPAWN_LINES: Record<string, string[]> = {
  JARVIS: ['jarvis-spawn-1', 'jarvis-spawn-2'],
  GIGACHAD: ['gigachad-spawn'],
  BOOMER: ['boomer-spawn'],
  SCHIZO: ['schizo-spawn'],
};

export class Cues {
  private said = { baseLow: false, overtime: false, crumble: false };
  private known = new Set<number>();
  private first = true;

  constructor(private me: PlayerIndex) {}

  ingest(fx: Fx[], state: GameState) {
    for (const f of fx) {
      if (f.k === 'ageUp') {
        if (f.owner === this.me) {
          audio.voice(Math.random() < 0.6 ? `era-${AGES[f.age]!.name.toLowerCase()}` : pick(['ageup-you-1', 'ageup-you-2']), true);
        } else if (state.players[this.me].age < f.age) {
          audio.voice(pick(['ageup-them-1', 'ageup-them-2']), true);
        }
      } else if (f.k === 'special' && f.owner === this.me) {
        audio.voice(Math.random() < 0.75 ? `sp-${SPECIALS[f.age]!.emote.toLowerCase()}` : 'special-you', true);
      }
    }
  }

  /** Every frame: music for your era, and the once-a-game lines. */
  update(state: GameState) {
    const p = state.players[this.me];
    audio.music(eraTrack(p.age));
    const need = AGES[p.age]!.xpToNext;
    if (need !== null && p.xp >= need * 0.5) audio.prefetch(eraTrack(p.age + 1));

    if (this.first) {
      // A game joined late (or skipped ahead) doesn't replay what already happened.
      this.first = false;
      this.said.overtime = state.tick >= OVERTIME_AT;
      this.said.crumble = state.tick >= CRUMBLE_AT;
      this.said.baseLow = p.baseHp < p.baseMaxHp * 0.25;
      for (const u of state.units) this.known.add(u.id);
      if (state.tick < 60) audio.voice(Math.random() < 0.5 ? pick(['start-1', 'start-2']) : 'era-ancient', true);
      return;
    }
    if (!this.said.baseLow && p.baseHp < p.baseMaxHp * 0.25) { this.said.baseLow = true; audio.voice('base-low', true); }
    if (!this.said.overtime && state.tick >= OVERTIME_AT) { this.said.overtime = true; audio.voice('overtime', true); }
    if (!this.said.crumble && state.tick >= CRUMBLE_AT) { this.said.crumble = true; audio.voice('crumble', true); }

    for (const u of state.units) {
      if (this.known.has(u.id)) continue;
      this.known.add(u.id);
      const lines = u.owner === this.me ? SPAWN_LINES[unitDef(u).emote] : undefined;
      if (lines && Math.random() < 0.35) audio.voice(pick(lines));
    }
    if (this.known.size > 400) {
      const alive = new Set(state.units.map((u) => u.id));
      for (const id of this.known) if (!alive.has(id)) this.known.delete(id);
    }
  }

  end(won: boolean) {
    audio.music(null);
    audio.sfx(won ? 'victory' : 'defeat');
    window.setTimeout(() => audio.voice(pick(won ? ['win-1', 'win-2'] : ['lose-1', 'lose-2']), true), 1400);
  }
}
