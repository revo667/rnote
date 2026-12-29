CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pattern TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  parent_id TEXT REFERENCES folders(id),
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  folder_id TEXT REFERENCES folders(id),
  title TEXT NOT NULL,
  title_key TEXT NOT NULL,
  content TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  daily_date TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  trashed_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX notes_title ON notes(title_key);

CREATE TABLE note_links (
  source_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  target_key TEXT NOT NULL,
  PRIMARY KEY (source_id, target_key)
);
CREATE INDEX note_links_target ON note_links(target_key);

-- position is the task's place among the checkbox lines of its note.
-- It is NULL for a task that only points at a note.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  note_id TEXT REFERENCES notes(id),
  position INTEGER,
  title TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'none',
  due_date TEXT,
  due_time TEXT,
  duration_minutes INTEGER,
  recurrence TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX tasks_note ON tasks(note_id);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  note_id TEXT REFERENCES notes(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_date TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  location TEXT,
  notes TEXT,
  rrule TEXT,
  exdates TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  target_view TEXT NOT NULL,
  target_id TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  snoozed_until TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE ai_threads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  thinking TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  session_id TEXT,
  session_agent TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE ai_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  content TEXT NOT NULL,
  mentions TEXT NOT NULL DEFAULT '[]',
  trace TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX ai_messages_thread ON ai_messages(thread_id);

CREATE TABLE ai_proposals (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES ai_messages(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  target_label TEXT NOT NULL,
  summary TEXT NOT NULL,
  diff_before TEXT,
  diff_after TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Holds folded text, see text::fold
CREATE VIRTUAL TABLE search USING fts5(kind UNINDEXED, id UNINDEXED, title, body, tokenize = 'unicode61');

INSERT INTO spaces VALUES ('space-personal', 'Personal', 'orbit', 0), ('space-work', 'Work', 'grid', 1);
INSERT INTO folders VALUES ('folder-daily', 'space-personal', NULL, 'Daily notes', 0);
