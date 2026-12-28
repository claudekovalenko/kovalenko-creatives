// Tables for the No Place Left SoCal app (nplsocal). They live in their own D1 database,
// bound as NPL_DB, apart from the studio portal's data. Every column is public-safe except
// names, stories and prayer notes, which the API stores but never returns.
export const NPL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS npl_reports (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day TEXT NOT NULL,
    reporter TEXT NOT NULL, team TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '',
    conversations INTEGER NOT NULL DEFAULT 0, gospel_shared INTEGER NOT NULL DEFAULT 0,
    responded INTEGER NOT NULL DEFAULT 0, baptized INTEGER NOT NULL DEFAULT 0,
    groups_started INTEGER NOT NULL DEFAULT 0,
    red INTEGER NOT NULL DEFAULT 0, yellow INTEGER NOT NULL DEFAULT 0, green INTEGER NOT NULL DEFAULT 0,
    prayers INTEGER NOT NULL DEFAULT 0,
    story TEXT NOT NULL DEFAULT '', prayer TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
  `CREATE INDEX IF NOT EXISTS npl_reports_event ON npl_reports (event_id, day)`,
  `CREATE TABLE IF NOT EXISTS npl_spots (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day TEXT NOT NULL,
    region TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL, lon REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
  `CREATE INDEX IF NOT EXISTS npl_spots_event ON npl_spots (event_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS npl_prayer (
    id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, event_id TEXT NOT NULL,
    day TEXT NOT NULL, hour INTEGER NOT NULL, name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
  `CREATE INDEX IF NOT EXISTS npl_prayer_event ON npl_prayer (event_id, day, hour)`,
  // People who asked for a follow-up. Name and phone are stored for the follow-up team and never returned.
  `CREATE TABLE IF NOT EXISTS npl_followups (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL, found_by TEXT NOT NULL DEFAULT '', team TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
  `CREATE INDEX IF NOT EXISTS npl_followups_event ON npl_followups (event_id, day)`,
];

// Columns added after the tables first went live. SQLite has no ADD COLUMN IF NOT EXISTS, so each
// runs once and fails harmlessly ("duplicate column") on every later start.
export const NPL_MIGRATIONS = [
  `ALTER TABLE npl_reports ADD COLUMN red INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE npl_reports ADD COLUMN yellow INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE npl_reports ADD COLUMN green INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE npl_reports ADD COLUMN prayers INTEGER NOT NULL DEFAULT 0`,
];
