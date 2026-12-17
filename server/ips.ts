// Where accounts play from, to spot one person running many accounts (a tournament
// filled with alts, a daily board stacked). Cloudflare passes the visitor's address in
// CF-Connecting-IP; only a keyed hash of it is kept, so two accounts on one address can be
// matched up without the address itself being stored. The key is made on first start and
// stays in the data folder. Rows go 30 days after an address was last seen.
// What's kept is on strawwaffle.dev/privacy/.
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db';

const KEEP_MS = 30 * 86_400_000;
/** One write per account and address an hour is plenty. */
const EVERY_MS = 3_600_000;

export function ipLog(db: Db, dataDir: string) {
  const keyFile = join(dataDir, 'ip-hash.key');
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 });
  const key = readFileSync(keyFile, 'utf8').trim();
  const hash = (ip: string) => createHmac('sha256', key).update(ip).digest('base64url').slice(0, 22);
  const recent = new Map<string, number>();
  const prune = () => {
    db.prepare('DELETE FROM user_ips WHERE last_seen < ?').run(Date.now() - KEEP_MS);
    recent.clear();
  };
  prune();
  setInterval(prune, 86_400_000).unref();
  return {
    hash,
    /** Notes that this account was seen from this address (no address: running locally). */
    seen(userId: string, ip: string | undefined) {
      if (!ip) return;
      const h = hash(ip);
      const k = `${userId} ${h}`;
      const now = Date.now();
      if (now - (recent.get(k) ?? 0) < EVERY_MS) return;
      recent.set(k, now);
      db.prepare(`INSERT INTO user_ips (user_id, ip_hash, first_seen, last_seen) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, ip_hash) DO UPDATE SET last_seen = excluded.last_seen`).run(userId, h, now, now);
    },
  };
}

/** Addresses shared by more than one account, most accounts first, for the admin page. */
export function sharedAddresses(db: Db) {
  return db.prepare(`
    SELECT i.ip_hash, COUNT(*) AS n, GROUP_CONCAT(u.name, ', ') AS names, MAX(i.last_seen) AS last_seen
    FROM user_ips i JOIN users u ON u.id = i.user_id
    GROUP BY i.ip_hash HAVING COUNT(*) > 1
    ORDER BY n DESC, last_seen DESC LIMIT 200`).all() as { ip_hash: string; n: number; names: string; last_seen: number }[];
}
