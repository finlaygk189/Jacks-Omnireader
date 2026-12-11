// Jacks-Omnireader: keep My library in step with your AniList manga list.
// - Library series already linked to AniList take AniList's status when AniList's
//   change is newer (Reading, Completed, Planned, On hold, Dropped).
// - Library series that aren't linked get linked when exactly one AniList entry
//   on your list has the same title.
// - AniList series missing from the library are added when a source has an exact
//   title match (OmniReader's own safe-match rule). The rest are listed as
//   "On AniList" so you can add them yourself. A series you remove is never re-added.
import { Router, type Request } from 'express';
import type { DB } from './db';
import type { ContentFormat, Title } from '../shared/types';
import { safeAutomaticSourceMatch, sourcePreference } from '../shared/search-policy';

type Deps = {
  tracking: { mangaList(uid: string): Promise<any[]>; connected(uid: string): boolean; link(uid: string, titleId: string, mediaId: number): void };
  sources(uid: string, novel: boolean): { id: string; name: string; url: string; priority: number; language?: string }[];
  provider(id: string): any;
  add(uid: string, title: Title, status: string): unknown;
};
const STATUS: Record<string, string> = { CURRENT: 'reading', REPEATING: 'reading', PLANNING: 'planned', COMPLETED: 'completed', PAUSED: 'on-hold', DROPPED: 'dropped' };
const plain = (v: unknown) => String(v || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const formatOf = (m: any): ContentFormat => m.format === 'NOVEL' ? 'novel' : m.countryOfOrigin === 'KR' ? 'manhwa' : m.countryOfOrigin === 'CN' ? 'manhua' : 'manga';
const names = (m: any) => [m.title?.english, m.title?.romaji, m.title?.userPreferred, m.title?.native, ...(m.synonyms || [])].filter(Boolean) as string[];
const MAX_SEARCHES = 30;

export function librarySync(db: DB, deps: Deps) {
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_al_imported(user_id TEXT NOT NULL, media_id INTEGER NOT NULL, title_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(user_id,media_id));
  CREATE TABLE IF NOT EXISTS jacks_al_unmatched(user_id TEXT NOT NULL, media_id INTEGER NOT NULL, entry_json TEXT NOT NULL, tried_at INTEGER NOT NULL, PRIMARY KEY(user_id,media_id));
  CREATE TABLE IF NOT EXISTS jacks_al_sync(user_id TEXT PRIMARY KEY, at TEXT, summary_json TEXT);`);
  const running = new Map<string, Promise<any>>();

  async function findSource(uid: string, entry: any): Promise<Title | null> {
    const m = entry.media, format = formatOf(m), novel = format === 'novel';
    const target = { title: m.title.english || m.title.romaji || m.title.userPreferred, altTitles: names(m), trackingIds: { anilist: m.id } };
    const sources = deps.sources(uid, novel);
    for (const query of [...new Set([m.title.english, m.title.romaji].filter(Boolean))].slice(0, 2)) {
      const settled = await Promise.allSettled(sources.map(source => Promise.race([
        deps.provider(source.id)?.search({ query, sort: 'relevance', page: 1, language: source.language, format: novel ? 'novel' : undefined }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 30_000)),
      ])));
      const found: Title[] = settled.flatMap((r: any) => r.status === 'fulfilled' ? (r.value?.titles || []) : [])
        .flatMap((t: Title) => t.editions || [t])
        .filter((t: Title) => safeAutomaticSourceMatch(t, target, format));
      if (found.length) {
        const pref = new Map(sources.map(s => [s.id, sourcePreference(s)]));
        found.sort((a, b) => (pref.get(a.providerId) ?? 999) - (pref.get(b.providerId) ?? 999) || (b.chapterCount || 0) - (a.chapterCount || 0));
        return found[0];
      }
    }
    return null;
  }

  async function run(uid: string) {
    if (!deps.tracking.connected(uid)) return { skipped: 'AniList is not connected.' };
    const entries = await deps.tracking.mangaList(uid);
    const library = db.prepare('SELECT id,title_id,title_json,status,updated_at FROM library WHERE user_id=?').all(uid) as any[];
    const links = new Map((db.prepare('SELECT title_id,media_id FROM anilist_links WHERE user_id=?').all(uid) as any[]).map(r => [String(r.title_id), Number(r.media_id)]));
    const byMedia = new Map(entries.map(e => [Number(e.mediaId), e]));
    const summary = { statusUpdated: 0, linked: 0, added: [] as string[], unmatched: 0 };

    // 1. Link unlinked library series by exact title, and 2. follow AniList status.
    for (const row of library) {
      let title: any = {}; try { title = JSON.parse(row.title_json); } catch { continue; }
      let mediaId = links.get(String(row.title_id));
      if (!mediaId) {
        const mine = new Set([title.title, ...(title.altTitles || [])].map(plain).filter(n => n.length >= 2));
        const match = entries.filter(e => (e.media.format === 'NOVEL') === (title.format === 'novel') && names(e.media).some(n => mine.has(plain(n))));
        if (match.length !== 1) continue;
        mediaId = Number(match[0].mediaId);
        deps.tracking.link(uid, String(row.title_id), mediaId);
        links.set(String(row.title_id), mediaId);
        summary.linked++;
      }
      const entry = byMedia.get(mediaId);
      // Sources often don't say manga/manhwa/novel; AniList does.
      if (entry && (!title.format || title.format === 'unknown')) {
        title.format = formatOf(entry.media);
        db.prepare('UPDATE library SET title_json=? WHERE id=?').run(JSON.stringify(title), row.id);
      }
      const status = entry && STATUS[entry.status];
      if (status && status !== row.status && (entry.updatedAt || 0) * 1000 > Date.parse(row.updated_at || '0')) {
        db.prepare('UPDATE library SET status=?,updated_at=? WHERE id=?').run(status, new Date((entry.updatedAt || 0) * 1000).toISOString(), row.id);
        summary.statusUpdated++;
      }
    }

    // 3. Add AniList series that aren't in the library yet.
    const linkedMedia = new Set(links.values());
    const imported = new Set((db.prepare('SELECT media_id FROM jacks_al_imported WHERE user_id=?').all(uid) as any[]).map(r => Number(r.media_id)));
    let searches = 0;
    for (const entry of entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
      const mediaId = Number(entry.mediaId);
      if (linkedMedia.has(mediaId) || imported.has(mediaId)) { db.prepare('DELETE FROM jacks_al_unmatched WHERE user_id=? AND media_id=?').run(uid, mediaId); continue; }
      const previous: any = db.prepare('SELECT tried_at FROM jacks_al_unmatched WHERE user_id=? AND media_id=?').get(uid, mediaId);
      const info = { mediaId, status: entry.status, progress: entry.progress || 0, chapters: entry.media.chapters, format: entry.media.format,
        title: entry.media.title.english || entry.media.title.userPreferred || entry.media.title.romaji, altTitles: names(entry.media), coverUrl: entry.media.coverImage?.large };
      if (previous && Date.now() - Number(previous.tried_at) < 24 * 3600_000) {
        db.prepare('UPDATE jacks_al_unmatched SET entry_json=? WHERE user_id=? AND media_id=?').run(JSON.stringify(info), uid, mediaId);
        summary.unmatched++; continue;
      }
      if (searches >= MAX_SEARCHES) continue;
      searches++;
      const title = await findSource(uid, entry).catch(() => null);
      if (!title) {
        db.prepare('INSERT INTO jacks_al_unmatched VALUES(?,?,?,?) ON CONFLICT(user_id,media_id) DO UPDATE SET entry_json=excluded.entry_json,tried_at=excluded.tried_at')
          .run(uid, mediaId, JSON.stringify(info), Date.now());
        summary.unmatched++; continue;
      }
      try {
        deps.add(uid, !title.format || title.format === 'unknown' ? { ...title, format: formatOf(entry.media) } : title, STATUS[entry.status] || 'planned');
        deps.tracking.link(uid, title.id, mediaId);
        db.prepare('INSERT OR IGNORE INTO jacks_al_imported VALUES(?,?,?,?)').run(uid, mediaId, title.id, new Date().toISOString());
        db.prepare('DELETE FROM jacks_al_unmatched WHERE user_id=? AND media_id=?').run(uid, mediaId);
        summary.added.push(info.title);
      } catch { summary.unmatched++; }
    }
    db.prepare('INSERT INTO jacks_al_sync VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET at=excluded.at,summary_json=excluded.summary_json')
      .run(uid, new Date().toISOString(), JSON.stringify(summary));
    return summary;
  }
  const start = (uid: string) => {
    if (!running.has(uid)) running.set(uid, run(uid).catch(error => ({ error: (error as Error).message })).finally(() => running.delete(uid)));
    return running.get(uid)!;
  };
  const all = () => { for (const r of db.prepare('SELECT DISTINCT user_id FROM library').all() as any[]) void start(String(r.user_id)); };
  const first = setTimeout(all, 3 * 60_000), timer = setInterval(all, 6 * 3600_000);
  first.unref(); timer.unref();

  const router = Router();
  router.get('/', (req: Request, res) => {
    const uid = req.user!.id;
    const state: any = db.prepare('SELECT * FROM jacks_al_sync WHERE user_id=?').get(uid);
    res.json({
      connected: deps.tracking.connected(uid), running: running.has(uid), lastSync: state?.at || null,
      summary: state ? JSON.parse(String(state.summary_json)) : null,
      unmatched: (db.prepare('SELECT entry_json FROM jacks_al_unmatched WHERE user_id=?').all(uid) as any[]).map(r => JSON.parse(String(r.entry_json))),
    });
  });
  router.post('/run', async (req: Request, res) => res.json(await start(req.user!.id)));
  router.post('/forget/:mediaId', (req: Request, res) => {
    // "Not interested": stop listing it and never import it.
    const mediaId = Number(req.params.mediaId);
    db.prepare('DELETE FROM jacks_al_unmatched WHERE user_id=? AND media_id=?').run(req.user!.id, mediaId);
    db.prepare("INSERT OR IGNORE INTO jacks_al_imported VALUES(?,?,'',?)").run(req.user!.id, mediaId, new Date().toISOString());
    res.json({ ok: true });
  });
  return { router, close: () => { clearTimeout(first); clearInterval(timer); } };
}
