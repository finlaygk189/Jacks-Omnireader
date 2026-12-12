import type { Request, Response } from 'express';

/** Jacks-Omnireader: YouTube search and playlist listing for the reader soundtrack.
 *  Reads the public YouTube pages (no API key) and returns only ids, titles and counts.
 *  Playback itself happens in YouTube's own embedded player in the browser. */
const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'en-GB,en;q=0.9',
  // Skip the EU/UK cookie consent interstitial.
  Cookie: 'SOCS=CAI; CONSENT=YES+cb',
};
const idPattern = /^[A-Za-z0-9_-]{6,64}$/;

async function initialData(url: string): Promise<unknown> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw Error(`YouTube returned ${r.status}`);
  const html = await r.text();
  const m = html.match(/(?:var ytInitialData|window\["ytInitialData"\])\s*=\s*(\{.+?\});\s*<\/script>/s);
  if (!m) throw Error('YouTube page format not recognised');
  return JSON.parse(m[1]);
}

const text = (v: any): string => v?.simpleText ?? v?.content ?? (Array.isArray(v?.runs) ? v.runs.map((r: any) => r.text).join('') : '') ?? '';
function walk(node: any, visit: (key: string, value: any) => void, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return;
  for (const [k, v] of Object.entries(node)) { visit(k, v); walk(v, visit, depth + 1); }
}
const count = (s: string) => Number(String(s || '').replace(/[^\d]/g, '')) || 0;

export type YtItem = { type: 'playlist' | 'video'; id: string; name: string; by: string; count?: number; length?: string; when?: string; views?: string };

export async function youtubeSearch(q: string, playlistsOnly: boolean, newest = false): Promise<YtItem[]> {
  // sp: playlists only, or (Jacks-Omnireader) videos sorted by upload date.
  const url = 'https://www.youtube.com/results?' + new URLSearchParams({ search_query: q, ...(playlistsOnly ? { sp: 'EgIQAw==' } : newest ? { sp: 'CAISAhAB' } : {}) });
  const data = await initialData(url);
  const out: YtItem[] = [];
  const seen = new Set<string>();
  walk(data, (k, v) => {
    if (k === 'videoRenderer' && v?.videoId && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      out.push({ type: 'video', id: v.videoId, name: text(v.title), by: text(v.ownerText), length: text(v.lengthText), when: text(v.publishedTimeText), views: text(v.shortViewCountText) });
    } else if (k === 'playlistRenderer' && v?.playlistId && !seen.has(v.playlistId)) {
      seen.add(v.playlistId);
      out.push({ type: 'playlist', id: v.playlistId, name: text(v.title), by: text(v.shortBylineText), count: count(v.videoCount) });
    } else if (k === 'lockupViewModel' && v?.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && v?.contentId && !seen.has(v.contentId)) {
      seen.add(v.contentId);
      const meta = v.metadata?.lockupMetadataViewModel;
      let badge = '';
      walk(v.contentImage, (kk, vv) => { if (kk === 'text' && typeof vv === 'string' && /video|track|song/i.test(vv)) badge ||= vv; });
      let by = '';
      walk(meta?.metadata, (kk, vv) => { if (kk === 'content' && typeof vv === 'string' && !by) by = vv; });
      out.push({ type: 'playlist', id: v.contentId, name: text(meta?.title), by, count: count(badge) });
    }
  });
  return out.filter(i => i.name && idPattern.test(i.id)).slice(0, 20);
}

export async function youtubePlaylist(id: string): Promise<{ name: string; tracks: { id: string; name: string }[] }> {
  const data: any = await initialData('https://www.youtube.com/playlist?' + new URLSearchParams({ list: id }));
  let name = '';
  walk(data, (k, v) => { if (!name && (k === 'playlistHeaderRenderer' || k === 'pageHeaderViewModel')) name = text(v.title) || text(v?.title?.dynamicTextViewModel?.text); });
  if (!name) name = String(data?.metadata?.playlistMetadataRenderer?.title || 'YouTube playlist');
  const tracks: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  const push = (id: string, name: string) => { if (id && name && !seen.has(id)) { seen.add(id); tracks.push({ id, name }); } };
  walk(data, (k, v) => {
    // Older layout.
    if (k === 'playlistVideoRenderer' && v?.videoId && v.isPlayable !== false) push(v.videoId, text(v.title));
    // Newer layout: each video is a "lockup" view model.
    else if (k === 'lockupViewModel' && v?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && v?.contentId)
      push(v.contentId, text(v.metadata?.lockupMetadataViewModel?.title));
  });
  // Last resort for layouts we don't know yet: anything with a video id and a title.
  if (!tracks.length) walk(data, (_k, v) => {
    if (v && typeof v === 'object' && typeof v.videoId === 'string' && v.title) push(v.videoId, text(v.title));
  });
  return { name, tracks: tracks.filter(t => idPattern.test(t.id) && t.name && !/^\[(deleted|private) video\]$/i.test(t.name)) };
}

/** Which videos YouTube lets other sites embed. oEmbed answers 401/403 when the owner has
 *  turned embedding off and 404 when the video is gone or private. Region blocks aren't
 *  visible here; the player skips those when it meets them. */
export async function youtubeEmbeddable(ids: string[]): Promise<string[]> {
  const ok: string[] = [];
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        const url = 'https://www.youtube.com/oembed?' + new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' });
        const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
        if (r.ok || r.status >= 500) ok.push(id); // a YouTube hiccup isn't proof it's blocked
      } catch { ok.push(id); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, ids.length) }, worker));
  return ids.filter(id => ok.includes(id));
}

/** Jacks-Omnireader: a channel's latest uploads, found by handle (@GrandLineReview) or by name. */
export async function youtubeChannel(query: string): Promise<{ channel: { id: string; name: string; handle: string; avatar: string } | null; videos: YtItem[] }> {
  let id = '', name = '', handle = '', avatar = '';
  const direct = /^@[\w.-]{3,40}$/.test(query.trim()) ? query.trim() : '';
  if (!direct) {
    const data = await initialData('https://www.youtube.com/results?' + new URLSearchParams({ search_query: query, sp: 'EgIQAg==' }));
    // Prefer the channel whose name or @handle matches what was typed; YouTube's first result can differ.
    const found: { id: string; name: string; handle: string; avatar: string }[] = [];
    walk(data, (k, v) => {
      if (k !== 'channelRenderer' || !v?.channelId) return;
      const h = String(v.subscriberCountText?.simpleText || '').startsWith('@') ? v.subscriberCountText.simpleText : (v.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '').replace(/^\//, '');
      found.push({ id: v.channelId, name: text(v.title), handle: h, avatar: v.thumbnail?.thumbnails?.slice(-1)[0]?.url || '' });
    });
    const plain = (x: string) => x.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]/g, '');
    const best = found.find(c => plain(c.name) === plain(query) || plain(c.handle) === plain(query)) || found[0];
    if (!best) return { channel: null, videos: [] };
    ({ id, name, handle, avatar } = best);
  }
  const page = await initialData(direct ? `https://www.youtube.com/${direct}/videos` : `https://www.youtube.com/channel/${id}/videos`);
  walk(page, (k, v) => {
    if (k === 'channelMetadataRenderer' && v) { id ||= v.externalId; name ||= v.title; avatar ||= v.avatar?.thumbnails?.slice(-1)[0]?.url || ''; handle ||= direct; }
  });
  const videos: YtItem[] = [], seen = new Set<string>();
  walk(page, (k, v) => {
    if (k === 'videoRenderer' && v?.videoId && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      videos.push({ type: 'video', id: v.videoId, name: text(v.title), by: name, length: text(v.lengthText), when: text(v.publishedTimeText), views: text(v.shortViewCountText || v.viewCountText) });
    } else if (k === 'lockupViewModel' && v?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && v?.contentId && !seen.has(v.contentId)) {
      seen.add(v.contentId);
      const meta = v.metadata?.lockupMetadataViewModel;
      const parts: string[] = [];
      walk(meta?.metadata, (kk, vv) => { if (kk === 'content' && typeof vv === 'string') parts.push(vv); });
      videos.push({ type: 'video', id: v.contentId, name: text(meta?.title), by: name, views: parts.find(p => /view/i.test(p)) || '', when: parts.find(p => /ago/i.test(p)) || '' });
    }
  });
  return { channel: id ? { id, name, handle, avatar: avatar.replace(/^\/\//, 'https://') } : null, videos: videos.filter(x => x.name && /^[A-Za-z0-9_-]{11}$/.test(x.id)).slice(0, 18) };
}

export function youtubeRoutes() {
  return {
    search: async (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
      if (!q) { res.status(400).json({ error: { message: 'Missing search' } }); return; }
      try { res.json({ items: await youtubeSearch(q, req.query.playlists === '1', req.query.newest === '1') }); }
      catch (e) { res.status(502).json({ error: { message: (e as Error).message } }); }
    },
    channel: async (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
      if (!q) { res.status(400).json({ error: { message: 'Missing channel' } }); return; }
      try { res.json(await youtubeChannel(q)); }
      catch (e) { res.status(502).json({ error: { message: (e as Error).message } }); }
    },
    embeddable: async (req: Request, res: Response) => {
      const ids = String(req.query.ids || '').split(',').filter(id => /^[A-Za-z0-9_-]{11}$/.test(id)).slice(0, 200);
      try { res.json({ ok: await youtubeEmbeddable(ids) }); }
      catch (e) { res.status(502).json({ error: { message: (e as Error).message } }); }
    },
    playlist: async (req: Request, res: Response) => {
      const id = String(req.params.id || '');
      if (!idPattern.test(id)) { res.sendStatus(404); return; }
      try { res.json(await youtubePlaylist(id)); }
      catch (e) { res.status(502).json({ error: { message: (e as Error).message } }); }
    },
  };
}
