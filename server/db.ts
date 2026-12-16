import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * One SQLite file: who has signed in, their sessions, pending sign-ins and finished
 * matches. What's kept is listed on strawwaffle.dev/privacy/.
 */
export function openDb(dir: string) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'age-of-emotes.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,          -- destiny.gg user id, or dev:<name> locally
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS logins (
      state_hash TEXT PRIMARY KEY,
      verifier TEXT NOT NULL,
      return_to TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      p0 TEXT NOT NULL REFERENCES users(id),
      p1 TEXT NOT NULL REFERENCES users(id),
      winner INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ticks INTEGER NOT NULL,
      ended_at INTEGER NOT NULL
    );
  `);
  return db;
}

export type Db = ReturnType<typeof openDb>;
