-- The names of an icon and a color the interface knows. NULL means the usual look.
ALTER TABLE spaces ADD COLUMN icon TEXT;
ALTER TABLE spaces ADD COLUMN color TEXT;
ALTER TABLE folders ADD COLUMN icon TEXT;
ALTER TABLE folders ADD COLUMN color TEXT;
-- Shown as a card, like a space
ALTER TABLE folders ADD COLUMN card INTEGER NOT NULL DEFAULT 0;
