-- The plans of every template but Roadmap, which has its own tables.
-- The interface reads and writes these rows as they are. Types such as DATE and JSON tell it and the checks what a column holds.
-- Ids of notes, tasks and events are plain references: what they point at may be gone.

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  template TEXT NOT NULL CHECK (template IN ('mindnotes', 'sport', 'academic', 'habit', 'goals', 'reading')),
  title TEXT NOT NULL,
  favorite BOOLEAN NOT NULL DEFAULT 0,
  settings JSON NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE mind_cards (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL CHECK (width > 0),
  height REAL NOT NULL CHECK (height > 0),
  color TEXT,
  tags JSON NOT NULL DEFAULT '[]',
  note_id TEXT,
  task_id TEXT,
  event_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX mind_cards_plan ON mind_cards(plan_id);

CREATE TABLE mind_edges (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES mind_cards(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES mind_cards(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT ''
);
CREATE INDEX mind_edges_plan ON mind_edges(plan_id);
CREATE INDEX mind_edges_source ON mind_edges(source_id);
CREATE INDEX mind_edges_target ON mind_edges(target_id);

-- The id is plan and date, so two devices write the same row for a day
CREATE TABLE sport_daily (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  weight REAL CHECK (weight > 0),
  water INTEGER CHECK (water >= 0),
  steps INTEGER CHECK (steps >= 0),
  sleep INTEGER CHECK (sleep BETWEEN 0 AND 1440),
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (plan_id, date)
);

CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  title TEXT NOT NULL,
  duration INTEGER CHECK (duration >= 0),
  status TEXT NOT NULL CHECK (status IN ('planned', 'done', 'rest')),
  task_id TEXT
);
CREATE INDEX workouts_plan ON workouts(plan_id, date);

CREATE TABLE exercise_sets (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise TEXT NOT NULL,
  position INTEGER NOT NULL,
  repetitions INTEGER CHECK (repetitions >= 0),
  weight REAL CHECK (weight >= 0)
);
CREATE INDEX exercise_sets_workout ON exercise_sets(workout_id);

CREATE TABLE meals (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  name TEXT NOT NULL,
  calories INTEGER CHECK (calories >= 0),
  protein REAL CHECK (protein >= 0),
  carbs REAL CHECK (carbs >= 0),
  fat REAL CHECK (fat >= 0)
);
CREATE INDEX meals_plan ON meals(plan_id, date);

CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  term TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  color TEXT,
  icon TEXT,
  note_ids JSON NOT NULL DEFAULT '[]',
  task_ids JSON NOT NULL DEFAULT '[]'
);
CREATE INDEX courses_plan ON courses(plan_id);

CREATE TABLE course_topics (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT 0,
  position INTEGER NOT NULL
);
CREATE INDEX course_topics_course ON course_topics(course_id);

CREATE TABLE course_schedule (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('class', 'study')),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL CHECK (end_time > start_time),
  recurrence TEXT NOT NULL CHECK (recurrence IN ('weekly', 'biweekly')),
  start_date DATE NOT NULL,
  end_date DATE
);
CREATE INDEX course_schedule_course ON course_schedule(course_id);

-- reminder is the number of days before the exam, NULL for none
CREATE TABLE exams (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date DATE NOT NULL,
  time TEXT,
  topics TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  reminder INTEGER CHECK (reminder BETWEEN 0 AND 365)
);
CREATE INDEX exams_course ON exams(course_id);

CREATE TABLE study_sessions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  started_at TEXT NOT NULL,
  duration INTEGER NOT NULL CHECK (duration >= 0),
  status TEXT NOT NULL CHECK (status IN ('done', 'stopped'))
);
CREATE INDEX study_sessions_course ON study_sessions(course_id);

-- schedule holds the days of the week, 1 is Monday
CREATE TABLE habits (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  color TEXT,
  schedule JSON NOT NULL,
  position INTEGER NOT NULL,
  start_date DATE NOT NULL,
  archived_at TEXT
);
CREATE INDEX habits_plan ON habits(plan_id);

-- The id is habit and date
CREATE TABLE habit_entries (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  completed BOOLEAN NOT NULL,
  value REAL,
  UNIQUE (habit_id, date)
);

-- With auto the progress comes from the sub-goals, milestones and tasks
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date DATE,
  due_date DATE,
  priority TEXT NOT NULL CHECK (priority IN ('urgent', 'high', 'medium', 'low', 'none')),
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'done')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  auto BOOLEAN NOT NULL DEFAULT 1,
  note_ids JSON NOT NULL DEFAULT '[]',
  task_ids JSON NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL,
  completed_at TEXT
);
CREATE INDEX goals_plan ON goals(plan_id);
CREATE INDEX goals_parent ON goals(parent_id);

CREATE TABLE goal_milestones (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date DATE,
  completed BOOLEAN NOT NULL DEFAULT 0,
  position INTEGER NOT NULL
);
CREATE INDEX goal_milestones_goal ON goal_milestones(goal_id);

-- cover is the id of a file beside the attachments of notes
CREATE TABLE books (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  cover TEXT,
  pages_total INTEGER CHECK (pages_total >= 0),
  pages_current INTEGER NOT NULL DEFAULT 0 CHECK (pages_current >= 0),
  status TEXT NOT NULL CHECK (status IN ('want', 'reading', 'finished')),
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  started_at DATE,
  finished_at DATE,
  note_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX books_plan ON books(plan_id);

CREATE TABLE reading_entries (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  pages_read INTEGER NOT NULL CHECK (pages_read >= 0),
  duration INTEGER CHECK (duration >= 0)
);
CREATE INDEX reading_entries_book ON reading_entries(book_id);

CREATE TABLE book_quotes (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  page INTEGER CHECK (page >= 0),
  note_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX book_quotes_book ON book_quotes(book_id);
