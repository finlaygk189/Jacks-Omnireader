// Jacks-Omnireader: automatic backups of the library database (library, progress,
// history, stats, anime list). One a day, the newest 14 kept in data/backups, and
// optionally copied to a second folder such as OneDrive.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync, copyFileSync, renameSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import type { DB } from './db';

const KEEP = 14;
const PREFIX = 'jacks-library-';

export function backupRoutes(db: DB, dataDir: string, isLocal: (req: Request) => boolean) {
  const dir = join(dataDir, 'backups');
  const settingsFile = join(dataDir, 'backup-settings.json');
  const settings = (): { extraDir?: string; lastError?: string } => { try { return JSON.parse(readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
  const save = (value: object) => { writeFileSync(settingsFile + '.tmp', JSON.stringify(value, null, 2)); renameSync(settingsFile + '.tmp', settingsFile); };
  const files = (folder: string) => existsSync(folder)
    ? readdirSync(folder).filter(f => f.startsWith(PREFIX) && f.endsWith('.sqlite')).sort().reverse()
    : [];

  function prune(folder: string) {
    for (const old of files(folder).slice(KEEP)) try { unlinkSync(join(folder, old)); } catch { /* in use */ }
  }
  function backup() {
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = join(dir, `${PREFIX}${stamp}.sqlite`);
    db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    prune(dir);
    const s = settings();
    if (s.extraDir) {
      try {
        mkdirSync(s.extraDir, { recursive: true });
        copyFileSync(file, join(s.extraDir, `${PREFIX}${stamp}.sqlite`));
        // The AniList key decrypts the saved AniList sign-in; without it you just reconnect.
        prune(s.extraDir);
        if (s.lastError) save({ ...s, lastError: undefined });
      } catch (error) { save({ ...s, lastError: `Couldn't copy to ${s.extraDir}: ${(error as Error).message}` }); }
    }
    return file;
  }
  const latest = () => { const f = files(dir)[0]; return f ? statSync(join(dir, f)).mtimeMs : 0; };
  const due = () => { if (Date.now() - latest() > 22 * 3600_000) try { backup(); } catch { /* try again later */ } };
  const first = setTimeout(due, 60_000);
  const timer = setInterval(due, 3600_000);
  first.unref(); timer.unref();

  const router = Router();
  router.get('/', (_req, res) => {
    const s = settings();
    res.json({ folder: dir, extraDir: s.extraDir || '', lastError: s.lastError || null, keep: KEEP,
      backups: files(dir).map(f => { const st = statSync(join(dir, f)); return { name: f, at: st.mtime.toISOString(), bytes: st.size }; }) });
  });
  router.post('/now', (req, res) => {
    if (!isLocal(req)) { res.status(403).json({ error: { message: 'Back up from the PC.' } }); return; }
    const file = backup();
    res.json({ ok: true, file });
  });
  router.put('/settings', (req, res) => {
    if (!isLocal(req)) { res.status(403).json({ error: { message: 'Change backup settings on the PC.' } }); return; }
    const extraDir = z.string().trim().max(400).parse(req.body.extraDir);
    if (extraDir && !isAbsolute(extraDir)) { res.status(400).json({ error: { message: 'Use a full folder path, like C:\\Users\\you\\OneDrive\\OmniReader backups' } }); return; }
    save({ ...settings(), extraDir: extraDir || undefined, lastError: undefined });
    res.json({ ok: true });
  });
  return { router, close: () => { clearTimeout(first); clearInterval(timer); } };
}
