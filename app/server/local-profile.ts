import { existsSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { DB } from './db';
import { transaction } from './db';

export function createLocalProfile(db: DB, dataDir: string) {
  // Keep the old schema for its foreign keys. Only one profile is ever active.
  const profileTable = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_profile'").get();
  const priorAccounts = db.prepare('SELECT id,name,email FROM users ORDER BY created_at,id').all();
  const backupFile = join(dataDir, 'backups', 'accounts-before-local-profile.sqlite');
  if (!profileTable && priorAccounts.length) {
    mkdirSync(join(dataDir, 'backups'), { recursive: true, mode: 0o700 });
    if (!existsSync(backupFile)) db.exec(`VACUUM INTO '${backupFile.replaceAll("'", "''")}'`);
    chmodSync(backupFile, 0o600);
    const snapshot = new DatabaseSync(backupFile, { readOnly: true });
    try {
      const originalIds = snapshot.prepare('SELECT id FROM users ORDER BY created_at,id').all().map(row => row.id);
      if (snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' || JSON.stringify(originalIds) !== JSON.stringify(priorAccounts.map(row => row.id)))
        throw new Error('Account backup validation failed. No data was changed.');
    } finally { snapshot.close(); }
  }
  db.exec('CREATE TABLE IF NOT EXISTS local_profile (id TEXT PRIMARY KEY REFERENCES users(id))');
  const selected = () => db.prepare('SELECT u.id,u.name FROM local_profile p JOIN users u ON u.id=p.id LIMIT 1').get();
  const accounts = () => db.prepare('SELECT id,name,email FROM users ORDER BY created_at,id').all();
  if (!selected()) {
    const existing = accounts();
    if (existing.length <= 1) {
      transaction(db, () => {
        const id = existing[0]?.id || randomUUID();
        if (!existing.length) db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(id, 'local@omnireader.invalid', 'Local library', '', new Date().toISOString());
        db.prepare('INSERT INTO local_profile(id) VALUES(?)').run(id);
        db.prepare('DELETE FROM sessions').run();
        db.prepare("UPDATE users SET password_hash='' ").run();
      });
    }
  }
  return {
    current: selected,
    choices: () => selected() ? [] : accounts(),
    select(id: string) {
      if (selected()) throw new Error('A local profile is already selected.');
      if (!accounts().some(row => row.id === id)) throw new Error('Select an existing profile.');
      if (!existsSync(backupFile)) throw new Error('The account backup is missing. No data was changed.');
      transaction(db, () => {
        db.prepare('INSERT INTO local_profile(id) VALUES(?)').run(id);
        db.prepare('DELETE FROM sessions').run();
        db.prepare("UPDATE users SET password_hash='' ").run();
      });
      return selected();
    },
  };
}
