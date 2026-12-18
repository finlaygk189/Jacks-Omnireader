// Sekai: a private summary for Yotei (my week planner on the same server), so it can show how much
// of each week went on reading, watching and games. Yotei sends the key from data/yotei-token
// (made on first start); nothing else can read this. Only my own copy has the file Yotei looks for,
// but every copy guards the endpoint with its own key.
import type { Request, Response } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DB } from './db';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function yoteiSummary(db: DB, dataDir: string, userId: () => string | undefined) {
  const tokenFile = join(dataDir, 'yotei-token');
  if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(24).toString('base64url') + '\n', { mode: 0o600 });
  const token = () => readFileSync(tokenFile, 'utf8').trim();
  let steamCache: { at: number; games: { appid: number; name: string; minutes: number }[] } | null = null;

  async function steamTotals() {
    let cfg: { apiKey?: string; steamId?: string } = {};
    try { cfg = JSON.parse(readFileSync(join(dataDir, 'steam.json'), 'utf8')); } catch { return null; }
    if (!cfg.apiKey || !cfg.steamId) return null;
    if (steamCache && Date.now() - steamCache.at < 10 * 60_000) return steamCache.games;
    const url = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?${new URLSearchParams({
      key: cfg.apiKey, steamid: cfg.steamId, include_appinfo: '1', include_played_free_games: '1', format: 'json' })}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r?.ok) return null;
    const games = ((await r.json()).response?.games || []).map((g: any) => ({ appid: g.appid, name: g.name, minutes: g.playtime_forever || 0 }));
    steamCache = { at: Date.now(), games };
    return games;
  }

  return async (req: Request, res: Response) => {
    const given = Buffer.from(String(req.get('authorization') || '').replace(/^Bearer\s+/i, ''));
    const good = Buffer.from(token());
    if (given.length !== good.length || !timingSafeEqual(given, good)) { res.sendStatus(404); return; }
    const uid = userId();
    if (!uid) { res.status(409).json({ error: { message: 'No library chosen yet.' } }); return; }
    const q = z.object({
      from: z.string().regex(DAY), to: z.string().regex(DAY),
      offset: z.coerce.number().int().min(-900).max(900).default(0), // minutes east of UTC
    }).parse(req.query);
    const shift = `${q.offset >= 0 ? '+' : ''}${q.offset} minutes`;

    const days = new Map<string, { readingSeconds: number; chapters: number; episodes: number; watchMinutes: number }>();
    const at = (d: string) => { if (!days.has(d)) days.set(d, { readingSeconds: 0, chapters: 0, episodes: 0, watchMinutes: 0 }); return days.get(d)!; };

    const names = new Map<string, string>();
    for (const r of db.prepare('SELECT title_id,title_json FROM library WHERE user_id=?').all(uid) as any[]) {
      try { names.set(String(r.title_id), JSON.parse(r.title_json).title || 'Unknown title'); } catch { /* */ }
    }
    for (const r of db.prepare('SELECT title_id,name FROM jacks_title_meta WHERE user_id=?').all(uid) as any[]) if (!names.has(String(r.title_id))) names.set(String(r.title_id), String(r.name));

    const reading = new Map<string, number>();
    for (const r of db.prepare('SELECT day,title_id,SUM(seconds) AS s FROM jacks_read_time WHERE user_id=? AND day>=? AND day<=? GROUP BY day,title_id').all(uid, q.from, q.to) as any[]) {
      at(r.day).readingSeconds += Number(r.s);
      const n = names.get(String(r.title_id)) || 'Unknown title';
      reading.set(n, (reading.get(n) || 0) + Number(r.s));
    }
    for (const r of db.prepare(`SELECT date(updated_at,?) AS d,COUNT(*) AS n FROM reading_history WHERE user_id=? AND date(updated_at,?)>=? AND date(updated_at,?)<=? GROUP BY d`)
      .all(shift, uid, shift, q.from, shift, q.to) as any[]) at(r.d).chapters += Number(r.n);

    const watched = new Map<string, number>();
    for (const r of db.prepare(`SELECT w.day,w.episodes,w.minutes,a.title FROM jacks_watch_log w LEFT JOIN jacks_anime_list a ON a.user_id=w.user_id AND a.media_id=w.media_id
      WHERE w.user_id=? AND w.day>=? AND w.day<=?`).all(uid, q.from, q.to) as any[]) {
      const d = at(r.day); d.episodes += Number(r.episodes); d.watchMinutes += Number(r.minutes);
      const t = String(r.title || 'Anime');
      watched.set(t, (watched.get(t) || 0) + Number(r.episodes));
    }

    res.json({
      days: [...days].map(([day, v]) => ({ day, ...v })).sort((a, b) => a.day.localeCompare(b.day)),
      topReading: [...reading].map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds).slice(0, 5),
      topWatching: [...watched].map(([title, episodes]) => ({ title, episodes })).sort((a, b) => b.episodes - a.episodes).slice(0, 5),
      steam: await steamTotals(), // lifetime minutes per game; Yotei works out each day from daily snapshots
    });
  };
}
