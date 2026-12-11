// Jacks-Omnireader: per-profile reading and watching stats.
// Reading time is measured by the reader page while you are active; chapter counts
// come from OmniReader's existing reading history, so they go back to day one.
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from './db';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Rough minutes per chapter, only used to estimate time read before tracking began.
const PER_CHAPTER: Record<string, number> = { novel: 12, manga: 4, manhwa: 4, manhua: 4, webtoon: 4 };

export function statsRoutes(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_read_time(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, hour INTEGER NOT NULL,
    title_id TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY(user_id,day,hour,title_id));
  CREATE TABLE IF NOT EXISTS jacks_title_meta(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title_id TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY(user_id,title_id));
  CREATE TABLE IF NOT EXISTS jacks_goals(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, goals_json TEXT NOT NULL);`);
  const router = Router();

  router.post('/heartbeat', (req, res) => {
    const input = z.object({ titleId: z.string().min(1).max(300), name: z.string().max(300).optional(), day, hour: z.number().int().min(0).max(23),
      seconds: z.number().int().min(1).max(180) }).strict().parse(req.body);
    const uid = req.user!.id;
    db.prepare(`INSERT INTO jacks_read_time VALUES(?,?,?,?,?) ON CONFLICT(user_id,day,hour,title_id) DO UPDATE SET seconds=seconds+excluded.seconds`)
      .run(uid, input.day, input.hour, input.titleId, input.seconds);
    if (input.name?.trim()) db.prepare('INSERT INTO jacks_title_meta VALUES(?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET name=excluded.name')
      .run(uid, input.titleId, input.name.trim());
    res.json({ ok: true });
  });

  const goalSchema = z.object({ minutesDay: z.number().int().min(0).max(1440), chaptersWeek: z.number().int().min(0).max(5000),
    chaptersMonth: z.number().int().min(0).max(20000), episodesWeek: z.number().int().min(0).max(1000) }).partial().strict();
  router.put('/goals', (req, res) => {
    const goals = goalSchema.parse(req.body);
    db.prepare('INSERT INTO jacks_goals VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET goals_json=excluded.goals_json').run(req.user!.id, JSON.stringify(goals));
    res.json({ goals });
  });
  router.get('/', (req: Request, res) => {
    const uid = req.user!.id;
    const today = day.parse(req.query.today);
    const offset = z.coerce.number().int().min(-900).max(900).default(0).parse(req.query.offset); // minutes east of UTC
    const shift = `${offset >= 0 ? '+' : ''}${offset} minutes`;

    // Map every source ID to its library entry so linked sources count as one series.
    const library = new Map<string, { id: string; name: string; coverUrl?: string; format: string }>();
    for (const r of db.prepare('SELECT title_id,title_json,linked_sources_json FROM library WHERE user_id=?').all(uid) as any[]) {
      let t: any = {}; try { t = JSON.parse(r.title_json); } catch { /* keep defaults */ }
      const info = { id: String(r.title_id), name: t.title || 'Unknown title', coverUrl: t.coverUrl, format: t.format || 'other' };
      library.set(info.id, info);
      try { for (const linked of JSON.parse(r.linked_sources_json || '[]')) if (linked?.id) library.set(String(linked.id), info); } catch { /* ignore */ }
    }
    const names = new Map((db.prepare('SELECT title_id,name FROM jacks_title_meta WHERE user_id=?').all(uid) as any[]).map(r => [String(r.title_id), String(r.name)]));
    const series = (titleId: string) => library.get(titleId) || { id: titleId, name: names.get(titleId) || 'Unknown title', coverUrl: undefined, format: 'other' };

    const days = new Map<string, { seconds: number; chapters: number; episodes: number; watchMinutes: number }>();
    const at = (d: string) => { if (!days.has(d)) days.set(d, { seconds: 0, chapters: 0, episodes: 0, watchMinutes: 0 }); return days.get(d)!; };
    const titles = new Map<string, { id: string; name: string; coverUrl?: string; format: string; seconds: number; chapters: number; last: string }>();
    const title = (titleId: string) => {
      const s = series(titleId);
      if (!titles.has(s.id)) titles.set(s.id, { ...s, seconds: 0, chapters: 0, last: '' });
      return titles.get(s.id)!;
    };
    const hours = Array(24).fill(0);
    let firstTracked = '';
    for (const r of db.prepare('SELECT day,hour,title_id,seconds FROM jacks_read_time WHERE user_id=?').all(uid) as any[]) {
      const seconds = Number(r.seconds);
      at(r.day).seconds += seconds; hours[Number(r.hour)] += seconds;
      const t = title(String(r.title_id)); t.seconds += seconds; if (r.day > t.last) t.last = r.day;
      if (!firstTracked || r.day < firstTracked) firstTracked = r.day;
    }
    const formats: Record<string, number> = {};
    let chapters = 0, completedChapters = 0, estimatedEarlier = 0;
    for (const r of db.prepare(`SELECT title_id,date(updated_at,?) AS d,json_extract(data_json,'$.completed') AS done FROM reading_history WHERE user_id=?`).all(shift, uid) as any[]) {
      chapters++; if (r.done) completedChapters++;
      at(r.d).chapters++;
      const t = title(String(r.title_id)); t.chapters++; if (r.d > t.last) t.last = r.d;
      formats[t.format] = (formats[t.format] || 0) + 1;
      if (!firstTracked || r.d < firstTracked) estimatedEarlier += (PER_CHAPTER[t.format] || 4) * 60;
    }
    let episodes = 0, watchMinutes = 0;
    for (const r of db.prepare('SELECT day,episodes,minutes FROM jacks_watch_log WHERE user_id=?').all(uid) as any[]) {
      const d = at(r.day); d.episodes += Number(r.episodes); d.watchMinutes += Number(r.minutes);
    }
    const anime = db.prepare('SELECT media_id,status,progress,title,cover_url,episodes,duration,format FROM jacks_anime_list WHERE user_id=?').all(uid) as any[];
    const animeStatus: Record<string, number> = {};
    for (const a of anime) {
      animeStatus[a.status] = (animeStatus[a.status] || 0) + 1;
      episodes += Number(a.progress); watchMinutes += Number(a.progress) * (Number(a.duration) || 24);
    }

    // Streaks: a day counts with a minute of reading, a chapter or an episode.
    const active = (d: string) => { const v = days.get(d); return !!v && (v.seconds >= 60 || v.chapters > 0 || v.episodes > 0); };
    const step = (d: string, n: number) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
    let current = 0, cursor = active(today) ? today : step(today, -1);
    while (active(cursor)) { current++; cursor = step(cursor, -1); }
    let longest = 0, run = 0, previous = '';
    for (const d of [...days.keys()].filter(active).sort()) { run = previous && step(previous, 1) === d ? run + 1 : 1; longest = Math.max(longest, run); previous = d; }

    const sum = (from: string) => [...days].filter(([d]) => d >= from && d <= today).reduce((total, [, v]) => total + v.seconds, 0);
    const chaptersSince = (from: string) => [...days].filter(([d]) => d >= from && d <= today).reduce((total, [, v]) => total + v.chapters, 0);
    const monthStart = today.slice(0, 8) + '01', yearStart = today.slice(0, 5) + '01-01';
    const goalsRow: any = db.prepare('SELECT goals_json FROM jacks_goals WHERE user_id=?').get(uid);
    const episodesSince = (from: string) => [...days].filter(([d]) => d >= from && d <= today).reduce((total, [, v]) => total + v.episodes, 0);
    res.json({
      today,
      goals: goalsRow ? JSON.parse(String(goalsRow.goals_json)) : {},
      episodesWeek: episodesSince(step(today, -6)),
      trackingSince: firstTracked || null,
      reading: {
        seconds: { today: sum(today), week: sum(step(today, -6)), month: sum(monthStart), year: sum(yearStart), all: sum('0000') },
        chapters: { today: chaptersSince(today), week: chaptersSince(step(today, -6)), month: chaptersSince(monthStart), all: chapters, completed: completedChapters },
        estimatedEarlierSeconds: estimatedEarlier,
        series: titles.size,
        formats,
        hours,
      },
      streak: { current, longest },
      days: [...days].filter(([d]) => d >= step(today, -370)).map(([d, v]) => ({ day: d, ...v })).sort((a, b) => a.day.localeCompare(b.day)),
      top: [...titles.values()].sort((a, b) => b.seconds - a.seconds || b.chapters - a.chapters).slice(0, 12),
      anime: {
        titles: anime.length, episodes, minutes: watchMinutes, status: animeStatus,
        top: anime.map(a => ({ mediaId: Number(a.media_id), title: a.title, coverUrl: a.cover_url, progress: Number(a.progress), episodes: a.episodes == null ? null : Number(a.episodes),
          minutes: Number(a.progress) * (Number(a.duration) || 24), status: a.status })).sort((a, b) => b.minutes - a.minutes).slice(0, 8),
      },
    });
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    res.status(error instanceof z.ZodError ? 400 : 500).json({ error: { message: error instanceof z.ZodError ? 'Invalid stats request.' : 'Stats are unavailable right now.' } });
  });
  return router;
}
