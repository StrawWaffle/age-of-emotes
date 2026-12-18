import { expect, test } from 'vitest';
import { dailyDay, dayBefore, nextDailyAt } from '../src/sim/daily';

test('the daily turns over at midnight US Eastern, through the clock changes', () => {
  const at = (s: string) => Date.parse(s);
  // Winter (EST, UTC-5): 04:59 UTC is still the day before.
  expect(dailyDay(at('2026-12-18T04:59:00Z'))).toBe('2026-12-17');
  expect(dailyDay(at('2026-12-18T05:00:00Z'))).toBe('2026-12-18');
  expect(new Date(nextDailyAt(at('2026-12-18T00:45:00Z'))).toISOString()).toBe('2026-12-18T05:00:00.000Z');
  // Summer (EDT, UTC-4).
  expect(new Date(nextDailyAt(at('2026-07-01T03:59:00Z'))).toISOString()).toBe('2026-07-01T04:00:00.000Z');
  // The night the clocks go back: the next midnight is EST again.
  expect(new Date(nextDailyAt(at('2026-11-01T04:30:00Z'))).toISOString()).toBe('2026-11-02T05:00:00.000Z');
  expect(nextDailyAt(at('2026-12-18T00:45:12.869Z')) % 1000).toBe(0);
  expect(dayBefore('2026-03-01')).toBe('2026-02-28');
});
