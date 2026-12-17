// Jacks-Omnireader: Discord.
// 1. Status (Rich Presence): shows what you're reading or watching on your Discord
//    profile, through the Discord app on this PC (local IPC pipe; no Discord login here).
//    Needs the Application ID of a free app you create at discord.com/developers.
// 2. Alerts: new chapters and new episodes posted to a channel through a webhook.
// Settings live in data/discord.json and can only be changed from the PC.
// 3. Bridge: Sekai on a server has no Discord app beside it, so it hands its status to the Sekai on
//    your PC (GET /api/discord/bridge with a private key), which shows it through Discord there.
import { Router, type Request } from 'express';
import { z } from 'zod';
import net from 'node:net';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DB } from './db';

type Settings = { appId?: string; presence?: boolean; showTitles?: boolean; webhook?: string; chapterAlerts?: boolean; episodeAlerts?: boolean; bridgeUrl?: string; bridgeToken?: string };
type Activity = { kind: 'reading' | 'watching'; title: string; detail?: string; titleId?: string; mediaId?: number; url?: string };
// Profile status can't hide text behind a spoiler bar, so it shows the chapter or episode number but not its name.
export function spoilerFree(detail: string): string | null {
  const d = detail.trim();
  const m = d.match(/(?:chapter|chap\.?|ch\.?)\s*([\d.]+)/i) || d.match(/^\s*([\d.]+)\b/);
  if (m) return `Chapter ${m[1]}`;
  const ep = d.match(/(?:episode|ep\.?)\s*(\d+)/i);
  if (ep) return `Episode ${ep[1]}`;
  const ja = d.match(/第\s*([\d.０-９]+)\s*[話章回]/);
  if (ja) return `第${ja[1]}話`;
  if (/^on stremio$/i.test(d)) return d;
  return null;
}
const WEBHOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export function discordRoutes(db: DB, dataDir: string, isLocal: (req: Request) => boolean, onServer = false, relay: { address?: () => string | null; seen?: (address: string | undefined) => void } = {}) {
  const file = join(dataDir, 'discord.json');
  const read = (): Settings => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (v: Settings) => { writeFileSync(file + '.tmp', JSON.stringify(v), { mode: 0o600 }); renameSync(file + '.tmp', file); };

  // ---------- AniList covers (public API, cached) ----------
  const covers = new Map<string, { image: string | null; url: string | null }>();
  async function anilistInfo(type: 'MANGA' | 'ANIME', id: number) {
    const key = type + id;
    if (covers.has(key)) return covers.get(key)!;
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ query: `query($id:Int){Media(id:$id,type:${type}){siteUrl coverImage{large}}}`, variables: { id } }) }).catch(() => null);
    const j: any = r?.ok ? await r.json().catch(() => null) : null;
    const info = { image: j?.data?.Media?.coverImage?.large || null, url: j?.data?.Media?.siteUrl || null };
    covers.set(key, info);
    return info;
  }

  // ---------- Rich Presence over Discord's local IPC pipe ----------
  let sock: net.Socket | null = null, ready = false, connecting = false, buffer = Buffer.alloc(0), lastError = '';
  const pipe = (n: number) => process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${n}` : join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', `discord-ipc-${n}`);
  const frame = (op: number, data: unknown) => {
    const json = Buffer.from(JSON.stringify(data));
    const head = Buffer.alloc(8); head.writeInt32LE(op, 0); head.writeInt32LE(json.length, 4);
    return Buffer.concat([head, json]);
  };
  function disconnect() { try { sock?.destroy(); } catch { /* */ } sock = null; ready = false; connecting = false; }
  async function connect(appId: string) {
    if (ready || connecting || onServer) return;
    connecting = true;
    for (let n = 0; n < 10 && !sock; n++) {
      const s = await new Promise<net.Socket | null>(resolve => {
        const c = net.createConnection(pipe(n), () => resolve(c));
        c.once('error', () => resolve(null));
      });
      if (s) sock = s;
    }
    if (!sock) { connecting = false; lastError = 'Discord isn\'t running on this PC.'; return; }
    sock.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8) {
        const op = buffer.readInt32LE(0), len = buffer.readInt32LE(4);
        if (buffer.length < 8 + len) break;
        let msg: any = null; try { msg = JSON.parse(buffer.subarray(8, 8 + len).toString()); } catch { /* */ }
        buffer = buffer.subarray(8 + len);
        if (op === 1 && msg?.evt === 'READY') { ready = true; connecting = false; lastError = ''; void push(); }
        if (op === 1 && msg?.evt === 'ERROR') lastError = msg.data?.message || 'Discord refused the status.';
        if (op === 2) { lastError = msg?.message || 'Discord closed the connection (check the Application ID).'; disconnect(); }
      }
    });
    sock.on('close', disconnect);
    sock.on('error', disconnect);
    sock.write(frame(0, { v: 1, client_id: appId }));
    setTimeout(() => { if (!ready) { connecting = false; if (!lastError) lastError = 'Discord didn\'t answer.'; } }, 8000).unref();
  }

  let current: (Activity & { since: number; at: number }) | null = null;
  // From the server, when this PC is bridging for it.
  let remote: any = null, remoteKey = 'null', bridgeError = '', bridgeOkAt = 0;
  async function build(): Promise<any> {
    const s = read();
    if (!current || !s.presence) return null;
    const show = s.showTitles !== false;
    let image: string | null = null, link: string | null = null;
    if (show) {
      if (current.mediaId) ({ image, url: link } = await anilistInfo('ANIME', current.mediaId).then(i => ({ image: i.image, url: i.url })));
      else if (current.titleId) {
        const row: any = db.prepare('SELECT media_id FROM anilist_links WHERE title_id=? LIMIT 1').get(current.titleId);
        if (row) ({ image, url: link } = await anilistInfo('MANGA', Number(row.media_id)).then(i => ({ image: i.image, url: i.url })));
      }
    }
    return {
      type: current.kind === 'watching' ? 3 : 0,
      details: show ? current.title.slice(0, 120) : current.kind === 'watching' ? 'Watching anime' : 'Reading manga',
      ...(show && current.detail && spoilerFree(current.detail) ? { state: spoilerFree(current.detail)!.slice(0, 120) } : {}),
      timestamps: { start: Math.floor(current.since / 1000) },
      assets: { large_image: image || 'omnireader', large_text: show ? current.title.slice(0, 120) : 'Sekai' },
      ...(show && link ? { buttons: [{ label: 'View on AniList', url: link }] } : {}),
    };
  }
  async function push() {
    if (!ready || !sock) return;
    const activity = (await build()) || (read().presence ? remote : null);
    try { sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: randomUUID() })); } catch { disconnect(); }
  }
  // Activity is a plain object from the server: keep only what Discord takes, with sane lengths.
  const clean = (a: any) => {
    if (!a || typeof a !== 'object') return null;
    const str = (v: any) => typeof v === 'string' ? v.slice(0, 128) : undefined;
    const url = (v: any) => typeof v === 'string' && /^https:\/\//.test(v) ? v.slice(0, 512) : undefined;
    const button = Array.isArray(a.buttons) && a.buttons[0] && url(a.buttons[0].url) ? [{ label: str(a.buttons[0].label) || 'View', url: url(a.buttons[0].url)! }] : undefined;
    return { type: a.type === 3 ? 3 : 0, details: str(a.details) || 'Sekai', ...(str(a.state) ? { state: str(a.state) } : {}),
      ...(Number.isFinite(a.timestamps?.start) ? { timestamps: { start: Math.floor(a.timestamps.start) } } : {}),
      assets: { large_image: url(a.assets?.large_image) || 'omnireader', large_text: str(a.assets?.large_text) || 'Sekai' }, ...(button ? { buttons: button } : {}) };
  };
  async function pollBridge() {
    const s = read();
    if (onServer || !s.bridgeUrl || !s.bridgeToken) { if (remote) { remote = null; remoteKey = 'null'; void push(); } return; }
    try {
      const offer = relay.address?.() || null; // this PC's relay for blocked manga sources (server/relay.ts)
      const r = await fetch(`${s.bridgeUrl}/api/discord/bridge`, { headers: { Authorization: `Bearer ${s.bridgeToken}`, ...(offer ? { 'X-Sekai-Relay': offer } : {}) }, signal: AbortSignal.timeout(10_000) });
      if (r.status === 401) throw new Error('The server didn\'t accept the bridge link. Get a new one from the server.');
      if (!r.ok) throw new Error(`The server answered ${r.status}.`);
      const next = clean((await r.json()).activity);
      bridgeError = ''; bridgeOkAt = Date.now();
      const key = JSON.stringify(next);
      if (key !== remoteKey) { remote = next; remoteKey = key; if (!current) void push(); }
    } catch (error: any) {
      bridgeError = error?.name === 'TimeoutError' || error?.cause ? 'Can\'t reach your server. Is Tailscale on?' : (error?.message || 'Bridge failed.');
      if (remote) { remote = null; remoteKey = 'null'; if (!current) void push(); }
    }
  }
  const bridgeTimer = setInterval(() => { void pollBridge(); }, 15_000);
  bridgeTimer.unref();
  // On the server: the key the PC uses, and when the PC last asked.
  const keyFile = join(dataDir, 'discord-bridge.json');
  const bridgeKey = (): string => { try { return JSON.parse(readFileSync(keyFile, 'utf8')).token || ''; } catch { return ''; } };
  let bridgeSeenAt = 0;

  // Clear the status a few minutes after the last heartbeat (tab closed, stopped reading).
  const sweeper = setInterval(() => {
    const s = read();
    if (current && Date.now() - current.at > 3 * 60_000) { current = null; void push(); }
    if (s.presence && s.appId && !ready && !connecting) void connect(s.appId);
    if (!s.presence && ready) { current = null; void push(); disconnect(); }
  }, 30_000);
  sweeper.unref();

  // ---------- Webhook alerts ----------
  async function post(content: { title: string; description?: string; url?: string; image?: string | null }) {
    const s = read();
    if (!s.webhook) return false;
    const r = await fetch(s.webhook + '?wait=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ username: 'Sekai', embeds: [{ title: content.title.slice(0, 250), description: content.description?.slice(0, 1000), url: content.url,
        color: 0x3db4f2, ...(content.image && /^https:\/\//.test(content.image) ? { thumbnail: { url: content.image } } : {}) }] }) }).catch(() => null);
    return !!r?.ok;
  }
  // Chapter names can give the story away, so they go behind Discord spoiler bars: tap to reveal.
  const hide = (text: string) => `||${text.replace(/\|/g, '¦').slice(0, 180)}||`;
  function spoilerNames(chapters: { number?: number; title?: string }[]) {
    const named = chapters.filter(c => c.title && !/^\s*(chapter|ch\.?|episode|ep\.?)?\s*[\d.]+\s*$/i.test(c.title));
    const head = chapters.length > 1 ? `${chapters.length} new chapters are out.` : 'A new chapter is out.';
    if (!named.length) return head;
    return `${head}\n${named.slice(0, 8).map(c => `${c.number != null ? `Ch. ${c.number}: ` : ''}${hide(c.title!)}`).join('\n')}${named.length > 8 ? `\n…and ${named.length - 8} more` : ''}`;
  }
  async function newChapters(uid: string, titleId: string, chapters: { number?: number; title?: string }[]) {
    const s = read();
    if (!s.webhook || s.chapterAlerts === false || !chapters.length) return;
    const row: any = db.prepare('SELECT title_json FROM library WHERE user_id=? AND title_id=?').get(uid, titleId);
    let t: any = {}; try { t = JSON.parse(row?.title_json || '{}'); } catch { /* */ }
    const link: any = db.prepare('SELECT media_id FROM anilist_links WHERE user_id=? AND title_id=?').get(uid, titleId);
    const info = link ? await anilistInfo('MANGA', Number(link.media_id)) : { image: null, url: null };
    const nums = chapters.map(c => c.number).filter(n => n != null).sort((a, b) => Number(a) - Number(b));
    await post({ title: `📖 ${t.title || 'New chapter'}: ${nums.length > 1 ? `chapters ${nums[0]}–${nums[nums.length - 1]}` : nums.length ? `chapter ${nums[0]}` : 'new chapter'}`,
      description: spoilerNames(chapters), url: info.url || undefined, image: info.image || t.coverUrl });
  }
  // New episodes of shows you're watching, checked every 15 minutes from AniList's airing schedule.
  let lastEpisodeCheck = Math.floor(Date.now() / 1000);
  const episodes = setInterval(async () => {
    const s = read();
    const now = Math.floor(Date.now() / 1000), from = lastEpisodeCheck;
    lastEpisodeCheck = now;
    if (!s.webhook || s.episodeAlerts === false) return;
    let ids: number[] = [];
    try { ids = (db.prepare("SELECT DISTINCT media_id FROM jacks_anime_list WHERE status IN ('CURRENT','REPEATING')").all() as any[]).map(r => Number(r.media_id)); } catch { return; }
    if (!ids.length) return;
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ query: 'query($ids:[Int],$a:Int,$b:Int){Page(perPage:50){airingSchedules(mediaId_in:$ids,airingAt_greater:$a,airingAt_lesser:$b){episode media{siteUrl episodes title{english userPreferred} coverImage{large}}}}}',
        variables: { ids: ids.slice(0, 50), a: from, b: now + 1 } }) }).catch(() => null);
    const j: any = r?.ok ? await r.json().catch(() => null) : null;
    for (const a of j?.data?.Page?.airingSchedules || [])
      await post({ title: `📺 ${a.media.title.english || a.media.title.userPreferred}: episode ${a.episode}${a.media.episodes ? ` of ${a.media.episodes}` : ''}`,
        description: 'Out now. It can take a little while to reach streaming services.', url: a.media.siteUrl, image: a.media.coverImage?.large });
  }, 15 * 60_000);
  episodes.unref();

  // ---------- Routes ----------
  const router = Router();
  const view = () => { const s = read(); return { appId: s.appId || '', presence: !!s.presence, showTitles: s.showTitles !== false, webhook: !!s.webhook,
    chapterAlerts: s.chapterAlerts !== false, episodeAlerts: s.episodeAlerts !== false, connected: ready, error: s.presence ? lastError || null : null,
    server: onServer, bridgeKey: onServer && !!bridgeKey(), bridgeSeen: bridgeSeenAt ? Date.now() - bridgeSeenAt : null,
    bridge: !onServer && s.bridgeUrl ? { url: s.bridgeUrl, ok: !!bridgeOkAt && Date.now() - bridgeOkAt < 60_000, error: bridgeError || null } : null }; };
  router.get('/', (_req, res) => res.json(view()));
  router.put('/', async (req, res) => {
    if (!isLocal(req)) { res.status(403).json({ error: { message: 'Change Discord settings on the PC.' } }); return; }
    const input = z.object({ appId: z.string().trim().regex(/^(\d{15,22})?$/, 'The Application ID is a long number from the Discord developer portal.').optional(),
      presence: z.boolean().optional(), showTitles: z.boolean().optional(),
      webhook: z.string().trim().refine(v => !v || WEBHOOK.test(v), 'That isn\'t a Discord webhook link.').optional(),
      chapterAlerts: z.boolean().optional(), episodeAlerts: z.boolean().optional(),
      bridge: z.string().trim().max(300).optional() }).strict().parse(req.body);
    const { bridge, ...rest } = input;
    const next: Settings = { ...read(), ...rest };
    if (bridge === '') { delete next.bridgeUrl; delete next.bridgeToken; bridgeError = ''; bridgeOkAt = 0; }
    else if (bridge !== undefined) {
      const m = bridge.match(/^(https:\/\/[a-z0-9.-]+(?::\d{2,5})?)\/?#sekai-bridge=([a-f0-9]{64})$/i);
      if (!m) { res.status(400).json({ error: { message: 'That isn\'t a bridge link. Copy it from your server: Settings → Discord → Get bridge link.' } }); return; }
      next.bridgeUrl = m[1].toLowerCase(); next.bridgeToken = m[2].toLowerCase(); bridgeError = ''; bridgeOkAt = 0;
    }
    if (input.webhook === '') delete next.webhook;
    if (input.appId === '') delete next.appId;
    write(next);
    if (!next.presence || input.appId !== undefined) { current = null; if (ready) await push(); disconnect(); }
    if (next.presence && next.appId) { lastError = ''; await connect(next.appId); await new Promise(r => setTimeout(r, 1500)); }
    if (bridge) await pollBridge();
    res.json(view());
  });
  router.post('/test', async (req, res) => {
    if (!isLocal(req)) { res.status(403).json({ error: { message: 'Test from the PC.' } }); return; }
    res.json({ ok: await post({ title: '✅ Sekai is connected', description: 'New chapters and episodes will be posted here.' }) });
  });
  // Heartbeat from whichever device is reading or watching (PC, phone, laptop).
  router.post('/activity', async (req, res) => {
    const input = z.object({ kind: z.enum(['reading', 'watching', 'none']), title: z.string().max(200).optional(), detail: z.string().max(200).optional(),
      titleId: z.string().max(300).optional(), mediaId: z.number().int().positive().optional() }).strict().parse(req.body);
    if (input.kind === 'none') { if (current) { current = null; await push(); } res.json({ ok: true }); return; }
    const key = `${input.kind}:${input.titleId || input.mediaId}:${input.detail || ''}`;
    const same = current && `${current.kind}:${current.titleId || current.mediaId}:${current.detail || ''}` === key;
    const sameTitle = current && (current.titleId || current.mediaId) === (input.titleId || input.mediaId);
    current = { kind: input.kind, title: input.title || '', detail: input.detail, titleId: input.titleId, mediaId: input.mediaId, since: sameTitle ? current!.since : Date.now(), at: Date.now() };
    if (!same) await push();
    res.json({ ok: true });
  });
  // Server: make (or replace) the bridge key. Replacing it disconnects any PC using the old one.
  router.post('/bridge-key', (req, res) => {
    if (!onServer || !isLocal(req)) { res.status(404).json({ error: { message: 'Only on a Sekai server.' } }); return; }
    const token = randomBytes(32).toString('hex');
    writeFileSync(keyFile + '.tmp', JSON.stringify({ token }), { mode: 0o600 }); renameSync(keyFile + '.tmp', keyFile);
    const origin = (process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.json({ link: `${origin}/#sekai-bridge=${token}` });
  });
  // Server: the PC asks what to show. Open past the sign-in page; the key is the only way in, and it reveals only the status.
  router.get('/bridge', async (req, res) => {
    const key = bridgeKey(), given = String(req.get('authorization') || '').replace(/^Bearer /, '');
    if (!onServer || !key || given.length !== key.length || !timingSafeEqual(Buffer.from(given), Buffer.from(key))) { res.status(401).json({ error: { message: 'Bad key.' } }); return; }
    bridgeSeenAt = Date.now();
    relay.seen?.(req.get('x-sekai-relay') || undefined);
    res.set('Cache-Control', 'no-store').json({ activity: await build(), appId: read().appId || null }); // appId: public, for the Sekai Discord helper
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    res.status(error instanceof z.ZodError ? 400 : 500).json({ error: { message: error instanceof z.ZodError ? (error.issues?.[0]?.message || 'Invalid settings.') : 'Discord request failed.' } });
  });
  // Connect at start if switched on.
  const start = setTimeout(() => { const s = read(); if (s.presence && s.appId) void connect(s.appId); void pollBridge(); }, 5000);
  start.unref();
  return { router, newChapters, close: () => { clearInterval(sweeper); clearInterval(episodes); clearInterval(bridgeTimer); clearTimeout(start); disconnect(); } };
}
