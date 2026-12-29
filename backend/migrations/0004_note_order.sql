-- The place among the folders and notes beside it. NULL: after those with a place, by title.
ALTER TABLE notes ADD COLUMN position INTEGER;
