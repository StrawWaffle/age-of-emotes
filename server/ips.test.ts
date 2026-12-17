import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from './db';
import { ipLog, sharedAddresses } from './ips';

test('accounts on one address are matched by a hash, never the address itself', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aoe-ips-'));
  const db = openDb(dir);
  for (const id of ['a', 'b', 'c']) db.prepare('INSERT INTO users (id, name, created_at, last_seen_at) VALUES (?, ?, 0, 0)').run(id, id);
  const log = ipLog(db, dir);
  log.seen('a', '203.0.113.7');
  log.seen('b', '203.0.113.7');
  log.seen('c', '198.51.100.1');
  log.seen('a', undefined);
  const rows = sharedAddresses(db);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.names.split(', ').sort()).toEqual(['a', 'b']);
  const stored = db.prepare('SELECT ip_hash FROM user_ips').all() as { ip_hash: string }[];
  expect(stored.some((r) => r.ip_hash.includes('203'))).toBe(false);
  // The same key on the next start: the same hash.
  expect(ipLog(db, dir).hash('203.0.113.7')).toBe(log.hash('203.0.113.7'));
});
