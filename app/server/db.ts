import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Row = Record<string, string | number | null>;
export function openDatabase(dataDir: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, 'omnireader.sqlite'));
  if(db.prepare('PRAGMA table_info(library)').all().some(column=>column.name==='book_json')){
    db.close();throw new Error('This is an omnireader-development database. Keep it unchanged and run npm run migrate:development -- SOURCE.sqlite NEW-DIRECTORY, then set DATA_DIR to the new directory.');
  }
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;',
  );
  db.exec(
    readFileSync(fileURLToPath(new URL('./migrations/001_initial.sql', import.meta.url)), 'utf8'),
  );
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(1,?)').run(
    new Date().toISOString(),
  );
  db.exec(readFileSync(fileURLToPath(new URL('./migrations/002_comic_sources.sql', import.meta.url)), 'utf8'));
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(2,?)').run(new Date().toISOString());
  db.exec(readFileSync(fileURLToPath(new URL('./migrations/003_comic_defaults.sql', import.meta.url)), 'utf8'));
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(3,?)').run(new Date().toISOString());
  db.exec(readFileSync(fileURLToPath(new URL('./migrations/004_novel_extensions.sql', import.meta.url)), 'utf8'));
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(4,?)').run(new Date().toISOString());
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=5').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/005_reader_defaults.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(5,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=6').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/006_source_defaults.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(6,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=7').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/007_novel_reliability.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(7,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=8').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/008_novel_phoenix.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(8,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=9').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/009_books.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(9,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=11').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/011_remove_legado.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(11,?)').run(new Date().toISOString());
    }
  });
  transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=12').get()) {
      db.exec(readFileSync(fileURLToPath(new URL('./migrations/012_remove_book_jobs.sql', import.meta.url)), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(12,?)').run(new Date().toISOString());
    }
  });
  return db;
}
export type DB = ReturnType<typeof openDatabase>;
export function transaction<T>(db: DB, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function parseJSON<T>(value: unknown, fallback: T): T {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}
