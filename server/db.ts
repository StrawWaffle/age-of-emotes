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
    -- VOD online (server/vod.ts). A signed-in run lives here; every finished shop turn
    -- leaves the line behind for other players of the same round to fight.
    CREATE TABLE IF NOT EXISTS vod_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      rules INTEGER NOT NULL,
      run TEXT NOT NULL,            -- the VodRun as JSON, after the last battle
      faced TEXT NOT NULL,          -- JSON list of user ids already fought this run
      last_turn TEXT,               -- JSON reply to the last turn, sent again if it's asked for again
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vod_runs_user ON vod_runs(user_id, updated_at);
    CREATE TABLE IF NOT EXISTS vod_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id),
      rules INTEGER NOT NULL,
      round INTEGER NOT NULL,
      wins INTEGER NOT NULL,        -- the record when this line fought
      lives INTEGER NOT NULL,
      team TEXT NOT NULL,           -- the line as JSON, as it went into battle
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vod_lines_match ON vod_lines(rules, round, created_at);
    -- Bug reports and emote suggestions sent from the game (server/feedback.ts).
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,                 -- NULL when sent signed out
      kind TEXT NOT NULL,           -- bug, emote or other
      text TEXT NOT NULL,
      context TEXT NOT NULL,        -- JSON: release, rules, screen, round, phone or not
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vod_battles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      line_id INTEGER NOT NULL REFERENCES vod_lines(id),   -- the line that fought
      against_line INTEGER,                                -- the opponent's line, NULL for a CPU
      outcome TEXT NOT NULL,                               -- win, loss or draw, for the run's player
      created_at INTEGER NOT NULL
    );
  `);
  // Databases from before teams: add the columns (the data is still disposable test data).
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols('users').includes('team')) db.exec('ALTER TABLE users ADD COLUMN team TEXT; ALTER TABLE users ADD COLUMN team_checked_at INTEGER;');
  if (!cols('matches').includes('winner_team')) db.exec('ALTER TABLE matches ADD COLUMN winner_team TEXT;');
  if (!cols('vod_runs').includes('last_turn')) db.exec('ALTER TABLE vod_runs ADD COLUMN last_turn TEXT;');
  return db;
}

export type Db = ReturnType<typeof openDb>;
