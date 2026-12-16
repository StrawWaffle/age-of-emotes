import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * One SQLite file: who has signed in (with their YEE/PEPE team), their sessions,
 * pending sign-ins and finished matches. What's kept is listed on strawwaffle.dev/privacy/.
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
      last_seen_at INTEGER NOT NULL,
      team TEXT,                    -- 'yee', 'pepe' or NULL, from the chat archive (team.ts)
      team_checked_at INTEGER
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
      ended_at INTEGER NOT NULL,
      winner_team TEXT              -- set when the winner had a team and the loser a different one or none
    );
  `);
  // Databases from before teams: add the columns (the data is still disposable test data).
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols('users').includes('team')) db.exec('ALTER TABLE users ADD COLUMN team TEXT; ALTER TABLE users ADD COLUMN team_checked_at INTEGER;');
  if (!cols('matches').includes('winner_team')) db.exec('ALTER TABLE matches ADD COLUMN winner_team TEXT;');
  return db;
}

export type Db = ReturnType<typeof openDb>;
