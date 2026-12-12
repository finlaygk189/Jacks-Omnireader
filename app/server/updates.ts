// Jacks-Omnireader: new-chapter checks for series in your library.
// Every few hours each series' chapter list is refreshed from its source; chapters
// that weren't there before are listed on the Updates page. The first check of a
// series only records what exists, so you don't get its whole back catalogue.
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from './db';

type Deps = {
  getProvider: (id: string) => any;
  language: (uid: string, providerId: string) => string | undefined;
  remember: (chapter: any) => void;
  onNew?: (uid: string, titleId: string, chapters: any[]) => void;
};
const EVERY = 3 * 3600_000;
const SKIP = new Set(['books', 'local']);

export function updatesRoutes(db: DB, deps: Deps) {
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_chapter_seen(user_id TEXT NOT NULL, title_id TEXT NOT NULL, chapter_id TEXT NOT NULL, PRIMARY KEY(user_id,chapter_id));
  CREATE TABLE IF NOT EXISTS jacks_updates(user_id TEXT NOT NULL, title_id TEXT NOT NULL, chapter_id TEXT NOT NULL, chapter_json TEXT NOT NULL, found_at TEXT NOT NULL, PRIMARY KEY(user_id,chapter_id));
  CREATE TABLE IF NOT EXISTS jacks_title_cadence(user_id TEXT NOT NULL, title_id TEXT NOT NULL, last_published TEXT, gap_days REAL, last_number REAL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id,title_id));
  CREATE TABLE IF NOT EXISTS jacks_updates_state(user_id TEXT PRIMARY KEY, last_check TEXT, last_error TEXT, seen_at TEXT);`);
  // Clear entries flagged before the "only higher numbers are new" rule (e.g. a source that
  // returned a longer list on its second check).
  db.prepare(`DELETE FROM jacks_updates WHERE EXISTS (SELECT 1 FROM jacks_title_cadence c WHERE c.user_id=jacks_updates.user_id AND c.title_id=jacks_updates.title_id
    AND c.last_number IS NOT NULL AND json_extract(jacks_updates.chapter_json,'$.number') IS NOT NULL AND json_extract(jacks_updates.chapter_json,'$.number') < c.last_number - 10)`).run();
  let running: Promise<void> | null = null;
  let progress = { done: 0, total: 0 };

  async function checkTitle(uid: string, titleId: string) {
    const separator = titleId.indexOf(':');
    const providerId = titleId.slice(0, separator), sourceId = titleId.slice(separator + 1);
    if (separator < 1 || SKIP.has(providerId)) return 0;
    const provider = deps.getProvider(providerId);
    if (!provider) return 0;
    const detail = await Promise.race([
      provider.detail(sourceId, deps.language(uid, providerId), { refresh: true, background: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 90_000)),
    ]) as { chapters: any[] };
    const chapters = (detail?.chapters || []).filter(c => c?.id);
    for (const chapter of chapters) deps.remember(chapter);
    // Highest chapter number known before this check: older numbers that appear now (a source
    // returning a longer list, or a re-upload) aren't new chapters.
    const before: any = db.prepare('SELECT last_number FROM jacks_title_cadence WHERE user_id=? AND title_id=?').get(uid, titleId);
    const prevMax = before?.last_number != null ? Number(before.last_number) : null;
    rememberCadence(uid, titleId, chapters);
    const baseline = !db.prepare('SELECT 1 FROM jacks_chapter_seen WHERE user_id=? AND title_id=? LIMIT 1').get(uid, titleId);
    const seen = db.prepare('INSERT OR IGNORE INTO jacks_chapter_seen VALUES(?,?,?)');
    const add = db.prepare('INSERT OR IGNORE INTO jacks_updates VALUES(?,?,?,?,?)');
    const read = db.prepare('SELECT 1 FROM reading_history WHERE user_id=? AND chapter_id=?');
    let found = 0;
    const fresh: any[] = [];
    const now = new Date().toISOString();
    for (const chapter of chapters) {
      const isOld = prevMax != null && Number.isFinite(Number(chapter.number)) && Number(chapter.number) <= prevMax;
      if (seen.run(uid, titleId, chapter.id).changes && !baseline && !isOld && !read.get(uid, chapter.id)) {
        add.run(uid, titleId, chapter.id, JSON.stringify({ id: chapter.id, number: chapter.number, title: chapter.title, publishedAt: chapter.publishedAt, language: chapter.language }), now);
        found++; fresh.push(chapter);
      }
    }
    if (fresh.length) try { deps.onNew?.(uid, titleId, fresh); } catch { /* alerts are optional */ }
    return found;
  }

  // How often a series gets chapters: the median gap between its recent release days.
  function rememberCadence(uid: string, titleId: string, chapters: any[]) {
    // When each chapter number first appeared (sources list re-uploads and other groups' versions too).
    const first = new Map<number, number>();
    for (const c of chapters) {
      const n = Number(c.number), t = Date.parse(c.publishedAt || '');
      if (!Number.isFinite(n) || !Number.isFinite(t) || !Number.isInteger(n)) continue;
      first.set(n, Math.min(first.get(n) ?? Infinity, t));
    }
    const numbers = chapters.map(c => Number(c.number)).filter(Number.isFinite);
    const top = numbers.length ? Math.max(...numbers) : null;
    const recent = [...first].filter(([n]) => top == null || n >= top - 12).sort((a, b) => b[0] - a[0]).slice(0, 9);
    const gaps = recent.flatMap(([, t], i, all) => i ? [(all[i - 1][1] - t) / 86400_000] : []).filter(g => g >= 0.5).sort((a, b) => a - b);
    const gap = gaps.length >= 3 ? Math.round(gaps[Math.floor(gaps.length / 2)]) : null;
    const days = recent.length ? [Math.floor(recent[0][1] / 86400_000)] : [];
    db.prepare(`INSERT INTO jacks_title_cadence VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET last_published=excluded.last_published,
      gap_days=excluded.gap_days,last_number=excluded.last_number,updated_at=excluded.updated_at`).run(uid, titleId,
      days.length ? new Date(days[0] * 86400_000).toISOString() : null, gap, top, new Date().toISOString());
  }
  function checkAll(): Promise<void> {
    if (running) return running;
    running = (async () => {
      const rows = db.prepare("SELECT user_id,title_id FROM library WHERE status!='dropped' ORDER BY updated_at DESC").all() as any[];
      progress = { done: 0, total: rows.length };
      const errors: string[] = [];
      let index = 0;
      const worker = async () => {
        while (index < rows.length) {
          const row = rows[index++];
          try { await checkTitle(String(row.user_id), String(row.title_id)); }
          catch (error) { errors.push(`${row.title_id}: ${(error as Error).message}`.slice(0, 160)); }
          progress.done++;
        }
      };
      await Promise.all([worker(), worker()]);
      const now = new Date().toISOString();
      for (const uid of new Set(rows.map(r => String(r.user_id))))
        db.prepare(`INSERT INTO jacks_updates_state(user_id,last_check,last_error) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET last_check=excluded.last_check,last_error=excluded.last_error`)
          .run(uid, now, errors.length ? `${errors.length} series couldn't be checked` : null);
      db.prepare("DELETE FROM jacks_updates WHERE found_at < datetime('now','-60 days')").run();
    })().finally(() => { running = null; });
    return running;
  }

  // First check a couple of minutes after start, then every few hours.
  const first = setTimeout(() => { void checkAll().catch(() => {}); }, 2 * 60_000);
  const timer = setInterval(() => { void checkAll().catch(() => {}); }, EVERY);
  first.unref(); timer.unref();

  const router = Router();
  const list = (uid: string, limit: number) => {
    const state: any = db.prepare('SELECT * FROM jacks_updates_state WHERE user_id=?').get(uid) || {};
    const library = new Map<string, any>();
    for (const r of db.prepare('SELECT title_id,title_json FROM library WHERE user_id=?').all(uid) as any[]) {
      try { library.set(String(r.title_id), JSON.parse(String(r.title_json))); } catch { /* skip */ }
    }
    const read = db.prepare('SELECT 1 FROM reading_history WHERE user_id=? AND chapter_id=?');
    const items = (db.prepare('SELECT * FROM jacks_updates WHERE user_id=? ORDER BY found_at DESC LIMIT ?').all(uid, limit) as any[]).map(r => {
      const t = library.get(String(r.title_id)) || {};
      return { titleId: r.title_id, title: t.title || 'Unknown title', coverUrl: t.coverUrl, format: t.format, chapter: JSON.parse(String(r.chapter_json)),
        foundAt: r.found_at, read: !!read.get(uid, r.chapter_id), isNew: !state.seen_at || r.found_at > state.seen_at };
    });
    return { items, lastCheck: state.last_check || null, lastError: state.last_error || null, checking: !!running, progress, unread: items.filter(i => !i.read && i.isNew).length };
  };
  router.get('/', (req: Request, res) => res.json(list(req.user!.id, z.coerce.number().int().min(1).max(500).default(200).parse(req.query.limit))));
  router.get('/count', (req: Request, res) => { const l = list(req.user!.id, 300); res.json({ unread: l.unread, checking: l.checking, lastCheck: l.lastCheck }); });
  router.get('/cadence', (req: Request, res) => {
    const titleId = z.string().min(1).max(300).parse(req.query.titleId);
    const row: any = db.prepare('SELECT * FROM jacks_title_cadence WHERE user_id=? AND title_id=?').get(req.user!.id, titleId);
    if (!row) { res.json({ known: false }); return; }
    const expected = row.last_published && row.gap_days ? new Date(Date.parse(row.last_published) + row.gap_days * 86400_000).toISOString() : null;
    res.json({ known: true, lastPublished: row.last_published, gapDays: row.gap_days, lastNumber: row.last_number, expected });
  });
  router.post('/check', (_req, res) => { void checkAll().catch(() => {}); res.json({ started: true }); });
  router.post('/seen', (req: Request, res) => {
    db.prepare(`INSERT INTO jacks_updates_state(user_id,seen_at) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET seen_at=excluded.seen_at`).run(req.user!.id, new Date().toISOString());
    res.json({ ok: true });
  });
  return { router, close: () => { clearTimeout(first); clearInterval(timer); } };
}
