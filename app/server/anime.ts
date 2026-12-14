// Jacks-Omnireader: the Anime tab. Catalogue data comes from AniList's public API;
// watch progress is kept per profile here, and mirrored to AniList by the client
// through /api/anilist when the browser is connected.
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from './db';
import { youtubeSearch, youtubeEmbeddable } from './youtube';

const CARD = `id title{romaji english native userPreferred} coverImage{large extraLarge color}
 format status episodes duration season seasonYear averageScore popularity genres
 nextAiringEpisode{episode airingAt timeUntilAiring}`;

const cache = new Map<string, { at: number; data: any }>();
const TTL = 15 * 60_000;

class AnimeError extends Error { constructor(message: string, public status = 502) { super(message); } }

async function anilist(query: string, variables: Record<string, unknown>, ttl = TTL) {
  const key = query.length + ':' + JSON.stringify(variables) + query.slice(0, 80);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response) throw new AnimeError('AniList could not be reached. Check your connection.');
    if (response.status === 429 && attempt === 0) {
      const wait = Math.min(Number(response.headers.get('retry-after')) || 5, 30);
      await new Promise(resolve => setTimeout(resolve, wait * 1000));
      continue;
    }
    const body: any = await response.json().catch(() => ({}));
    if (!response.ok || body.errors) {
      if (hit) return hit.data;
      throw new AnimeError(response.status === 429 ? 'AniList is busy. Try again in a minute.' : 'AniList returned an error.');
    }
    if (cache.size > 400) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), data: body.data });
    return body.data;
  }
  throw new AnimeError('AniList is busy. Try again in a minute.');
}

function season(date = new Date(), offset = 0) {
  const names = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
  let index = Math.floor(date.getUTCMonth() / 3) + offset, year = date.getUTCFullYear();
  while (index > 3) { index -= 4; year++; }
  return { season: names[index], seasonYear: year };
}

const SHELVES: Record<string, () => { sort: string; extra?: Record<string, unknown> }> = {
  season: () => ({ sort: 'POPULARITY_DESC', extra: season() }),
  trending: () => ({ sort: 'TRENDING_DESC' }),
  popular: () => ({ sort: 'POPULARITY_DESC' }),
  top: () => ({ sort: 'SCORE_DESC' }),
  upcoming: () => ({ sort: 'POPULARITY_DESC', extra: season(new Date(), 1) }),
};

// Channels that upload full episodes legally. Uploads are region-locked by the owner.
const OFFICIAL = /^(muse asia|muse india|ani-one asia|ani-one ultra|ani-one|tms anime|toei animation|gundam ?info|crunchyroll|crunchyroll collection|animeonegai|pony canyon|aniplex|kadokawa anime|toho animation|bandai namco filmworks|gaga|netflix anime|ytv anime|tv tokyo|tokyo mx|anime central|discotek media|retrocrush|anime by aniplus|pierrot)\b/i;
const episodeNumber = (name: string) => {
  const match = name.match(/\b(?:episode|ep\.?|第)\s*(\d{1,4})/i);
  return match ? Number(match[1]) : undefined;
};

const STATUS = z.enum(['CURRENT', 'PLANNING', 'COMPLETED', 'DROPPED', 'PAUSED', 'REPEATING']);
const mediaInfo = z.object({
  title: z.string().max(300),
  coverUrl: z.string().max(1000).optional(),
  episodes: z.number().int().min(0).max(10000).nullish(),
  duration: z.number().int().min(0).max(1000).nullish(),
  format: z.string().max(40).nullish(),
});
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function animeRoutes(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_anime_list(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id INTEGER NOT NULL,
    status TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0, score REAL, title TEXT NOT NULL, cover_url TEXT, episodes INTEGER, duration INTEGER,
    format TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,media_id));
  CREATE TABLE IF NOT EXISTS jacks_watch_log(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, media_id INTEGER NOT NULL,
    episodes INTEGER NOT NULL, minutes INTEGER NOT NULL, PRIMARY KEY(user_id,day,media_id));`);
  const router = Router();
  const uid = (req: Request) => req.user!.id;
  const row = (r: any) => r && ({ mediaId: Number(r.media_id), status: r.status, progress: Number(r.progress), score: r.score == null ? null : Number(r.score),
    title: r.title, coverUrl: r.cover_url, episodes: r.episodes == null ? null : Number(r.episodes), duration: r.duration == null ? null : Number(r.duration),
    format: r.format, updatedAt: Number(r.updated_at) });

  router.get('/browse', async (req, res) => {
    const shelf = z.enum(Object.keys(SHELVES) as [string, ...string[]]).parse(req.query.shelf);
    const page = z.coerce.number().int().min(1).max(50).default(1).parse(req.query.page);
    const { sort, extra } = SHELVES[shelf]();
    const data = await anilist(`query($page:Int,$sort:[MediaSort],$season:MediaSeason,$seasonYear:Int){Page(page:$page,perPage:24){pageInfo{hasNextPage}
      media(type:ANIME,isAdult:false,sort:$sort,season:$season,seasonYear:$seasonYear){${CARD}}}}`, { page, sort: [sort], ...extra });
    res.json({ media: data.Page.media, hasMore: data.Page.pageInfo.hasNextPage, ...(extra || {}) });
  });
  router.get('/search', async (req, res) => {
    const q = z.string().trim().min(1).max(120).parse(req.query.q);
    const page = z.coerce.number().int().min(1).max(20).default(1).parse(req.query.page);
    const data = await anilist(`query($q:String,$page:Int){Page(page:$page,perPage:24){pageInfo{hasNextPage}
      media(type:ANIME,isAdult:false,search:$q,sort:[SEARCH_MATCH,POPULARITY_DESC]){${CARD}}}}`, { q, page });
    res.json({ media: data.Page.media, hasMore: data.Page.pageInfo.hasNextPage });
  });
  router.get('/media/:id', async (req, res) => {
    const id = z.coerce.number().int().positive().max(2147483647).parse(req.params.id);
    const data = await anilist(`query($id:Int){Media(id:$id,type:ANIME){${CARD} bannerImage description siteUrl source synonyms
      startDate{year month day} endDate{year month day} studios(isMain:true){nodes{name}} trailer{id site}
      externalLinks{site url type language icon color} streamingEpisodes{title thumbnail url site}
      relations{edges{relationType node{id type format status title{userPreferred english romaji} coverImage{large}}}}
      recommendations(sort:RATING_DESC,perPage:12){nodes{mediaRecommendation{${CARD}}}}}}`, { id }, 5 * 60_000);
    if (!data.Media) throw new AnimeError('Anime not found.', 404);
    const entry = row(db.prepare('SELECT * FROM jacks_anime_list WHERE user_id=? AND media_id=?').get(uid(req), id));
    res.json({ media: data.Media, entry: entry || null });
  });
  // Jacks-Omnireader: open a show in Stremio. AniList IDs are translated to IMDb/Kitsu IDs
  // with the free ARM mapping service (arm.haglund.dev); Stremio opens the show's page.
  const stremioCache = new Map<number, any>();
  router.get('/media/:id/stremio', async (req, res) => {
    const id = z.coerce.number().int().positive().max(2147483647).parse(req.params.id);
    if (!stremioCache.has(id)) {
      const response = await fetch(`https://arm.haglund.dev/api/v2/ids?source=anilist&id=${id}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const ids: any = response?.ok ? await response.json().catch(() => ({})) : null;
      if (!ids) throw new AnimeError('Could not look up this show for Stremio right now.');
      stremioCache.set(id, ids);
    }
    const ids = stremioCache.get(id) || {};
    const imdb = typeof ids.imdb === 'string' && /^tt\d+$/.test(ids.imdb) ? ids.imdb : null;
    const kitsu = Number.isInteger(ids.kitsu) ? ids.kitsu : null;
    res.json({ imdb, kitsu });
  });
  router.get('/media/:id/youtube', async (req, res) => {
    const names = z.array(z.string().trim().min(1).max(200)).min(1).max(3).parse([req.query.title, req.query.alt].flat().filter(Boolean));
    const found = new Map<string, { id: string; type: string; name: string; by: string; episode?: number; count?: number }>();
    for (const name of names) {
      for (const q of [`${name} episode 1`, `${name} full episode`]) {
        const items = await youtubeSearch(q, false).catch(() => []);
        for (const item of items) if (OFFICIAL.test(item.by || '') && !found.has(item.id)) {
          const lower = item.name.toLowerCase();
          // Must name the show; skip clips, trailers and recaps.
          if (!names.some(n => lower.includes(n.toLowerCase().slice(0, 18)))) continue;
          if (item.type === 'video' && !/episode|ep\.?\s*\d|第\s*\d|full/i.test(item.name)) continue;
          found.set(item.id, { ...item, episode: episodeNumber(item.name) });
        }
      }
      if (found.size >= 6) break;
    }
    const videos = [...found.values()];
    const playable = new Set(await youtubeEmbeddable(videos.filter(v => v.type === 'video').map(v => v.id)).catch(() => videos.map(v => v.id)));
    res.json({ results: videos.filter(v => v.type !== 'video' || playable.has(v.id))
      .sort((a, b) => (a.type === 'playlist' ? -1 : 0) - (b.type === 'playlist' ? -1 : 0) || (a.episode ?? 9999) - (b.episode ?? 9999)) });
  });

  // Release calendar: airing times for anime you're watching, and when the manga you're
  // reading usually gets its next chapter (from each series' recent release pattern).
  router.get('/calendar', async (req, res) => {
    const from = z.coerce.number().int().parse(req.query.from), to = z.coerce.number().int().parse(req.query.to);
    if (to <= from || to - from > 21 * 86400) throw new AnimeError('Choose a range of up to three weeks.', 400);
    const ids = (db.prepare("SELECT media_id FROM jacks_anime_list WHERE user_id=? AND status IN ('CURRENT','REPEATING','PLANNING')").all(uid(req)) as any[]).map(r => Number(r.media_id));
    const watching = new Set((db.prepare("SELECT media_id FROM jacks_anime_list WHERE user_id=? AND status IN ('CURRENT','REPEATING')").all(uid(req)) as any[]).map(r => Number(r.media_id)));
    const anime: any[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const data = await anilist(`query($ids:[Int],$from:Int,$to:Int){Page(perPage:50){airingSchedules(mediaId_in:$ids,airingAt_greater:$from,airingAt_lesser:$to,sort:TIME){
        airingAt episode media{id episodes format title{english userPreferred} coverImage{large}}}}}`, { ids: ids.slice(i, i + 50), from, to }, 10 * 60_000);
      for (const a of data.Page.airingSchedules) anime.push({ kind: 'anime', at: a.airingAt * 1000, episode: a.episode, total: a.media.episodes, mediaId: a.media.id,
        title: a.media.title.english || a.media.title.userPreferred, coverUrl: a.media.coverImage?.large, watching: watching.has(a.media.id) });
    }
    db.exec(`CREATE TABLE IF NOT EXISTS jacks_title_cadence(user_id TEXT NOT NULL, title_id TEXT NOT NULL, last_published TEXT, gap_days REAL, last_number REAL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id,title_id))`);
    const manga: any[] = [];
    const rows = db.prepare(`SELECT c.*,l.title_json,a.media_id FROM jacks_title_cadence c JOIN library l ON l.user_id=c.user_id AND l.title_id=c.title_id
      LEFT JOIN anilist_links a ON a.user_id=c.user_id AND a.title_id=c.title_id
      WHERE c.user_id=? AND l.status IN ('reading','planned') AND c.gap_days IS NOT NULL AND c.gap_days<=35`).all(uid(req)) as any[];
    // Only series AniList says are still releasing (finished or hiatus ones get re-uploads that look like releases).
    const linked = rows.map(r => Number(r.media_id)).filter(Boolean);
    const releasing = new Set<number>();
    for (let i = 0; i < linked.length; i += 50) {
      const data = await anilist('query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:MANGA){id status}}}', { ids: linked.slice(i, i + 50) }, 6 * 3600_000).catch(() => null);
      for (const m of data?.Page?.media || []) if (m.status === 'RELEASING') releasing.add(m.id);
    }
    for (const r of rows) {
      if (r.media_id ? !releasing.has(Number(r.media_id)) : false) continue;
      // Skip series with no chapter for a long while (several missed releases).
      if (!r.last_published || Date.now() - Date.parse(r.last_published) > Math.max(45, r.gap_days * 4) * 86400_000) continue;
      let t: any = {}; try { t = JSON.parse(r.title_json); } catch { /* skip */ }
      const gap = r.gap_days * 86400_000;
      let next = Date.parse(r.last_published) + gap, number = r.last_number != null ? Math.floor(Number(r.last_number)) + 1 : null;
      // If the expected day has passed, the chapter is late rather than skipped: same number, next slot.
      while (next < from * 1000 - 2 * 86400_000) next += gap;
      for (; next < to * 1000; next += gap, number = number != null ? number + 1 : null)
        if (next >= from * 1000) manga.push({ kind: 'manga', at: next, estimated: true, chapter: number, gapDays: r.gap_days, titleId: r.title_id, title: t.title || 'Unknown', coverUrl: t.coverUrl });
    }
    const suggested = req.query.suggest === '1' ? await suggestions(uid(req), from, to).catch(() => []) : [];
    res.json({ items: [...anime, ...manga, ...suggested].sort((a, b) => a.at - b.at) });
  });
  // Shows airing in the range that aren't on your list, ranked by how well their genres match what you watch
  // (weighted by your scores) and how popular they are. AniList has no release schedule for manga, so anime only.
  async function suggestions(user: string, from: number, to: number) {
    const list = db.prepare("SELECT media_id,status,score FROM jacks_anime_list WHERE user_id=?").all(user) as any[];
    const onList = new Set(list.map(r => Number(r.media_id)));
    const liked = list.filter(r => r.status !== 'DROPPED' && r.status !== 'PLANNING');
    if (liked.length < 3) return [];
    const weight = new Map<number, number>(liked.map(r => [Number(r.media_id), r.score ? Math.max(0.2, (Number(r.score) - 4) / 6) : 0.6]));
    const genres: Record<string, number> = {};
    const ids = [...weight.keys()];
    for (let i = 0; i < ids.length && i < 400; i += 50) {
      const data = await anilist('query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id genres}}}', { ids: ids.slice(i, i + 50) }, 24 * 3600_000);
      for (const m of data.Page.media) for (const g of m.genres || []) genres[g] = (genres[g] || 0) + (weight.get(m.id) || 0.5);
    }
    const total = Object.values(genres).reduce((a, b) => a + b, 0) || 1;
    const shows = new Map<number, { m: any; eps: any[] }>();
    for (let page = 1; page <= 4; page++) {
      const data = await anilist(`query($from:Int,$to:Int,$p:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME){
        airingAt episode media{id episodes format isAdult popularity averageScore genres countryOfOrigin title{english userPreferred} coverImage{large}}}}}`, { from, to, p: page }, 3 * 3600_000);
      for (const a of data.Page.airingSchedules) {
        const m = a.media;
        if (!m || m.isAdult || onList.has(m.id) || !['TV', 'TV_SHORT', 'ONA'].includes(m.format) || m.countryOfOrigin === 'CN') continue;
        if (!shows.has(m.id)) shows.set(m.id, { m, eps: [] });
        shows.get(m.id)!.eps.push(a);
      }
      if (!data.Page.pageInfo?.hasNextPage) break;
    }
    const scored = [...shows.values()].map(({ m, eps }) => {
      const match = (m.genres || []).reduce((sum: number, g: string) => sum + (genres[g] || 0) / total, 0);
      return { m, eps, score: match * Math.sqrt(m.popularity || 1) * (m.averageScore ? m.averageScore / 70 : 0.9) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 10);
    return scored.flatMap(({ m, eps }) => eps.map(a => ({ kind: 'anime', suggested: true, at: a.airingAt * 1000, episode: a.episode, total: m.episodes, mediaId: m.id,
      title: m.title.english || m.title.userPreferred, coverUrl: m.coverImage?.large, genres: (m.genres || []).slice(0, 2) })));
  }
  // Small per-profile settings for add-on pages (e.g. YouTube channels you follow).
  db.exec('CREATE TABLE IF NOT EXISTS jacks_prefs(user_id TEXT NOT NULL, key TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY(user_id,key))');
  const PREF_KEYS = z.enum(['youtube', 'friends']);
  router.get('/prefs/:key', (req, res) => {
    const key = PREF_KEYS.parse(req.params.key);
    const row: any = db.prepare('SELECT json FROM jacks_prefs WHERE user_id=? AND key=?').get(uid(req), key);
    res.json({ value: row ? JSON.parse(String(row.json)) : null });
  });
  router.put('/prefs/:key', (req, res) => {
    const key = PREF_KEYS.parse(req.params.key);
    const value = key === 'friends'
      ? z.object({ steam: z.array(z.string().regex(/^\d{17}$/)).max(250).default([]), anilist: z.array(z.string().min(1).max(40)).max(250).default([]) }).strict().parse(req.body)
      : z.object({ channels: z.array(z.object({ q: z.string().min(1).max(100), name: z.string().max(120).optional(), avatar: z.string().max(500).optional() })).max(40) }).strict().parse(req.body);
    db.prepare('INSERT INTO jacks_prefs VALUES(?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET json=excluded.json').run(uid(req), key, JSON.stringify(value));
    res.json({ value });
  });
  router.get('/list', (req, res) => {
    res.json({ entries: db.prepare('SELECT * FROM jacks_anime_list WHERE user_id=? ORDER BY updated_at DESC').all(uid(req)).map(row) });
  });
  router.put('/list/:id', (req, res) => {
    const mediaId = z.coerce.number().int().positive().max(2147483647).parse(req.params.id);
    const input = z.object({ status: STATUS, progress: z.number().int().min(0).max(10000), score: z.number().min(0).max(10).nullish(),
      media: mediaInfo, day }).strict().parse(req.body);
    const before = row(db.prepare('SELECT * FROM jacks_anime_list WHERE user_id=? AND media_id=?').get(uid(req), mediaId));
    const progress = input.media.episodes ? Math.min(input.progress, input.media.episodes) : input.progress;
    db.prepare(`INSERT INTO jacks_anime_list VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,media_id) DO UPDATE SET status=excluded.status,
      progress=excluded.progress,score=excluded.score,title=excluded.title,cover_url=excluded.cover_url,episodes=excluded.episodes,
      duration=excluded.duration,format=excluded.format,updated_at=excluded.updated_at`).run(uid(req), mediaId, input.status, progress,
      input.score ?? before?.score ?? null, input.media.title, input.media.coverUrl ?? null, input.media.episodes ?? null,
      input.media.duration ?? null, input.media.format ?? null, Date.now());
    const watched = progress - (before?.progress ?? 0);
    if (watched > 0) db.prepare(`INSERT INTO jacks_watch_log VALUES(?,?,?,?,?) ON CONFLICT(user_id,day,media_id) DO UPDATE SET
      episodes=episodes+excluded.episodes,minutes=minutes+excluded.minutes`).run(uid(req), input.day, mediaId, watched, watched * (input.media.duration || 24));
    // Going back (a mis-click) takes the episodes off today's count again.
    if (watched < 0) db.prepare(`UPDATE jacks_watch_log SET episodes=MAX(0,episodes+?),minutes=MAX(0,minutes+?) WHERE user_id=? AND day=? AND media_id=?`)
      .run(watched, watched * (input.media.duration || 24), uid(req), input.day, mediaId);
    res.json({ entry: row(db.prepare('SELECT * FROM jacks_anime_list WHERE user_id=? AND media_id=?').get(uid(req), mediaId)) });
  });
  router.delete('/list/:id', (req, res) => {
    const mediaId = z.coerce.number().int().positive().parse(req.params.id);
    db.prepare('DELETE FROM jacks_anime_list WHERE user_id=? AND media_id=?').run(uid(req), mediaId);
    // Removing a show the same day you added episodes undoes today's count for it.
    const today = day.safeParse(req.query.day);
    if (today.success) db.prepare('DELETE FROM jacks_watch_log WHERE user_id=? AND day=? AND media_id=?').run(uid(req), today.data, mediaId);
    res.json({ ok: true });
  });
  // Bring in an AniList list. The newer side wins. Episodes watched elsewhere (e.g. Stremio
  // scrobbling to AniList) count as watch time on the day AniList recorded them, but only
  // for shows already here or updated in the last 3 days, so a first import isn't counted.
  router.post('/list/import', (req, res) => {
    const offset = z.coerce.number().int().min(-900).max(900).default(0).parse(req.body.offset);
    const dayOf = (seconds: number) => new Date(seconds * 1000 + offset * 60_000).toISOString().slice(0, 10);
    const logWatch = db.prepare(`INSERT INTO jacks_watch_log VALUES(?,?,?,?,?) ON CONFLICT(user_id,day,media_id) DO UPDATE SET
      episodes=episodes+excluded.episodes,minutes=minutes+excluded.minutes`);
    const entries = z.array(z.object({ mediaId: z.number().int().positive(), status: STATUS, progress: z.number().int().min(0).max(10000),
      score: z.number().min(0).max(10).nullish(), updatedAt: z.number().int().min(0), media: mediaInfo })).max(5000).parse(req.body.entries);
    let changed = 0;
    for (const entry of entries) {
      const local: any = db.prepare('SELECT updated_at,progress FROM jacks_anime_list WHERE user_id=? AND media_id=?').get(uid(req), entry.mediaId);
      if (local && Number(local.updated_at) >= entry.updatedAt * 1000) continue;
      const recent = Date.now() - entry.updatedAt * 1000 < 3 * 86400_000;
      const watched = entry.progress - (local ? Number(local.progress) : 0);
      if (watched > 0 && (local || recent) && entry.updatedAt)
        logWatch.run(uid(req), dayOf(entry.updatedAt), entry.mediaId, watched, watched * (entry.media.duration || 24));
      db.prepare(`INSERT INTO jacks_anime_list VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,media_id) DO UPDATE SET status=excluded.status,
        progress=excluded.progress,score=excluded.score,title=excluded.title,cover_url=excluded.cover_url,episodes=excluded.episodes,
        duration=excluded.duration,format=excluded.format,updated_at=excluded.updated_at`).run(uid(req), entry.mediaId, entry.status, entry.progress,
        entry.score || null, entry.media.title, entry.media.coverUrl ?? null, entry.media.episodes ?? null, entry.media.duration ?? null,
        entry.media.format ?? null, entry.updatedAt * 1000);
      changed++;
    }
    res.json({ changed });
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    res.status(error instanceof z.ZodError ? 400 : error.status || 500)
      .json({ error: { message: error instanceof z.ZodError ? 'Invalid anime request.' : error instanceof AnimeError ? error.message : 'Anime request failed.' } });
  });
  return router;
}
