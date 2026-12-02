CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,            -- 'phone' | 'pc'
  push TEXT,                     -- web push subscription JSON (phones)
  push_since INTEGER,
  created_at INTEGER NOT NULL,
  last_seen INTEGER
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  targets TEXT NOT NULL DEFAULT '["all"]',  -- ["all"] or device ids
  remind_at INTEGER,                         -- null = show right away
  from_device TEXT,
  attachments TEXT NOT NULL DEFAULT '[]',
  link TEXT,                                 -- link preview JSON
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  done_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,                   -- remind_at or created_at
  push_pending INTEGER NOT NULL DEFAULT 0,
  pushed TEXT NOT NULL DEFAULT '[]',
  nag_at INTEGER                             -- next "still to do" buzz
);
CREATE INDEX IF NOT EXISTS notes_updated ON notes (updated_at);
CREATE INDEX IF NOT EXISTS notes_push ON notes (push_pending, due_at);

CREATE TABLE IF NOT EXISTS pair_codes (
  code TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0
);

-- v2: repeat reminders until done
-- ALTER TABLE notes ADD COLUMN nag_at INTEGER;   (applied by migrate-v2.sql on existing databases)
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
