-- Backups and sync. Triggers that note every change are made when the vault opens, see sync::watch.

CREATE TABLE sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One row for every item that has ever been in the vault.
-- vv counts the edits of each device (a version vector). dirty: edited since vv was set. queued: the sync folder lacks this version.
-- skipped: left out by the chosen contents and spaces. seen_rev: the sync that last replaced the item.
CREATE TABLE sync_rows (
  tbl TEXT NOT NULL,
  id TEXT NOT NULL,
  vv TEXT NOT NULL DEFAULT '{}',
  hash TEXT,
  dirty INTEGER NOT NULL DEFAULT 0,
  queued INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  changed_at INTEGER NOT NULL DEFAULT 0,
  seen_rev INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tbl, id)
) WITHOUT ROWID;
CREATE INDEX sync_rows_changed ON sync_rows(changed_at);

CREATE TABLE sync_targets (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  path TEXT NOT NULL,
  mode TEXT NOT NULL,
  frequency INTEGER NOT NULL,
  manifest TEXT NOT NULL,
  position INTEGER NOT NULL,
  last_try INTEGER NOT NULL DEFAULT 0,
  last_success INTEGER NOT NULL DEFAULT 0,
  last_snapshot INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  error TEXT
);

-- Changes that are not in the sync folder yet
CREATE TABLE sync_outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  body TEXT NOT NULL
);

-- Files of other devices that were read
CREATE TABLE sync_files (
  name TEXT PRIMARY KEY
);

-- Items that came before what they belong to
CREATE TABLE sync_waiting (
  tbl TEXT NOT NULL,
  id TEXT NOT NULL,
  entry TEXT NOT NULL,
  since INTEGER NOT NULL,
  PRIMARY KEY (tbl, id)
);

-- The other version of an item that was edited in two places. The vault keeps its own version until the user decides.
CREATE TABLE sync_conflicts (
  id TEXT PRIMARY KEY,
  tbl TEXT NOT NULL,
  row_id TEXT NOT NULL,
  device TEXT NOT NULL,
  entry TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tbl, row_id, device)
);
