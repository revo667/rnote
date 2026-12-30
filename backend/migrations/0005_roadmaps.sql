CREATE TABLE roadmaps (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  title TEXT NOT NULL,
  subtitle TEXT,
  description TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  template_id TEXT,
  default_view TEXT,
  scale TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- A roadmap is saved as a whole, so its rows may refer to rows that are written after them.

CREATE TABLE roadmap_statuses (
  id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  position INTEGER NOT NULL,
  color TEXT
);
CREATE INDEX roadmap_statuses_roadmap ON roadmap_statuses(roadmap_id);

-- tags and attachments are JSON. The files lie beside those of the notes, named by their id.
CREATE TABLE roadmap_stages (
  id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES roadmap_stages(id) DEFERRABLE INITIALLY DEFERRED,
  status_id TEXT NOT NULL REFERENCES roadmap_statuses(id) DEFERRABLE INITIALLY DEFERRED,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  completed_at TEXT,
  progress INTEGER NOT NULL,
  position INTEGER NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  attachments TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX roadmap_stages_roadmap ON roadmap_stages(roadmap_id);

CREATE TABLE roadmap_dependencies (
  stage_id TEXT NOT NULL REFERENCES roadmap_stages(id) ON DELETE CASCADE,
  depends_on TEXT NOT NULL REFERENCES roadmap_stages(id) ON DELETE CASCADE,
  PRIMARY KEY (stage_id, depends_on)
);
CREATE INDEX roadmap_dependencies_target ON roadmap_dependencies(depends_on);

CREATE TABLE roadmap_milestones (
  id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
  stage_id TEXT REFERENCES roadmap_stages(id) DEFERRABLE INITIALLY DEFERRED,
  title TEXT NOT NULL,
  description TEXT,
  target_date TEXT NOT NULL,
  completed_at TEXT,
  notify_before_days INTEGER,
  position INTEGER NOT NULL
);
CREATE INDEX roadmap_milestones_roadmap ON roadmap_milestones(roadmap_id);

-- The notes and tasks that belong to a stage, or the notes of a milestone
CREATE TABLE roadmap_links (
  stage_id TEXT REFERENCES roadmap_stages(id) ON DELETE CASCADE,
  milestone_id TEXT REFERENCES roadmap_milestones(id) ON DELETE CASCADE,
  note_id TEXT REFERENCES notes(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);
CREATE INDEX roadmap_links_stage ON roadmap_links(stage_id);
CREATE INDEX roadmap_links_milestone ON roadmap_links(milestone_id);
CREATE INDEX roadmap_links_note ON roadmap_links(note_id);
CREATE INDEX roadmap_links_task ON roadmap_links(task_id);

-- Structures the user saved for reuse. The interface reads and writes the JSON.
CREATE TABLE roadmap_templates (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  template TEXT NOT NULL,
  created_at TEXT NOT NULL
);
