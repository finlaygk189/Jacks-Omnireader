CREATE TABLE IF NOT EXISTS book_files (
  title_id TEXT PRIMARY KEY REFERENCES imported_books(title_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL, format TEXT NOT NULL, bytes INTEGER NOT NULL,
  digest TEXT NOT NULL,
  UNIQUE(user_id,digest)
);
CREATE TABLE IF NOT EXISTS book_jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, title_id TEXT,
  remote_id TEXT, status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS book_jobs_pending ON book_jobs(status,updated_at);
