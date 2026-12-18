// Tournaments: the same shop and battles as an online run, but everyone plays at once.
// A tournament starts once TOURNAMENT_SIZE players are signed up and waiting (no
// schedule, so it can't be planned around, and a full lobby is worth sharing the link
// for). Each round the shop is timed; when everyone left has ended their turn, or the
// time is up, the survivors are paired at random and fight each other's lines. A loss
// costs a life as usual, and the last player with lives left wins. server/tournament.ts
// runs it.

export const TOURNAMENT_SIZE = 12;
/** Shopping time each round. */
export const SHOP_MS = 75_000;
/** Time to watch the battle and its result before the next shop's clock starts counting. */
export const WATCH_MS = 30_000;
/** The first shop also has the team to name. */
export const FIRST_SHOP_MS = SHOP_MS + 30_000;
/** A turn sent just as the clock runs out still counts. */
export const GRACE_MS = 5_000;
/** A lobby place is kept while the page is open and asking; gone this long, it's given up. */
export const LOBBY_SEEN_MS = 3 * 60_000;
/**
 * When the lobby fills, everyone has this long to press Ready; whoever doesn't loses their
 * seat and the lobby fills again. Joining counts as Ready.
 */
export const READY_MS = 30_000;
/** A Ready (or a join) still counts if the lobby fills within this. */
export const READY_KEEP_MS = 2 * 60_000;
/** A page silent this long isn't waited for: the round plays without waiting for its moves. */
export const GONE_MS = 20_000;
/** Rounds in a row without moves before a player is out (placed below everyone still in). */
export const MISSES_OUT = 2;
/** After this round the players left are placed by lives, then wins. */
export const MAX_ROUNDS = 30;

/**
 * Pairs the players left at random, trying a few shuffles to keep last round's opponents
 * apart. With an odd number, one is left over (`odd`) to meet a line from the field.
 */
export function pairUp(ids: string[], last: Map<string, string>, rand: () => number): { pairs: [string, string][]; odd: string | null } {
  let best: string[] = ids;
  let bestScore = Infinity;
  for (let k = 0; k < 20 && bestScore > 0; k++) {
    const order = [...ids];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    let score = 0;
    for (let i = 0; i + 1 < order.length; i += 2) if (last.get(order[i]!) === order[i + 1]) score++;
    if (score < bestScore) { best = order; bestScore = score; }
  }
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < best.length; i += 2) pairs.push([best[i]!, best[i + 1]!]);
  return { pairs, odd: best.length % 2 ? best[best.length - 1]! : null };
}

export type Standing = { id: string; lives: number; wins: number; joined: number };

/**
 * Places for the players knocked out in one round, below the `left` still in: more wins
 * places higher, then whoever joined first.
 */
export function placeOut(out: Standing[], left: number): Map<string, number> {
  const order = [...out].sort((a, b) => b.wins - a.wins || a.joined - b.joined);
  return new Map(order.map((s, i) => [s.id, left + i + 1]));
}

/** Places for everyone left when the rounds run out: most lives, then most wins. */
export function placeLast(left: Standing[]): Map<string, number> {
  const order = [...left].sort((a, b) => b.lives - a.lives || b.wins - a.wins || a.joined - b.joined);
  return new Map(order.map((s, i) => [s.id, i + 1]));
}
