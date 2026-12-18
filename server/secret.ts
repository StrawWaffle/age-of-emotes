// A random secret kept in the database, for numbers players mustn't work out ahead: the
// ranked daily's seed, each round's next shop, which CPU line comes next and the battle's
// seed. Each is an HMAC of what it's for (`'daily-shop', day, round`), so a whole day's
// players get the same numbers and a replay can work them out again, but nobody outside can.
import { createHmac, randomBytes } from 'node:crypto';
import type { Db } from './db';

const keys = new WeakMap<Db, Buffer>();

function key(db: Db): Buffer {
  let k = keys.get(db);
  if (k) return k;
  db.exec(`CREATE TABLE IF NOT EXISTS server_secrets (name TEXT PRIMARY KEY, value BLOB NOT NULL)`);
  db.prepare(`INSERT OR IGNORE INTO server_secrets (name, value) VALUES ('seeds', ?)`).run(randomBytes(32));
  const row = db.prepare(`SELECT value FROM server_secrets WHERE name = 'seeds'`).get() as { value: Uint8Array };
  k = Buffer.from(row.value);
  keys.set(db, k);
  return k;
}

/** A 31-bit number only this server can work out, the same every time for the same parts. */
export function secretInt(db: Db, ...parts: (string | number)[]): number {
  return createHmac('sha256', key(db)).update(parts.join('|')).digest().readUInt32BE(0) >>> 1;
}
