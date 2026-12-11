CREATE TABLE IF NOT EXISTS novel_extensions (id TEXT PRIMARY KEY, metadata TEXT NOT NULL, code TEXT NOT NULL, checksum TEXT NOT NULL, installed INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS novel_books (provider TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL, title_json TEXT NOT NULL, detail_json TEXT, PRIMARY KEY(provider,id));
CREATE TABLE IF NOT EXISTS novel_chapters (provider TEXT NOT NULL,id TEXT NOT NULL,book_id TEXT NOT NULL,path TEXT NOT NULL,chapter_json TEXT NOT NULL,PRIMARY KEY(provider,id));
CREATE TABLE IF NOT EXISTS novel_media (id TEXT PRIMARY KEY,url TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS extension_updates (kind TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,last_checked TEXT,last_error TEXT);
INSERT OR IGNORE INTO extension_updates(kind) VALUES('comics'),('novels');
