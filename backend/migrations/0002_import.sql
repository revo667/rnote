-- Recognizes a note that an import brought in before
ALTER TABLE notes ADD COLUMN import_key TEXT;
CREATE INDEX notes_import ON notes(import_key);

-- The full-text table cannot look up an item by its id without reading everything
CREATE TABLE search_rows (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  row INTEGER NOT NULL,
  PRIMARY KEY (kind, id)
) WITHOUT ROWID;
INSERT OR REPLACE INTO search_rows SELECT kind, id, rowid FROM search;
