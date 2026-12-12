// Jacks-Omnireader: Steam games, playtime and achievements via Steam's official Web API.
// You add your own free Web API key (steamcommunity.com/dev/apikey) and your profile in
// the Games tab; the key is kept in data/steam.json and never sent back to the browser.
// Your Steam profile's "Game details" must be public for games and achievements to show.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const API = 'https://api.steampowered.com';
class SteamError extends Error { constructor(message: string, public status = 502) { super(message); } }

export function steamRoutes(dataDir: string, isLocal: (req: Request) => boolean) {
  const file = join(dataDir, 'steam.json');
  const read = (): { apiKey?: string; steamId?: string } => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (v: object) => { writeFileSync(file + '.tmp', JSON.stringify(v), { mode: 0o600 }); renameSync(file + '.tmp', file); };
  const cache = new Map<string, { at: number; data: any }>();

  async function call(path: string, params: Record<string, string | number>, ttl = 10 * 60_000) {
    const { apiKey } = read();
    if (!apiKey) throw new SteamError('Add your Steam Web API key first.', 400);
    const url = `${API}${path}?${new URLSearchParams({ key: apiKey, format: 'json', ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`;
    const key = path + JSON.stringify(params);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!response) throw new SteamError('Steam could not be reached.');
    if (response.status === 401 || response.status === 403) throw new SteamError('Steam rejected the API key, or the profile is private.', response.status);
    if (!response.ok) throw new SteamError(`Steam returned ${response.status}.`);
    const data = await response.json();
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), data });
    return data;
  }
  async function resolveId(input: string) {
    const raw = input.trim().replace(/\/+$/, '');
    const id = raw.match(/(?:profiles\/)?(\d{17})$/)?.[1];
    if (id) return id;
    const vanity = raw.match(/(?:\/id\/)?([\w-]{2,32})$/)?.[1];
    if (!vanity) throw new SteamError('Enter your Steam profile link or SteamID.', 400);
    const r = await call('/ISteamUser/ResolveVanityURL/v1/', { vanityurl: vanity }, 0);
    if (r.response?.success !== 1) throw new SteamError(`No Steam profile called "${vanity}".`, 404);
    return String(r.response.steamid);
  }

  const router = Router();
  router.get('/status', (_req, res) => { const s = read(); res.json({ configured: !!s.apiKey && !!s.steamId, hasKey: !!s.apiKey, steamId: s.steamId || null }); });
  router.put('/settings', async (req, res) => {
    if (!isLocal(req)) throw new SteamError('Set up Steam from the PC.', 403);
    const input = z.object({ apiKey: z.string().trim().regex(/^[A-Fa-f0-9]{32}$/, 'That doesn\'t look like a Steam Web API key (32 letters and numbers).').optional(),
      profile: z.string().trim().min(2).max(200) }).strict().parse(req.body);
    const before = read();
    if (input.apiKey) write({ ...before, apiKey: input.apiKey.toUpperCase() });
    try {
      const steamId = await resolveId(input.profile);
      write({ ...read(), steamId });
      cache.clear();
      res.json({ ok: true, steamId });
    } catch (error) { write(before); throw error; }
  });
  router.delete('/settings', (req, res) => {
    if (!isLocal(req)) throw new SteamError('Disconnect Steam from the PC.', 403);
    write({}); cache.clear(); res.json({ ok: true });
  });
  router.get('/summary', async (_req, res) => {
    const { steamId } = read();
    if (!steamId) throw new SteamError('Connect Steam first.', 400);
    const [player, owned, recent, level] = await Promise.all([
      call('/ISteamUser/GetPlayerSummaries/v2/', { steamids: steamId }),
      call('/IPlayerService/GetOwnedGames/v1/', { steamid: steamId, include_appinfo: 1, include_played_free_games: 1 }),
      call('/IPlayerService/GetRecentlyPlayedGames/v1/', { steamid: steamId, count: 12 }).catch(() => ({ response: {} })),
      call('/IPlayerService/GetSteamLevel/v1/', { steamid: steamId }).catch(() => ({ response: {} })),
    ]);
    const p = player.response?.players?.[0];
    const games = (owned.response?.games || []).map((g: any) => ({ appid: g.appid, name: g.name, minutes: g.playtime_forever || 0,
      recentMinutes: g.playtime_2weeks || 0, lastPlayed: g.rtime_last_played ? g.rtime_last_played * 1000 : null }));
    if (!p) throw new SteamError('Steam profile not found.', 404);
    res.json({
      player: { name: p.personaname, avatar: p.avatarfull, url: p.profileurl, online: p.personastate > 0, playing: p.gameextrainfo || null, level: level.response?.player_level ?? null },
      private: !owned.response?.games && p.communityvisibilitystate !== 3,
      games, recent: (recent.response?.games || []).map((g: any) => ({ appid: g.appid, name: g.name, recentMinutes: g.playtime_2weeks || 0, minutes: g.playtime_forever || 0 })),
    });
  });
  // Artwork for games whose image lives at a unique address (newer releases): ask the public store.
  const art = new Map<number, string | null>();
  router.get('/art/:appid', async (req, res) => {
    const appid = z.coerce.number().int().positive().parse(req.params.appid);
    if (!art.has(appid)) {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const j: any = r?.ok ? await r.json().catch(() => null) : null;
      const url = j?.[appid]?.data?.header_image || null;
      art.set(appid, typeof url === 'string' && /^https:\/\/[\w.-]+\.steamstatic\.com\//.test(url) ? url : null);
    }
    const url = art.get(appid);
    if (!url) { res.status(404).end(); return; }
    res.set('Cache-Control', 'max-age=86400').redirect(302, url);
  });
  router.get('/achievements/:appid', async (req, res) => {
    const appid = z.coerce.number().int().positive().parse(req.params.appid);
    const { steamId } = read();
    if (!steamId) throw new SteamError('Connect Steam first.', 400);
    const [mine, schema, global] = await Promise.all([
      call('/ISteamUserStats/GetPlayerAchievements/v1/', { steamid: steamId, appid, l: 'english' }).catch(() => null),
      call('/ISteamUserStats/GetSchemaForGame/v2/', { appid, l: 'english' }, 24 * 3600_000).catch(() => null),
      call('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: appid }, 24 * 3600_000).catch(() => null),
    ]);
    const defs = schema?.game?.availableGameStats?.achievements || [];
    if (!defs.length) { res.json({ appid, total: 0, unlocked: 0, achievements: [] }); return; }
    const got = new Map((mine?.playerstats?.achievements || []).map((a: any) => [a.apiname, a]));
    const rarity = new Map((global?.achievementpercentages?.achievements || []).map((a: any) => [a.name, Number(a.percent)]));
    const achievements = defs.map((d: any) => {
      const a: any = got.get(d.name);
      return { id: d.name, name: d.displayName, description: d.hidden && !a?.achieved ? 'Hidden achievement' : d.description || '',
        icon: a?.achieved ? d.icon : d.icongray, unlocked: !!a?.achieved, unlockedAt: a?.unlocktime ? a.unlocktime * 1000 : null, rarity: rarity.get(d.name) ?? null };
    }).sort((x: any, y: any) => Number(y.unlocked) - Number(x.unlocked) || (y.unlockedAt || 0) - (x.unlockedAt || 0) || (y.rarity ?? 0) - (x.rarity ?? 0));
    res.json({ appid, total: achievements.length, unlocked: achievements.filter((a: any) => a.unlocked).length, achievements });
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    res.status(error instanceof z.ZodError ? 400 : error.status || 500)
      .json({ error: { message: error instanceof z.ZodError ? (error.issues?.[0]?.message || 'Invalid request.') : error instanceof SteamError ? error.message : 'Steam request failed.' } });
  });
  return router;
}
