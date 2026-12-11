CREATE TABLE IF NOT EXISTS comic_sources (
  source_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  installed INTEGER NOT NULL DEFAULT 1
);
