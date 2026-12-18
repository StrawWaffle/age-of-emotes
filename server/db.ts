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
      team_checked_at INTEGER,
      hide_from_boards INTEGER NOT NULL DEFAULT 0,  -- 1: left off the public boards (boards.ts)
      card TEXT                     -- JSON: the picture emote and background picked for their card (src/sim/card.ts)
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
      updated_at INTEGER NOT NULL,
      daily TEXT,                   -- the day (YYYY-MM-DD, US Eastern) for a daily challenge run, NULL for a normal one
      wins INTEGER,                 -- the record after the last battle, for the boards
      lives INTEGER,
      rounds INTEGER,               -- battles fought
      finished_at INTEGER           -- when it reached 10 wins or ran out of lives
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
      created_at INTEGER NOT NULL,
      daily TEXT                    -- set for a daily run's line, which other players never meet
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
      created_at INTEGER NOT NULL,
      share TEXT                                           -- the replay link's token, once the player shares it
    );
  `);
  // Databases from before teams: add the columns (the data is still disposable test data).
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols('users').includes('team')) db.exec('ALTER TABLE users ADD COLUMN team TEXT; ALTER TABLE users ADD COLUMN team_checked_at INTEGER;');
  if (!cols('matches').includes('winner_team')) db.exec('ALTER TABLE matches ADD COLUMN winner_team TEXT;');
  if (!cols('vod_runs').includes('last_turn')) db.exec('ALTER TABLE vod_runs ADD COLUMN last_turn TEXT;');
  // Daily challenge and boards (17 Dec): the record kept in columns so the boards can sort on it.
  if (!cols('users').includes('hide_from_boards')) db.exec('ALTER TABLE users ADD COLUMN hide_from_boards INTEGER NOT NULL DEFAULT 0;');
  if (!cols('users').includes('card')) db.exec('ALTER TABLE users ADD COLUMN card TEXT;');
  if (!cols('vod_lines').includes('daily')) db.exec('ALTER TABLE vod_lines ADD COLUMN daily TEXT;');
  if (!cols('vod_runs').includes('daily')) {
    db.exec(`
      ALTER TABLE vod_runs ADD COLUMN daily TEXT;
      ALTER TABLE vod_runs ADD COLUMN wins INTEGER;
      ALTER TABLE vod_runs ADD COLUMN lives INTEGER;
      ALTER TABLE vod_runs ADD COLUMN rounds INTEGER;
      ALTER TABLE vod_runs ADD COLUMN finished_at INTEGER;
      UPDATE vod_runs SET wins = json_extract(run, '$.wins'), lives = json_extract(run, '$.lives'),
        rounds = json_array_length(run, '$.history'),
        finished_at = CASE WHEN json_extract(run, '$.over') IS NOT NULL THEN updated_at END;
    `);
  }
  if (!cols('vod_battles').includes('share')) db.exec('ALTER TABLE vod_battles ADD COLUMN share TEXT;');
  // Earned card picks (18 Dec, src/sim/cosmetics.ts): drops and placings are kept here, goals
  // are worked out from the runs. Cards picked before then go back to plain, since their
  // picks were free.
  const fresh = !db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_unlocks'`).get();
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_unlocks (
      user_id TEXT NOT NULL REFERENCES users(id),
      item TEXT NOT NULL,           -- a cosmetic id, such as bg:mint
      reason TEXT NOT NULL,         -- drop, daily-first, tournament
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item)
    );
    -- Where accounts sign in and play from, to spot one person playing many accounts
    -- (server/ips.ts). Only a keyed hash of the address, kept 30 days after it was last seen.
    CREATE TABLE IF NOT EXISTS user_ips (
      user_id TEXT NOT NULL REFERENCES users(id),
      ip_hash TEXT NOT NULL,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      PRIMARY KEY (user_id, ip_hash)
    );
    CREATE INDEX IF NOT EXISTS user_ips_hash ON user_ips(ip_hash);
  `);
  if (fresh) db.exec('UPDATE users SET card = NULL;');
  // Tournaments (18 Dec, server/tournament.ts). A tournament's runs, lines and battles are
  // ordinary vod_ rows marked with its id, so history and replays work for them too; a
  // tournament battle is fought on one seed for both players (the second one mirrored).
  db.exec(`
    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      rules INTEGER NOT NULL,
      size INTEGER NOT NULL,        -- players needed to start
      state TEXT NOT NULL,          -- open, running or done
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      round INTEGER NOT NULL DEFAULT 0,
      deadline INTEGER,             -- when the current shop's time is up
      finished_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS tournament_entries (
      tournament_id TEXT NOT NULL REFERENCES tournaments(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      joined_at INTEGER NOT NULL,
      seen_at INTEGER NOT NULL,     -- the page last asked; a lobby place lapses without it
      run_id TEXT,                  -- the vod_runs row once it starts
      turn TEXT,                    -- this round's moves as JSON, once sent
      turn_round INTEGER,
      last_foe TEXT,                -- last round's opponent, kept apart next round when possible
      out_round INTEGER,            -- the round they ran out of lives
      place INTEGER,
      PRIMARY KEY (tournament_id, user_id)
    );
  `);
  if (!cols('vod_runs').includes('tournament')) db.exec('ALTER TABLE vod_runs ADD COLUMN tournament TEXT;');
  if (!cols('vod_lines').includes('tournament')) db.exec('ALTER TABLE vod_lines ADD COLUMN tournament TEXT;');
  // Suspensions (server/suspend.ts), set on the admin page.
  if (!cols('users').includes('suspended_until')) db.exec('ALTER TABLE users ADD COLUMN suspended_until INTEGER; ALTER TABLE users ADD COLUMN suspended_reason TEXT;');
  // The ready check and players who leave (19 Dec).
  if (!cols('tournaments').includes('check_at')) db.exec('ALTER TABLE tournaments ADD COLUMN check_at INTEGER;');
  if (!cols('tournament_entries').includes('ready_at')) db.exec('ALTER TABLE tournament_entries ADD COLUMN ready_at INTEGER; ALTER TABLE tournament_entries ADD COLUMN misses INTEGER NOT NULL DEFAULT 0;');
  if (!cols('vod_battles').includes('seed')) db.exec('ALTER TABLE vod_battles ADD COLUMN seed INTEGER; ALTER TABLE vod_battles ADD COLUMN mirror INTEGER;');
  // Secret seeds (20 Dec): the CPU line a battle met, now dealt by the server (server/secret.ts).
  if (!cols('vod_battles').includes('cpu')) db.exec('ALTER TABLE vod_battles ADD COLUMN cpu INTEGER;');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS vod_battles_share ON vod_battles(share) WHERE share IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS vod_runs_daily_once ON vod_runs(user_id, daily) WHERE daily IS NOT NULL;
    CREATE INDEX IF NOT EXISTS vod_runs_board ON vod_runs(rules, daily);
    CREATE INDEX IF NOT EXISTS vod_runs_daily_board ON vod_runs(daily, finished_at);
    CREATE INDEX IF NOT EXISTS vod_battles_run ON vod_battles(run_id);
    -- Unlock progress (a player's winning lines), history (who met your lines), polls for your tournament.
    CREATE INDEX IF NOT EXISTS vod_lines_user ON vod_lines(user_id);
    CREATE INDEX IF NOT EXISTS vod_lines_run ON vod_lines(run_id);
    CREATE INDEX IF NOT EXISTS vod_battles_line ON vod_battles(line_id);
    CREATE INDEX IF NOT EXISTS vod_battles_against ON vod_battles(against_line);
    CREATE INDEX IF NOT EXISTS tournament_entries_user ON tournament_entries(user_id);
  `);
  return db;
}

export type Db = ReturnType<typeof openDb>;
