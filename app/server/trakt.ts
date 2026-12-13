// Sekai: films and TV from Trakt (trakt.tv), which Stremio can scrobble to.
// You add your Trakt username and the Client ID of your own free Trakt app; both live in
// data/trakt.json. Only public profile data is read, so no Trakt password or secret is used.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const API = 'https://api.trakt.tv';
class TraktError extends Error { constructor(message: string, public status = 502) { super(message); } }

export function traktRoutes(dataDir: string, isLocal: (req: Request) => boolean) {
  const file = join(dataDir, 'trakt.json');
  const read = (): { username?: string; clientId?: string } => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (v: object) => { writeFileSync(file + '.tmp', JSON.stringify(v), { mode: 0o600 }); renameSync(file + '.tmp', file); };
  const cache = new Map<string, { at: number; data: any }>();

  async function call(path: string, ttl = 30 * 60_000, settings = read()) {
    if (!settings.clientId || !settings.username) throw new TraktError('Connect Trakt first.', 400);
    const key = settings.username + path;
    const hit = cache.get(key);
    if (ttl && hit && Date.now() - hit.at < ttl) return hit.data;
    const response = await fetch(API + path, {
      headers: { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': settings.clientId, 'User-Agent': 'Sekai/1.0' },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response) throw new TraktError('Trakt could not be reached.');
    if (response.status === 401 || response.status === 403) throw new TraktError('Trakt rejected the Client ID.', 400);
    if (response.status === 404) throw new TraktError(`No public Trakt profile called "${settings.username}". Check the username, and that the profile isn't private.`, 404);
    if (!response.ok) throw new TraktError(`Trakt returned ${response.status}.`);
    const data = await response.json();
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), data });
    return data;
  }
  const poster = (images: any) => { const p = images?.poster?.[0] || images?.thumb?.[0]; return p ? (String(p).startsWith('http') ? p : 'https://' + p) : null; };
  const slugUser = (u: string) => encodeURIComponent(u.trim().toLowerCase());

  const router = Router();
  router.get('/status', (_req, res) => { const s = read(); res.json({ configured: !!s.username && !!s.clientId, username: s.username || null }); });
  router.put('/settings', async (req, res) => {
    if (!isLocal(req)) throw new TraktError('Set up Trakt from the PC.', 403);
    const input = z.object({
      username: z.string().trim().min(1).max(60).regex(/^[\w.-]+$/, 'Enter your Trakt username (the part after trakt.tv/users/).'),
      clientId: z.string().trim().regex(/^[a-f0-9]{64}$/i, "That doesn't look like a Trakt Client ID (64 letters and numbers)."),
    }).strict().parse(req.body);
    const next = { username: input.username, clientId: input.clientId.toLowerCase() };
    await call(`/users/${slugUser(next.username)}/stats`, 0, next);
    write(next); cache.clear();
    res.json({ ok: true });
  });
  router.delete('/settings', (req, res) => {
    if (!isLocal(req)) throw new TraktError('Disconnect Trakt from the PC.', 403);
    write({}); cache.clear(); res.json({ ok: true });
  });
  router.get('/summary', async (_req, res) => {
    const u = slugUser(read().username || '');
    const [stats, shows, movies, history] = await Promise.all([
      call(`/users/${u}/stats`),
      call(`/users/${u}/watched/shows?extended=noseasons,images`).catch(() => []),
      call(`/users/${u}/watched/movies?extended=images`).catch(() => []),
      call(`/users/${u}/history?limit=30&extended=images`, 10 * 60_000).catch(() => []),
    ]);
    const show = (s: any) => ({ title: s.title, year: s.year, slug: s.ids?.slug, poster: poster(s.images), url: s.ids?.slug ? `https://trakt.tv/shows/${s.ids.slug}` : null });
    const movie = (m: any) => ({ title: m.title, year: m.year, slug: m.ids?.slug, poster: poster(m.images), url: m.ids?.slug ? `https://trakt.tv/movies/${m.ids.slug}` : null });
    res.json({
      username: read().username,
      stats: {
        movies: { watched: stats.movies?.watched || 0, minutes: stats.movies?.minutes || 0 },
        shows: { watched: stats.shows?.watched || 0 },
        episodes: { watched: stats.episodes?.watched || 0, minutes: stats.episodes?.minutes || 0 },
      },
      shows: (shows || []).map((s: any) => ({ ...show(s.show), plays: s.plays || 0, last: s.last_watched_at })).sort((a: any, b: any) => String(b.last).localeCompare(String(a.last))),
      movies: (movies || []).map((m: any) => ({ ...movie(m.movie), plays: m.plays || 0, last: m.last_watched_at })).sort((a: any, b: any) => String(b.last).localeCompare(String(a.last))),
      history: (history || []).map((h: any) => h.type === 'episode'
        ? { at: h.watched_at, kind: 'episode', ...show(h.show), episode: h.episode ? { season: h.episode.season, number: h.episode.number, title: h.episode.title } : null }
        : { at: h.watched_at, kind: 'movie', ...movie(h.movie) }),
    });
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    const status = error instanceof z.ZodError ? 400 : error instanceof TraktError ? error.status : 500;
    res.status(status).json({ error: { message: error instanceof z.ZodError ? error.issues[0]?.message || 'Check the details.' : error instanceof TraktError ? error.message : 'Trakt is unavailable right now.' } });
  });
  return router;
}
