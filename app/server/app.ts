import { discoveryGenre } from '../shared/discovery-genres';
import {automaticSource,rankSearchTitles,searchFormatMatches,titleRelevance} from '../shared/search-policy';
import { rankSuggestions } from '../shared/search-suggestions';
import { createLocalProfile } from './local-profile';
import { loopback, type PhoneAccess } from './phone-access';
import { isLocalReaderOrigin } from './lan';
import { NovelExtensions, novelProviderId } from './novel-extensions';
import { novelRequestIdentity } from './novel-network';
import { ExtensionUpdates } from './extension-updates';
import { AppUpdater } from './app-updater';
import { modelCache } from './model-cache';
import { youtubeRoutes } from './youtube';
import { animeRoutes } from './anime';
import { statsRoutes } from './stats';
import { updatesRoutes } from './updates';
import { backupRoutes } from './backups';
import { librarySync } from './library-sync';
import { steamRoutes } from './steam';
import { yoteiSummary } from './yotei';
import { traktRoutes } from './trakt';
import { serverMode, sekaiInstance, installServerGate, installImport, installUpdater, buildExport } from './server-mode';
import { discordRoutes } from './discord';
import { pcRelay, serverRelay } from './relay';
import { langRoutes } from './lang';
import { langVersionRoutes } from './lang-versions';
import { createRatingsService, preferLiveRating } from './ratings';
import { groupTitles } from '../shared/title-groups';
import { createCatalogueService, catalogueNames, shelfNames } from './catalogues';
import { createAniList } from './anilist';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { randomUUID,createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { rm, readdir, stat, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { openDatabase, parseJSON, transaction, type Row, type DB } from './db';

import {
  titleSchema,
  statusSchema,
  libraryPatchSchema,
  progressInputSchema,
  preferencesSchema,
  bookmarkSchema,
} from './validation';
import { providers, getProvider as getCoreProvider, fetchProviderMedia, ProviderError } from './providers';
import { ComicSources, extensionProviderId } from './comic-sources';
import type { ComicConnection } from './comic-runtime';
import { setComicRelay } from './comic-runtime';
import { importBook } from './imports';
import {
  DEFAULT_PREFERENCES,
  type Title,
  type Chapter,
  type Progress,
  type LibraryEntry,
  type Bookmark,
  type ProviderInfo,
} from '../shared/types';

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'REQUEST_FAILED',
  ) {
    super(message);
  }
}
const now = () => new Date().toISOString();
const pathParam = (req: Request, name: string) => String(req.params[name]);
const queryString = (req: Request, name: string, fallback = '') =>
  typeof req.query[name] === 'string' ? (req.query[name] as string) : fallback;
const parseId = (id: string) => {
  const separator = id.indexOf(':');
  if (separator < 1) throw new HttpError(400, 'Invalid title or chapter identifier.');
  return { providerId: id.slice(0, separator), sourceId: id.slice(separator + 1) };
};

function getProgress(db: DB, userId: string, titleId: string): Progress | undefined {
  const row = db
    .prepare('SELECT data_json FROM progress WHERE user_id=? AND title_id=?')
    .get(userId, titleId);
  return row ? parseJSON<Progress>(row.data_json, undefined!) : undefined;
}
function libraryEntry(db: DB, row: Row, allProgress?: Map<string,Progress>): LibraryEntry {
  const linkedSources = parseJSON<Title[]>(row.linked_sources_json, []);
  const progress = [String(row.title_id), ...linkedSources.map((title) => title.id)]
    .map((id) => allProgress ? allProgress.get(id) : getProgress(db, String(row.user_id), id))
    .filter((p): p is Progress => !!p)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return {
    id: String(row.id),
    title: parseJSON<Title>(row.title_json, {} as Title),
    status: row.status as LibraryEntry['status'],
    favorite: Boolean(row.favorite),
    tags: parseJSON(row.tags_json, []),
    collections: parseJSON(row.collections_json, []),
    linkedSources,
    addedAt: String(row.added_at),
    updatedAt: String(row.updated_at),
    lastReadAt: progress?.updatedAt,
    progress,
  };
}
function getLibrary(db: DB, userId: string) {
  const progress=new Map(db.prepare('SELECT title_id,data_json FROM progress WHERE user_id=?').all(userId).map(row=>[String(row.title_id),parseJSON<Progress>(row.data_json,{} as Progress)]));
  return db
    .prepare('SELECT * FROM library WHERE user_id=? ORDER BY updated_at DESC')
    .all(userId)
    .map((row) => libraryEntry(db, row as Row,progress));
}
function userProviders(db: DB, userId: string, extra: ProviderInfo[] = []): ProviderInfo[] {
  const settings = db
    .prepare('SELECT provider_id,data_json FROM provider_settings WHERE user_id=?')
    .all(userId);
  const byProvider = new Map(settings.map(row => [row.provider_id, row.data_json]));
  return providers
    // Legacy novel adapters remain available for saved titles, but are no longer sources to browse.
    .filter(p=>!['gutenberg', 'novelfull', 'ranobedb'].includes(p.info.id)).map(p => p.info).concat(extra).map((p) => ({
      ...p,
      ...parseJSON(byProvider.get(p.id), {}),
    }))
    .sort((a, b) => a.priority - b.priority);
}
function verifyTitleAccess(db: DB, userId: string, titleId: string) {
  const { providerId } = parseId(titleId);
  if (providerId === 'local') {
    if (
      !db
        .prepare('SELECT title_id FROM imported_books WHERE title_id=? AND user_id=?')
        .get(titleId, userId)
    )
      throw new HttpError(404, 'This imported book is not available in your account.');
  } else if(providerId === 'books') {
    if(!db.prepare('SELECT 1 FROM library WHERE user_id=? AND title_id=?').get(userId,titleId))throw new HttpError(404,'Book not found.');
  } else if (!getCoreProvider(providerId) && !extensionProviderId(providerId) && !novelProviderId(providerId)) throw new HttpError(400, 'Unknown source.');
}
function addLibrary(
  db: DB,
  userId: string,
  title: Title,
  status: LibraryEntry['status'] = 'planned',
) {
  verifyTitleAccess(db, userId, title.id);
  if (title.id !== `${title.providerId}:${title.sourceId}`)
    throw new HttpError(400, 'Title identifiers do not match.');
  // Imported metadata comes only from our trusted parser, never client-supplied title fields.
  if (title.providerId === 'local')
    title = parseJSON(
      db
        .prepare('SELECT title_json FROM imported_books WHERE title_id=? AND user_id=?')
        .get(title.id, userId)!.title_json,
      title,
    );
  const existing = db
    .prepare("SELECT * FROM library WHERE user_id=? AND (title_id=? OR EXISTS (SELECT 1 FROM json_each(library.linked_sources_json) WHERE json_extract(value,'$.id')=?))")
    .get(userId, title.id,title.id);
  if (existing) return libraryEntry(db, existing as Row);
  const id = randomUUID();
  const time = now();
  db.prepare(
    'INSERT INTO library(id,user_id,title_id,title_json,status,added_at,updated_at) VALUES(?,?,?,?,?,?,?)',
  ).run(id, userId, title.id, JSON.stringify(title), status, time, time);
  return libraryEntry(db, db.prepare('SELECT * FROM library WHERE id=?').get(id) as Row);
}
function bookmark(row: Row): Bookmark {
  return {
    id: String(row.id),
    titleId: String(row.title_id),
    chapterId: String(row.chapter_id),
    position: Number(row.position),
    page: Number(row.page),
    note: String(row.note),
    createdAt: String(row.created_at),
  };
}
async function directorySize(path: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
    const file = join(path, entry.name);
    total += entry.isDirectory() ? await directorySize(file) : (await stat(file)).size;
  }
  return total;
}

export interface AppOptions {
  allowLan?: boolean;
  autoSetupComics?: boolean;
  autoSetupNovels?: boolean;
  comicConnection?: ComicConnection;
  dataDir?: string;
  production?: boolean;
  origin?: string;
  disableRateLimit?: boolean;
}
export function createApp(options: AppOptions = {}) {
  const allowLan = options.allowLan ?? process.env.OMNIREADER_LAN === '1';
  const production = options.production ?? process.env.NODE_ENV === 'production';
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? './data');
  const origin = options.origin ?? process.env.APP_ORIGIN;
  if (production && (!origin || !origin.startsWith('https://')))
    throw new Error('Production requires an HTTPS APP_ORIGIN.');
  const freshDatabase = !existsSync(join(dataDir, 'omnireader.sqlite'));
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const instance = createHash('sha256').update(dataDir).digest('hex');
  const db = openDatabase(dataDir);
  const localProfile = createLocalProfile(db, dataDir);
  const automaticComics = options.autoSetupComics ?? process.env.OMNIREADER_AUTO_COMICS !== '0';
  const automaticNovels = options.autoSetupNovels ?? process.env.OMNIREADER_AUTO_NOVELS !== '0';
  const firstSetupKey = 'omnireader:first-launch-setup-pending';
  if (freshDatabase && (automaticComics || automaticNovels))
    db.prepare('INSERT OR IGNORE INTO comic_defaults(key) VALUES(?)').run(firstSetupKey);
  const comics = new ComicSources(db, dataDir, options.comicConnection || {
    url: process.env.SUWAYOMI_URL, username: process.env.SUWAYOMI_USERNAME, password: process.env.SUWAYOMI_PASSWORD,
  }, automaticComics);
  const novels = new NovelExtensions(db);
  const updates = new ExtensionUpdates(db, comics, novels, automaticNovels);
  const appUpdater = new AppUpdater();
  const getProvider = (id: string) => getCoreProvider(id) || comics.provider(id) || novels.provider(id);
  const chapterOwners=new Map<string,Chapter>();
  const rememberChapter=(chapter:Chapter)=>{if(chapterOwners.size>=50000)chapterOwners.delete(chapterOwners.keys().next().value!);chapterOwners.set(chapter.id,chapter);};
  async function verifyOwnedChapter(uid:string,titleId:string,chapterId:string){
    verifyTitleAccess(db, uid, titleId);
    const {providerId,sourceId} = parseId(chapterId);
    const title = parseId(titleId);
    if (title.providerId !== providerId) throw new HttpError(400, 'The chapter does not belong to this source.');
    if (providerId === 'local') {
      const row = db.prepare("SELECT json_extract(content_json,'$.chapter') AS chapter FROM chapter_contents WHERE chapter_id=? AND title_id=? AND user_id=?").get(chapterId, titleId, uid);
      if (!row) throw new HttpError(404, 'This chapter is not available.');
      return parseJSON<Chapter>(row.chapter, {} as Chapter);
    }
    if (novelProviderId(providerId)) {
      const row = db.prepare('SELECT chapter_json FROM novel_chapters WHERE provider=? AND id=? AND book_id=?').get(providerId, sourceId, title.sourceId);
      if (!row) throw new HttpError(400, 'The chapter does not belong to this novel.');
      return parseJSON<Chapter>(row.chapter_json, {} as Chapter);
    }
    let owner=chapterOwners.get(chapterId);
    if(!owner){const provider=getProvider(providerId);if(!provider)throw new HttpError(404,'Source not found.');const content=await provider.content(sourceId,titleId);rememberChapter(content.chapter);owner=content.chapter;}
    if(owner.titleId!==titleId)throw new HttpError(400,'The chapter does not belong to this title.');
    return owner;
  }
  const readProviders = (userId: string) => {
    if (userId === 'guest') return userProviders(db, userId, novels.infos().concat(comics.infos().map(source => ({ ...source, enabled: source.priority >= 1 && source.priority <= 4 }))));
    comics.applyDefaults(userId); return userProviders(db, userId, comics.infos().concat(novels.infos()));
  };
  const canManageSources = (userId: string, req?: Request) => localProfile.current()?.id === userId && (!app.locals.phoneAccess || !!req && app.locals.phoneAccess.isLocalControl(req));
  const sourceOwner = (req: Request) => { if (!canManageSources(req.user!.id,req)) throw new HttpError(403, 'Change shared sources in the localhost browser on this PC.'); };
  const uploadsDir = join(dataDir, 'uploads');
  mkdirSync(uploadsDir, { recursive: true, mode: 0o700 });
  // Prepare the engine/default extensions in the background without blocking sign-in/local books.
  void comics.resume().catch(() => {});
  if(automaticNovels)void novels.ensureDefaults().catch(()=>{});
  if (!options.disableRateLimit) updates.start();
  const app = express();
  app.disable('x-powered-by');
  // Sekai server mode (always-on server): a password in front of everything.
  if (serverMode()) installServerGate(app, dataDir);
  app.use((req, res, next) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (phone && !phone.accepts(req)) { res.sendStatus(403); return; }
    next();
  });
  app.use((req, _res, next) => {
    const agent = req.get('User-Agent') || '';
    novelRequestIdentity.run(agent.length <= 1024 && !/[\r\n]/.test(agent) ? agent : '', next);
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Jacks-Omnireader: YouTube's embedded player API for the reader soundtrack.
          scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://www.youtube.com', 'https://s.ytimg.com', ...(!production ? ["'unsafe-inline'"] : [])],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://i.ytimg.com', 'https://yt3.ggpht.com', 'https://yt3.googleusercontent.com', 'https://avatars.steamstatic.com', 'https://avatars.akamai.steamstatic.com', 'https://cdn.akamai.steamstatic.com', 'https://shared.akamai.steamstatic.com', 'https://cdn.cloudflare.steamstatic.com', 'https://shared.cloudflare.steamstatic.com', 'https://steamcdn-a.akamaihd.net', 'https://i.scdn.co', 'https://s4.anilist.co', 'https://img.anili.st', 'https://img1.ak.crunchyroll.com', 'https://imgsrv.crunchyroll.com', 'https://static.crunchyroll.com', 'https://*.trakt.tv'],
          fontSrc: ["'self'"],
          // Jacks-Omnireader: the reader's music controls talk to Spotify directly.
          connectSrc: ["'self'", 'https://api.spotify.com', 'https://accounts.spotify.com', ...(!production ? ['ws:', 'wss:'] : [])],
          objectSrc: ["'none'"],
          frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com'],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: production ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // Jacks-Omnireader: YouTube's embedded player needs the page origin as a referrer (error 153 / sign-in failures otherwise).
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      strictTransportSecurity: production ? undefined : false,
    }),
  );
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', database: 'ok', version, instance });
  });
  if (!options.disableRateLimit)
    app.use(
      '/api',
      rateLimit({
        windowMs: 60_000,
        // Sekai server mode: one signed-in person per copy, and a chapter whose source fails can make the
        // reader look for other sources page by page, so allow much more than a PC shared on Wi-Fi.
        limit: serverMode() ? 3000 : 300,
        skip: req => (req.method === 'GET' || req.method === 'HEAD') && req.path === '/media',
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
          error: { message: 'Too many requests. Please wait a minute.', code: 'RATE_LIMIT' },
        },
      }),
    );
  if (!options.disableRateLimit) app.use('/api/media', rateLimit({
    windowMs: 60_000, limit: 1200, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { message: 'Too many image requests. Please wait a minute.', code: 'RATE_LIMIT' } },
  }));
  app.use(express.json({ limit: '12mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (!localProfile.current() && phone && !phone.isLocalControl(req)) { res.sendStatus(403); return; }
    const row = localProfile.current();
    if (row) req.user = { id: String(row.id), name: 'Local library', email: '' };
    next();
  });
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const requestOrigin = req.get('origin');
      const expected = origin ?? `${req.protocol}://${req.get('host')}`;
      if (
        req.get('X-OmniReader') !== '1' ||
        (requestOrigin && (app.locals.phoneAccess ? requestOrigin !== `${req.protocol}://${req.get('host')}` : requestOrigin !== expected && !(!production && allowLan && isLocalReaderOrigin(requestOrigin,req.get('host')||'',req.socket.localPort||0)))) ||
        req.get('sec-fetch-site') === 'cross-site'
      ) {
        res
          .status(403)
          .json({
            error: {
              code: 'CSRF',
              message: 'This request did not come from Sekai. Reload the page and try again.',
            },
          });
        return;
      }
    }
    next();
  });
  app.get('/api/local-profile', (req, res) => {
    if (localProfile.current()) { res.json({ user: req.user, choices: [] }); return; }
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (phone && !phone.isLocalControl(req)) { res.sendStatus(403); return; }
    res.json({ user: null, choices: localProfile.choices() });
  });
  app.post('/api/local-profile', (req, res) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (phone && !phone.isLocalControl(req)) { res.sendStatus(403); return; }
    if (req.get('origin') !== `${req.protocol}://${req.get('host')}`) { res.sendStatus(403); return; }
    const id = z.object({ id: z.string().uuid() }).parse(req.body).id;
    try { const selected = localProfile.select(id); res.json({ user: { id: selected?.id, name: 'Local library', email: '' } }); }
    catch (error) { res.status(409).json({ error: { message: (error as Error).message } }); }
  });
  // Sekai: private week summary for Yotei, checked with the key in data/yotei-token (server/yotei.ts).
  app.get('/api/yotei/summary', yoteiSummary(db, dataDir, () => localProfile.current()?.id));
  app.get('/api/auth/status', (req, res) => res.json({ user: req.user ?? null, setupRequired: false, registrationAllowed: false, bootstrapRequired: false }));
  app.all(['/api/auth/register', '/api/auth/login', '/api/auth/logout'], (_req, res) => res.sendStatus(404));
  const tracking=createAniList(db,dataDir,production,origin,allowLan,req=>canManageSources(req.user!.id,req) && (app.locals.phoneAccess ? app.locals.phoneAccess.isLocalControl(req) : loopback(req.socket.remoteAddress) && ['localhost','127.0.0.1','[::1]'].includes(req.hostname)));
  app.use('/api/anilist',tracking.router);
  // Jacks-Omnireader: model files for in-browser mood detection, cached in data/models.
  app.get('/api/hf-models/{*path}', modelCache(dataDir));
  const yt = youtubeRoutes();
  app.get('/api/yt/search', yt.search);
  app.get('/api/yt/playlist/:id', yt.playlist);
  app.get('/api/yt/embeddable', yt.embeddable);
  app.get('/api/yt/channel', yt.channel);
  // The selected local profile serves the PC and explicitly enabled phone connections.
  app.use('/api', (_req, res, next) => localProfile.current() ? next() : res.status(409).json({ error: { message: 'Choose the library to keep on this PC first.' } }));
  app.use('/api', (req, res, next) => {
    const account = req.get('X-OmniReader-User');
    if (account && account !== req.user!.id) {
      res
        .status(409)
        .json({
          error: {
            code: 'ACCOUNT_CHANGED',
            message: 'The signed-in account changed. Reload before synchronising private data.',
          },
        });
      return;
    }
    next();
  });
  // Jacks-Omnireader: Anime tab and per-profile stats.
  app.use('/api/anime', animeRoutes(db));
  app.use('/api/stats', statsRoutes(db));
  // Sekai: the PC can lend its home internet to the server's comic engine (server/relay.ts).
  const pcRelayServer = serverMode() ? null : pcRelay(dataDir);
  const relay = serverMode() ? serverRelay(dataDir, async proxy => {
    setComicRelay(proxy);
    if (comics.runtime.configured) await comics.restart();
  }) : null;
  if (relay) app.use('/api/relay', relay.router);
  const discord = discordRoutes(db, dataDir, req => loopback(req.socket.remoteAddress) && (!app.locals.phoneAccess || app.locals.phoneAccess.isLocalControl(req)), serverMode(),
    { address: () => pcRelayServer?.address() ?? null, seen: address => relay?.seen(address) });
  app.use('/api/discord', discord.router);
  // Sekai: Japanese dictionary and Anki cards.
  app.use('/api/lang/version', langVersionRoutes(db, { getProvider, readProviders }));
  const langApi = langRoutes(db, dataDir, serverMode());
  app.use("/api/lang", langApi.router);
  const chapterUpdates = updatesRoutes(db, {
    getProvider, remember: rememberChapter, onNew: (uid, titleId, chapters) => { void discord.newChapters(uid, titleId, chapters).catch(() => {}); },
    language: (uid, providerId) => readProviders(uid).find((p: any) => p.id === providerId)?.language,
  });
  app.use('/api/updates', chapterUpdates.router);
  const backups = backupRoutes(db, dataDir, req => loopback(req.socket.remoteAddress) && (!app.locals.phoneAccess || app.locals.phoneAccess.isLocalControl(req)));
  app.use('/api/backups', backups.router);
  const alLibrary = librarySync(db, {
    tracking,
    sources: (uid, novel) => readProviders(uid).filter((p: any) => p.enabled && automaticSource(p) && p.formats.some((f: string) => novel ? f === 'novel' : f !== 'novel')),
    provider: id => getProvider(id),
    add: (uid, title, status) => addLibrary(db, uid, title, status as any),
  });
  app.use('/api/anilist-library', alLibrary.router);
  // Sekai: move your library to a server. The PC makes the file; the server takes it.
  app.get('/api/sekai/mode', (_req, res) => res.json({ server: serverMode(), friend: !!sekaiInstance() }));
  if (serverMode()) { installImport(app, dataDir); if (!sekaiInstance()) installUpdater(app); }
  else app.get('/api/sekai/export', async (req, res) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (!loopback(req.socket.remoteAddress) || (phone && !phone.isLocalControl(req))) { res.status(403).json({ error: { message: 'Export from the PC itself.' } }); return; }
    // The comic engine keeps its database locked while it runs (Windows refuses to read it),
    // and saved manga point at rows in that database. Pause the engine for the copy.
    const pause = comics.runtime.configured;
    if (pause) { await comics.runtime.close().catch(() => {}); await new Promise(done => setTimeout(done, 1500)); }
    let buffer: Buffer;
    try { buffer = await buildExport(dataDir, file => db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)); }
    finally { if (pause) void comics.restart().catch(() => {}); }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="Sekai export ${new Date().toISOString().slice(0, 10)}.zip"`);
    res.send(buffer);
  });
  app.use('/api/games', steamRoutes(dataDir, req => loopback(req.socket.remoteAddress) && (!app.locals.phoneAccess || app.locals.phoneAccess.isLocalControl(req))));
  app.use('/api/trakt', traktRoutes(dataDir, req => loopback(req.socket.remoteAddress) && (!app.locals.phoneAccess || app.locals.phoneAccess.isLocalControl(req))));
  app.locals.jacksClose = () => { chapterUpdates.close(); backups.close(); alLibrary.close(); discord.close(); langApi.close(); relay?.close(); pcRelayServer?.close(); };
  app.get('/api/app-update', async (req, res) => {
    res.json({ ...await appUpdater.status(queryString(req, 'refresh') === '1'), canInstall: canManageSources(req.user!.id, req) && !!process.env.OMNIREADER_LAUNCH_TOKEN });
  });
  app.post('/api/app-update/install', async (req, res) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (!phone?.isLocalControl(req) || !canManageSources(req.user!.id, req) ||
        req.get('origin') !== `${req.protocol}://${req.get('host')}` ||
        !process.env.OMNIREADER_LAUNCH_TOKEN) {
      throw new HttpError(403, 'Install updates in the browser on the host PC.');
    }
    try {
      const result = await appUpdater.install();
      const localPort = req.socket.localPort;
      res.json({ ok: true, version: result.version, restarting: true });
      // Respond before terminating the service; the external updater waits for
      // both the server and its launcher to exit before replacing app files.
      setTimeout(() => {
        void fetch(`http://127.0.0.1:${localPort}/local-launcher/stop`, {
          method: 'POST',
          headers: { 'X-OmniReader-Launch': process.env.OMNIREADER_LAUNCH_TOKEN! },
          signal: AbortSignal.timeout(10_000),
        }).catch(() => {});
      }, 500).unref();
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
  });
  app.get('/api/phone-access', async (req, res) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (!phone) throw new HttpError(503, 'Phone Access is available when running Sekai locally.');
    const canManage = canManageSources(req.user!.id,req) && phone.isLocalControl(req);
    res.json({ ...await phone.status(), canManage });
  });
  app.post('/api/phone-access', async (req, res) => {
    const phone = app.locals.phoneAccess as PhoneAccess | undefined;
    if (!phone || !phone.isLocalControl(req)) throw new HttpError(403, 'Change Phone Access from the browser on your PC.');
    sourceOwner(req);
    const input = z.object({ mode: z.literal('local'), enabled: z.boolean() }).strict().parse(req.body);
    try { res.json({ ...await phone.change(input.enabled), canManage: true }); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
  });
  app.get('/api/novels/extensions', async (req,res) => {
    const all = await novels.catalogue(queryString(req,'refresh')==='1');
    const q=queryString(req,'q').toLowerCase(),lang=queryString(req,'language','English');
    res.json({extensions:all.filter(p=>(!q||`${p.name} ${p.id}`.toLowerCase().includes(q))&&(!lang||p.lang===lang)),languages:[...new Set(all.map(p=>p.lang))].sort(),canManage:canManageSources(req.user!.id,req),defaults:novels.status()});
  });
  app.post('/api/novels/extensions/:id/:action', async(req,res)=>{
    sourceOwner(req);const action=z.enum(['install','update','uninstall']).parse(pathParam(req,'action'));
    await novels.change(pathParam(req,'id'),action);res.json({providers:readProviders(req.user!.id)});
  });
  app.get('/api/novels/media/:id',async(req,res)=>{const result=await novels.image(pathParam(req,'id'));res.type(result.headers['content-type']);res.setHeader('Cache-Control','private, max-age=3600');res.send(result.body);});
  app.get('/api/extension-updates',(_req,res)=>res.json({updates:updates.status(),canManage:canManageSources(_req.user!.id,_req)}));
  app.patch('/api/extension-updates/:kind', (req,res)=>{sourceOwner(req);const kind=z.enum(['comics','novels']).parse(pathParam(req,'kind'));updates.set(kind,z.boolean().parse(req.body.enabled));res.json({updates:updates.status()});});
  app.post('/api/extension-updates/:kind/check',async(req,res)=>{sourceOwner(req);const kind=z.enum(['comics','novels']).parse(pathParam(req,'kind'));void updates.check(kind).catch(()=>{});res.status(202).json({updates:updates.status()});});
  app.get('/api/providers', (req, res) => res.json({ providers: readProviders(req.user!.id) }));
  app.get('/api/extensions/status', (req, res) => {
    const runtime = comics.status(), novelSetup = novels.status();
    const pending = !!db.prepare('SELECT 1 FROM comic_defaults WHERE key=?').get(firstSetupKey);
    const setupError = (automaticComics && runtime.phase === 'error' ? runtime.message : '') ||
      (automaticNovels ? novelSetup.error : '');
    const ready = (!automaticComics || runtime.phase === 'ready') &&
      (!automaticNovels || !novelSetup.preparing && !novelSetup.error);
    // Only a newly created library is gated; later launches remain usable while sources restart.
    if (pending && ready) db.prepare('DELETE FROM comic_defaults WHERE key=?').run(firstSetupKey);
    res.json({ runtime, novelSetup, initialSetup: { required: pending && !ready, error: setupError },
      canManage: canManageSources(req.user!.id,req),
      sources: readProviders(req.user!.id).filter(source => extensionProviderId(source.id)) });
  });
  app.post('/api/extensions/initial-setup/retry', (req, res) => {
    sourceOwner(req);
    if (!db.prepare('SELECT 1 FROM comic_defaults WHERE key=?').get(firstSetupKey))
      throw new HttpError(409, 'Initial setup is already complete.');
    if (automaticComics) void comics.restart().catch(() => {});
    if (automaticNovels) void novels.ensureDefaults().catch(() => {});
    res.status(202).json({ ok: true });
  });
  app.post('/api/extensions/setup', (req, res) => {
    sourceOwner(req);
    void comics.setup().catch(() => {});
    res.status(202).json({ runtime: comics.status() });
  });
  app.post('/api/extensions/restart', (req, res) => {
    sourceOwner(req);
    void comics.restart().catch(() => {});
    res.status(202).json({ runtime: comics.status() });
  });
  app.get('/api/extensions/diagnostics', async (req, res) => {
    sourceOwner(req);
    res.json({ diagnostics: { appVersion: version, ...await comics.runtime.diagnostics(), status: comics.status() } });
  });
  app.get('/api/extensions/catalogue', async (req, res) => {
    const catalogue = await comics.catalogue();
    const languages = [...new Set(catalogue.map(item => item.lang))].sort();
    const term = queryString(req, 'q').slice(0, 100).toLowerCase();
    const language = queryString(req, 'language', 'en');
    const installed = queryString(req, 'installed') === '1';
    const showAdult = queryString(req, 'adult') === '1';
    const filtered = catalogue.filter(item => (!term || `${item.name} ${item.pkgName}`.toLowerCase().includes(term)) &&
      (!language || language === '*' || item.lang === language || item.lang === 'all') &&
      (!installed || item.installed) && (showAdult || !item.isNsfw));
    const page = Math.max(1, Math.min(1000, Number(queryString(req, 'page', '1')) || 1));
    res.json({ extensions: filtered.slice((page - 1) * 40, page * 40), total: filtered.length, languages, hasMore: page * 40 < filtered.length });
  });
  app.post('/api/extensions/:pkg/:action', async (req, res) => {
    sourceOwner(req);
    const action = z.enum(['install', 'update', 'uninstall']).parse(pathParam(req, 'action'));
    await comics.changeExtension(pathParam(req, 'pkg'), action);
    res.json({ sources: readProviders(req.user!.id).filter(source => extensionProviderId(source.id)) });
  });
  app.post('/api/extensions/sources/:id/uninstall', async (req, res) => {
    sourceOwner(req);
    await comics.uninstallSource(pathParam(req, 'id'));
    res.json({ sources: readProviders(req.user!.id).filter(source => extensionProviderId(source.id)) });
  });
  app.get('/api/extensions/sources/:id/preferences', async (req, res) => { sourceOwner(req); res.json({ preferences: await comics.preferences(pathParam(req, 'id')) }); });
  app.post('/api/extensions/sources/:id/preferences', async (req, res) => {
    sourceOwner(req);
    const input = z.object({ position: z.number().int().min(0).max(500), key: z.string().max(300).optional(), value: z.string().max(4000) }).parse(req.body);
    await comics.savePreference(pathParam(req, 'id'), input.position, input.value, input.key);
    res.json({ ok: true });
  });
  // Sekai: some sources (Cloudflare-protected or raw sites) refuse cover images. Fall back to the other-language
  // version's cover, then the AniList cover, so library cards aren't blank.
  const anilistCovers = new Map<number, { at: number; url: string | null }>();
  async function fallbackCover(user: string, titleId: string): Promise<{ contentType: string; body: Buffer } | null> {
    const q = (sql: string, ...a: string[]) => { try { return db.prepare(sql).all(...a) as any[]; } catch { return []; } };
    const partners = q('SELECT ja_id AS id FROM jacks_lang_links WHERE user_id=? AND en_id=? UNION SELECT en_id AS id FROM jacks_lang_links WHERE user_id=? AND ja_id=?', user, titleId, user, titleId).map(r => String(r.id));
    for (const other of partners) {
      const m = /^(keiyoushi-[^:]+):(\d+)$/.exec(other);
      if (!m) continue;
      try { return await comics.media(m[1], m[2]); } catch { /* try the next one */ }
    }
    const media = Number(q('SELECT media_id FROM anilist_links WHERE user_id=? AND title_id=? UNION SELECT media_id FROM anilist_links WHERE user_id=? AND title_id IN (' + (partners.map(() => '?').join(',') || "''") + ')', user, titleId, user, ...partners)[0]?.media_id || 0);
    if (!media) return null;
    let hit = anilistCovers.get(media);
    if (!hit || Date.now() - hit.at > 86400_000) {
      const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: 'query($id:Int){Media(id:$id){coverImage{large}}}', variables: { id: media } }), signal: AbortSignal.timeout(8000) }).catch(() => null);
      const url = r?.ok ? (await r.json().catch(() => null))?.data?.Media?.coverImage?.large || null : null;
      hit = { at: Date.now(), url: typeof url === 'string' && /^https:\/\/(s4\.anilist\.co|[a-z0-9.-]*anili\.st)\//.test(url) ? url : null };
      anilistCovers.set(media, hit);
    }
    if (!hit.url) return null;
    const img = await fetch(hit.url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const type = img?.headers.get('content-type') || '';
    if (!img?.ok || !type.startsWith('image/')) return null;
    return { contentType: type, body: Buffer.from(await img.arrayBuffer()) };
  }
  app.get('/api/comics/media/:provider/:manga/cover', async (req, res) => {
    const provider = pathParam(req, 'provider'), manga = pathParam(req, 'manga');
    let image: { contentType: string; body: any } | null;
    try { image = await comics.media(provider, manga); }
    catch (error) {
      image = await fallbackCover(req.user!.id, `${provider}:${manga}`).catch(() => null);
      if (!image) throw error;
    }
    res.type(image.contentType).set('Cache-Control', 'private, max-age=300').send(image.body);
  });
  app.get('/api/comics/media/:provider/:manga/:chapter/:page', async (req, res) => {
    const image = await comics.media(pathParam(req, 'provider'), pathParam(req, 'manga'), pathParam(req, 'chapter'), pathParam(req, 'page'));
    res.type(image.contentType).set('Cache-Control', 'private, max-age=300').send(image.body);
  });
  app.patch('/api/providers/:id', (req, res) => {
    sourceOwner(req);
    const id = pathParam(req, 'id');
    const provider = getProvider(id);
    if (!provider) throw new HttpError(404, 'Source not found.');
    const input = z
      .object({
        enabled: z.boolean().optional(),
        priority: z.number().int().min(0).max(100).optional(),
        language: z
          .string()
          .regex(/^[a-z]{2,3}(-[a-z]{2,4})?$/i)
          .optional(),
      })
      .parse(req.body);
    const old = readProviders(req.user!.id).find((p) => p.id === id) || provider.info;
    const settings = {
      enabled: input.enabled ?? old.enabled,
      priority: input.priority ?? old.priority,
      language: input.language ?? old.language,
    };
    db.prepare(
      'INSERT INTO provider_settings VALUES(?,?,?) ON CONFLICT(user_id,provider_id) DO UPDATE SET data_json=excluded.data_json',
    ).run(req.user!.id, id, JSON.stringify(settings));
    if (extensionProviderId(id) && input.enabled) {
      const legacy = readProviders(req.user!.id).find(source => source.id === 'mangadex')!;
      db.prepare('INSERT INTO provider_settings VALUES(?,?,?) ON CONFLICT(user_id,provider_id) DO UPDATE SET data_json=excluded.data_json')
        .run(req.user!.id, 'mangadex', JSON.stringify({ enabled: false, language: legacy.language, priority: legacy.priority }));
    }
    res.json({ provider: { ...provider.info, ...settings } });
  });
  app.get('/api/search', async (req, res) => {
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      const requested = queryString(req, 'provider');
      const selected = readProviders(req.user!.id).filter(
        (p) => p.enabled && automaticSource(p,requested) && (!req.query.format || p.formats.includes(req.query.format as any)),
      );
      const query = queryString(req, 'q').slice(0, 200);
      const year = queryString(req, 'year');
      const searchOptions = {
        query,
        language: queryString(req, 'language') || undefined,
        format: queryString(req, 'format') || undefined,
        genre: queryString(req, 'genre').slice(0, 100) || undefined,
        status: queryString(req, 'status') || undefined,
        year: year ? Number(year) : undefined,
        sort: queryString(req, 'sort', query ? 'relevance' : 'popular'),
        page: Math.min(100, Math.max(1, Math.trunc(Number(queryString(req, 'page', '1'))) || 1)),
        refresh: queryString(req, 'refresh') === '1',
      };
      const results = await Promise.allSettled(
        selected.map((p) =>
          getProvider(p.id)!.search({
            ...searchOptions,
            language: searchOptions.language ?? p.language,
            signal: controller.signal,
          }),
        ),
      );
      const titles: Title[] = [];
      const errors: { providerId: string; message: string }[] = [];
      let hasMore = false;
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
          titles.push(...result.value.titles.filter(title=>searchFormatMatches(title.format,searchOptions.format)&&(!searchOptions.status||title.status===searchOptions.status)&&(!searchOptions.year||title.year===searchOptions.year)&&(!searchOptions.genre||title.genres.some(genre=>genre.toLowerCase().includes(searchOptions.genre!.toLowerCase())))));
          hasMore ||= result.value.hasMore && searchOptions.page < 100;
        } else
          errors.push({
            providerId: selected[i].id,
            message:
              result.reason instanceof Error ? result.reason.message : 'This source is unavailable.',
          });
      });
      if (controller.signal.aborted) return;
      // Source health may have changed during the requests. Read the updated
      // preferences once for ranking, grouping and the returned source list.
      const available = readProviders(req.user!.id);
      const ids = new Set(selected.map(source => source.id));
      res.json({
        titles: groupTitles(rankSearchTitles(titles, searchOptions.sort === 'relevance' ? query : '', available), available),
        errors, hasMore, sources: available.filter(source => ids.has(source.id)),
      });
    } finally {
      res.off('close', onClose);
    }
  });
  const catalogues = createCatalogueService();
  const catalogueOrder = (source: typeof catalogueNames[number]) =>
    source === 'mangabaka' ? ['mangabaka', 'anilist', 'mal'] as const
      : source === 'anilist' ? ['anilist', 'mangabaka', 'mal'] as const
        : ['mal', 'mangabaka', 'anilist'] as const;
  app.get('/api/discovery', async (req, res) => {
    const preferred = z.enum(catalogueNames).default('mangabaka').parse(req.query.catalogue);
    const shelf = z.enum(shelfNames).default('trending').parse(req.query.shelf);
    const page = z.coerce.number().int().min(1).max(100).default(1).parse(req.query.page);
    const genre = queryString(req,'genre');
    if(genre && !discoveryGenre(genre))throw new HttpError(400,'Unknown discovery genre.');
    let lastError: unknown;
    for (const source of (genre ? ['anilist'] as const : req.query.fallback === '0' ? [preferred] : catalogueOrder(preferred))) {
      try {
        const titles = await catalogues.browse(source, shelf, page, genre || undefined);
        if (titles.length) {
          res.json({ titles, source, shelf, ...(source !== preferred && !genre ? { notice: `${preferred === 'anilist' ? 'AniList' : preferred === 'mal' ? 'MAL' : 'MangaBaka'} is unavailable or had no results; showing ${source === 'anilist' ? 'AniList' : source === 'mal' ? 'MAL' : 'MangaBaka'} instead.` } : {}) });
          return;
        }
      } catch (error) { lastError = error; }
    }
    if (lastError) throw lastError;
    res.json({ titles: [], source: genre ? 'anilist' : preferred, shelf });
  });
  app.get('/api/catalogue/artwork',async(req,res)=>{
    const id=z.coerce.number().int().positive().max(2147483647).parse(req.query.anilist);
    res.json({url:await catalogues.artwork(id)});
  });
  app.get('/api/catalogue/search', async (req, res) => {
    const query = z.string().trim().min(1).max(200).parse(req.query.q);
    const preferred = z.enum(catalogueNames).default('mangabaka').parse(req.query.catalogue);
    const suggestions = req.query.suggest === '1';
    const ranked = (titles: import('../shared/types').CatalogueTitle[]) => suggestions ? rankSuggestions(titles, query) : titles;
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      // Predictive inputs merge independent providers as each finishes. A slow
      // provider must not hold up the other one's suggestions or spawn fallbacks.
      if (suggestions && req.query.fallback === '0') {
        const titles = ranked(await catalogues.search(query, preferred, true, controller.signal));
        if (!controller.signal.aborted) res.json({ titles, source: preferred });
        return;
      }
      let lastError: unknown;
      let best:{titles:import('../shared/types').CatalogueTitle[];source:string;score:number}|undefined;
      for (const source of catalogueOrder(preferred)) {
        try {
          const titles = ranked(await catalogues.search(query, source, suggestions, controller.signal));
          const score=Math.min(...titles.map(title=>titleRelevance(title,query)));
          if(titles.length&&(!best||score<best.score))best={titles,source,score};
          // Related results are not a successful identification. Try a fallback
          // without mixing catalogue IDs under the wrong source label.
          if(best&&(best.score===0||(query.length<=4&&best.score<=3)))break;
        } catch (error) { if (controller.signal.aborted) return; lastError = error; }
      }
      if(best){res.json({titles:best.titles,source:best.source});return;}
      if (lastError) throw lastError;
      res.json({ titles: [], source: preferred });
    } catch (error) { if (!controller.signal.aborted) throw error; }
    finally { res.off('close', onClose); }
  });
  app.get('/api/catalogue/enrich', async (req, res) => {
    const source = z.enum([...catalogueNames, 'auto'] as const).parse(req.query.catalogue);
    const id = source === 'auto' ? 0 : z.coerce.number().int().positive().max(99999999).parse(req.query.id);
    const name = z.string().trim().min(1).max(200).parse(req.query.title);
    const aliases = z.array(z.string().trim().min(1).max(200)).max(5).parse(
      Array.isArray(req.query.alias) ? req.query.alias : typeof req.query.alias === 'string' ? [req.query.alias] : [],
    );
    const format = z.enum(['manga', 'manhwa', 'manhua', 'webtoon', 'novel', 'unknown']).parse(req.query.format);
    const ids = z.object({
      anilist: z.coerce.number().int().positive().max(99999999).optional(),
      mal: z.coerce.number().int().positive().max(99999999).optional(),
    }).parse({ anilist: req.query.anilist, mal: req.query.mal });
    const title: Title = {
      id: `catalogue:${source}:${id}`, providerId: 'catalogue', sourceId: String(id),
      title: name, altTitles: aliases, format, description: '', authors: [], genres: [], languages: [],
      status: 'unknown', trackingIds: ids,
    };
    if (source === 'auto') {
      const matched = await catalogues.match(title);
      if (!matched) { res.json({ title: null }); return; }
      const catalogue = matched.url.startsWith('https://mangabaka.org/') ? 'mangabaka'
        : matched.url.startsWith('https://anilist.co/') ? 'anilist' : 'mal';
      const verified: Title = {
        ...title,
        trackingIds: {
          anilist: ids.anilist || matched.trackingIds.anilist,
          mal: ids.mal || matched.trackingIds.mal,
        },
      };
      res.json({ title: await catalogues.enrich(catalogue, matched.id, verified) || matched });
      return;
    }
    res.json({ title: await catalogues.enrich(source, id, title) });
  });
  const ratingService = createRatingsService();
  app.get('/api/ratings/:id', async (req, res) => {
    const source = z.enum(['anilist', 'mal']).optional().parse(req.query.source);
    const id = pathParam(req, 'id');
    const { providerId, sourceId } = parseId(id);
    let title: Title | undefined;
    if (providerId === 'local') {
      const row = db
        .prepare('SELECT title_json FROM imported_books WHERE title_id=? AND user_id=?')
        .get(id, req.user!.id);
      if (!row) throw new HttpError(404, 'Book not found.');
      title = parseJSON<Title>(row.title_json, {} as Title);
    } else {
      const provider = getProvider(providerId);
      if (!provider) throw new HttpError(404, 'Source not found.');
      if (provider.metadata) title = await provider.metadata(sourceId);
    }
    const match = db
      .prepare('SELECT media_id FROM anilist_links WHERE user_id=? AND title_id=?')
      .get(req.user!.id, id);
    // A MangaDex extension edition can retain its exact tracker IDs without a name-based merge.
    if (!match && !title?.trackingIds && title?.url) {
      const linked = title.url.match(/^https:\/\/(?:www\.)?mangadex\.org\/title\/([0-9a-f-]{36})(?:\/|$)/i);
      if (linked) {
        try { title.trackingIds = (await getCoreProvider('mangadex')!.metadata!(linked[1])).trackingIds; }
        catch { /* Reading and explicit tracker matching remain available during metadata outages. */ }
      }
    }
    let ids = match
      ? {
          anilist: Number(match.media_id),
          mal: Number(match.media_id) === title?.trackingIds?.anilist
            ? title?.trackingIds?.mal
            : undefined,
        }
      : title?.trackingIds || {};
    const selected = z.object({ anilist: z.coerce.number().int().positive().max(99999999).optional(), mal: z.coerce.number().int().positive().max(99999999).optional() }).parse({ anilist: req.query.matchAnilist, mal: req.query.matchMal });
    let matchingFailed = false;
    let matched: import('../shared/types').CatalogueTitle | undefined;
    if (selected.anilist || selected.mal) ids = selected;
    else if (!match && title && (!ids.anilist || !ids.mal)) {
      try {
        matched = await catalogues.match(title);
        if (matched && (!ids.mal || matched.trackingIds.mal === ids.mal) &&
            (!ids.anilist || matched.trackingIds.anilist === ids.anilist)) {
          ids = { ...matched.trackingIds, ...ids };
        } else matched = undefined;
      } catch { matchingFailed = true; }
    }
    // Direct tracker ratings are authoritative; MangaBaka snapshots are fallback only.
    const ratings = await ratingService.ratings(ids, source);
    const requested = source ? [source] : ['anilist', 'mal'] as const;
    if (requested.some(key => ratings[key].status === 'unavailable') && !matched && title) {
      try {
        const candidate = await catalogues.match({ ...title, trackingIds: ids });
        if (candidate && (!ids.mal || candidate.trackingIds.mal === ids.mal) &&
            (!ids.anilist || candidate.trackingIds.anilist === ids.anilist)) matched = candidate;
      } catch { /* A failed fallback must not hide an independent tracker response. */ }
    }
    for (const key of requested) {
      ratings[key] = preferLiveRating(ratings[key], matched?.trackerRatings?.[key]);
    }
    if (matchingFailed) for (const item of [ratings.anilist, ratings.mal]) if (item.status === 'unmatched') item.status = 'unavailable';
    res.json(ratings);
  });
  // Local/search snapshots only: this route must never start a website scrape.
  app.get('/api/titles/:id/preview', (req, res) => {
    const id = pathParam(req, 'id');
    const { providerId, sourceId } = parseId(id);
    const provider = getProvider(providerId);
    const title = provider?.preview?.(sourceId) || parseJSON<Title | undefined>(
      db.prepare('SELECT title_json FROM library WHERE user_id=? AND title_id=?')
        .get(req.user!.id, id)?.title_json, undefined);
    if (!title) throw new HttpError(404, 'No saved preview for this title.');
    res.json({ title });
  });
  app.get('/api/titles/:id', async (req, res) => {
    const id = pathParam(req, 'id');
    const { providerId, sourceId } = parseId(id);
    if(providerId === 'books') {
      const row=db.prepare('SELECT title_json FROM library WHERE title_id=? AND user_id=?').get(id,req.user!.id);
      if(!row)throw new HttpError(404,'Book not found.');res.json({title:parseJSON(row.title_json,{}),chapters:[]});return;
    }
    if (providerId === 'local') {
      const row = db
        .prepare('SELECT * FROM imported_books WHERE title_id=? AND user_id=?')
        .get(id, req.user!.id);
      if (!row) throw new HttpError(404, 'Book not found.');
      res.json({
        title: parseJSON(row.title_json, {}),
        chapters: parseJSON(row.chapters_json, []),
      });
      return;
    }
    const provider = getProvider(providerId);
    if (!provider) throw new HttpError(404, 'Source not found.');
    const detail=await provider.detail(sourceId,queryString(req,'language')||readProviders(req.user!.id).find(p=>p.id===providerId)?.language,
      { refresh: queryString(req, 'refresh') === '1', background: queryString(req, 'background') === '1' });
    // Jacks-Omnireader: keep a known format (e.g. from AniList) when the source doesn't say.
    const saved=db.prepare('SELECT title_json FROM library WHERE user_id=? AND title_id=?').get(req.user!.id,id);
    const known=saved?parseJSON<Title>(saved.title_json,{} as Title).format:undefined;
    const stored=detail.title.format==='unknown'&&known&&known!=='unknown'?{...detail.title,format:known}:detail.title;
    db.prepare('UPDATE library SET title_json=? WHERE user_id=? AND title_id=?').run(JSON.stringify(stored),req.user!.id,id);
    for(const chapter of detail.chapters)rememberChapter(chapter);
    res.json(detail);
  });
  app.get('/api/chapters/:id', async (req, res) => {
    const id = pathParam(req, 'id');
    const { providerId, sourceId } = parseId(id);
    if (providerId === 'local') {
      const row = db
        .prepare('SELECT content_json FROM chapter_contents WHERE chapter_id=? AND user_id=?')
        .get(id, req.user!.id);
      if (!row) throw new HttpError(404, 'Chapter not found.');
      res.json(parseJSON(row.content_json, {}));
      return;
    }
    const provider = getProvider(providerId);
    if (!provider) throw new HttpError(404, 'Source not found.');
    const content=await provider.content(sourceId, queryString(req, 'titleId') || undefined);rememberChapter(content.chapter);res.json(content);
  });
  app.get('/api/media', async (req, res) => {
    const { body, contentType } = await fetchProviderMedia(queryString(req, 'url'));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(body);
  });
  app.get('/api/files/:book/:file', (req, res, next) => {
    const book = pathParam(req, 'book');
    const file = pathParam(req, 'file');
    if (
      !/^[0-9a-f-]{36}$/i.test(book) ||
      !/^[a-zA-Z0-9_.-]{1,180}$/.test(file) ||
      file.includes('..')
    )
      throw new HttpError(400, 'Invalid file path.');
    if (
      !db
        .prepare('SELECT title_id FROM imported_books WHERE title_id=? AND user_id=?')
        .get(`local:${book}`, req.user!.id)
    )
      throw new HttpError(404, 'File not found.');
    res.setHeader('Cache-Control', 'no-store');
    if (file.endsWith('.pdf'))
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; sandbox; frame-ancestors 'self'",
      );
    res.sendFile(file, { root: join(uploadsDir, book), dotfiles: 'deny' }, (error) => {
      if (error) next(error);
    });
  });
  // Sekai: Japanese versions of a series you also have in English (linked with the English | 日本語 switch, picked
  // before, or fallen back to for a chapter) stay in your library for their progress, but aren't listed
  // separately, so each series shows once. Older ones from before this was recorded are matched by name.
  app.get('/api/library', (req, res) => {
    const uid = req.user!.id, entries = getLibrary(db, uid);
    const hidden = new Set<string>();
    try {
      const byId = new Map(entries.map((e: any) => [String(e.title?.id), e]));
      const pairs = db.prepare('SELECT en_id, ja_id FROM jacks_lang_links WHERE user_id=? UNION SELECT en_id, ja_id FROM jacks_lang_also WHERE user_id=?').all(uid, uid) as any[];
      const norm = (t: unknown) => String(t || '').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]+/gu, '');
      const names = new Set<string>(), english = new Set<string>();
      for (const { en_id, ja_id } of pairs) {
        const en: any = byId.get(String(en_id));
        if (!en || en_id === ja_id) continue;
        english.add(String(en_id)); hidden.add(String(ja_id));
        names.add(norm(en.title?.title));
        const ja: any = byId.get(String(ja_id));
        if (ja) names.add(norm(ja.title?.title));
      }
      names.delete('');
      if (english.size) {
        // Same AniList entry (linking shares it between versions) or the same name, on a Japanese source.
        const media = new Map<string, number>();
        for (const r of db.prepare('SELECT title_id, media_id FROM anilist_links WHERE user_id=?').all(uid) as any[]) media.set(String(r.title_id), Number(r.media_id));
        const series = new Set([...english].map(id => media.get(id)).filter(Boolean));
        const jaSources = new Set(readProviders(uid).filter((p: any) => p.language === 'ja').map((p: any) => p.id));
        for (const e of entries as any[]) {
          const id = String(e.title?.id);
          if (english.has(id) || !jaSources.has(e.title?.providerId)) continue;
          if (series.has(media.get(id)) || names.has(norm(e.title?.title))) hidden.add(id);
        }
      }
      for (const id of english) hidden.delete(id);
    } catch { /* tables not there yet */ }
    res.json({ entries: hidden.size ? entries.filter((e: any) => !hidden.has(String(e.title?.id))) : entries });
  });
  app.post('/api/library', (req, res) => {
    const input = z.object({ title: titleSchema, status: statusSchema.optional() }).parse(req.body);
    res.status(201).json({ entry: addLibrary(db, req.user!.id, input.title, input.status) });
  });
  app.patch('/api/library/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM library WHERE id=? AND user_id=?')
      .get(pathParam(req, 'id'), req.user!.id);
    if (!row) throw new HttpError(404, 'Library entry not found.');
    const input = libraryPatchSchema.parse(req.body);
    const entry = libraryEntry(db, row as Row);
    const unique = new Map(input.linkedSources?.map(source => [source.id, source]));
    unique.delete(entry.title.id);
    const links = input.linkedSources && [...unique.values()];
    for (const source of links || []) {
      if (source.id !== `${source.providerId}:${source.sourceId}`) throw new HttpError(400, 'Linked title identifiers do not match.');
      verifyTitleAccess(db, req.user!.id, source.id);
    }
    if (unique.size) {
      const occupied = db.prepare(`
        WITH requested AS (SELECT value AS id FROM json_each(?))
        SELECT 1 FROM library l WHERE l.user_id=? AND l.id<>? AND
          (l.title_id IN requested OR EXISTS (SELECT 1 FROM json_each(l.linked_sources_json)
             WHERE json_extract(value,'$.id') IN requested)) LIMIT 1
      `).get(JSON.stringify([...unique.keys()]), req.user!.id, entry.id);
      if (occupied) throw new HttpError(409, 'This edition already belongs to another library entry.');
    }
    const linkedSources=links?.map(source=>source.providerId==='local'?parseJSON<Title>(db.prepare('SELECT title_json FROM imported_books WHERE user_id=? AND title_id=?').get(req.user!.id,source.id)?.title_json,source):getProvider(source.providerId)?.preview?.(source.sourceId) || source);
    db.prepare(
      'UPDATE library SET status=?,favorite=?,tags_json=?,collections_json=?,linked_sources_json=?,updated_at=? WHERE id=? AND user_id=?',
    ).run(
      input.status ?? entry.status,
      Number(input.favorite ?? entry.favorite),
      JSON.stringify(input.tags ?? entry.tags),
      JSON.stringify(input.collections ?? entry.collections),
      JSON.stringify(linkedSources ?? entry.linkedSources),
      now(),
      entry.id,
      req.user!.id,
    );
    if(input.status)tracking.autoSync(req.user!.id,entry.title.id,req.cookies.omni_anilist_browser);
    res.json({
      entry: libraryEntry(db, db.prepare('SELECT * FROM library WHERE id=?').get(entry.id) as Row),
    });
  });
  app.delete('/api/library/:id', (req, res) => {
    db.prepare('DELETE FROM library WHERE id=? AND user_id=?').run(
      pathParam(req, 'id'),
      req.user!.id,
    );
    res.status(204).end();
  });
  // Removal from the library is reversible; deleting imported files is a separate explicit action.
  app.delete('/api/imports/:id', async (req, res) => {
    const id = pathParam(req, 'id');
    verifyTitleAccess(db, req.user!.id, id);
    const { providerId, sourceId } = parseId(id);
    if (providerId !== 'local')
      throw new HttpError(400, 'Only imported books can be deleted here.');
    const original=join(uploadsDir,sourceId),staged=join(uploadsDir,`.deleting-${sourceId}-${randomUUID()}`);
    let stagedFiles=false;
    try{await rename(original,staged);stagedFiles=true;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    try {
    transaction(db, () => {
      db.prepare('DELETE FROM library WHERE user_id=? AND title_id=?').run(req.user!.id, id);
      db.prepare(`
        UPDATE library SET linked_sources_json=(
          SELECT json_group_array(json(value)) FROM json_each(library.linked_sources_json)
          WHERE json_extract(value,'$.id') <> ?
        ), updated_at=? WHERE user_id=? AND EXISTS (
          SELECT 1 FROM json_each(library.linked_sources_json) WHERE json_extract(value,'$.id')=?
        )
      `).run(id, now(), req.user!.id, id);
      db.prepare('DELETE FROM progress WHERE user_id=? AND title_id=?').run(req.user!.id, id);
      db.prepare('DELETE FROM reading_history WHERE user_id=? AND title_id=?').run(
        req.user!.id,
        id,
      );
      db.prepare('DELETE FROM bookmarks WHERE user_id=? AND title_id=?').run(req.user!.id, id);
      db.prepare('DELETE FROM imported_books WHERE user_id=? AND title_id=?').run(req.user!.id, id);
    });
    } catch(error){if(stagedFiles)await rename(staged,original);throw error;}
    storageUsed=undefined;
    if(stagedFiles)await rm(staged,{recursive:true,force:true}).catch(()=>{ /* Recoverable quarantine; logical deletion already committed. */ });
    res.status(204).end();
  });
  let importing: symbol | undefined;
  let storageUsed:Promise<number>|undefined;
  async function persistImport(userId: string, file: import('./imports').ImportFile, ordinaryBook = false): Promise<LibraryEntry> {
    const digest = createHash('sha256').update(file.buffer).digest('hex');
    const existing = db.prepare('SELECT title_id FROM book_files WHERE user_id=? AND digest=?').get(userId, digest);
    if (existing) {
      const row = db.prepare('SELECT title_json FROM imported_books WHERE title_id=? AND user_id=?').get(existing.title_id, userId);
      if (row) return addLibrary(db, userId, parseJSON<Title>(row.title_json, {} as Title));
    }
    const used=await (storageUsed ||= directorySize(uploadsDir).catch(error=>{storageUsed=undefined;throw error;}));
    if(used+file.buffer.length>10*1024**3)throw new HttpError(507,'This server has reached its 10 GB import storage limit.');
    const imported=await importBook(file,{userId,storageDir:uploadsDir,category:ordinaryBook?'book':undefined});
    try {
      imported.title.chapterCount=imported.chapters.length;
      const bytes=await directorySize(join(uploadsDir,imported.title.sourceId));
      if(used+bytes>10*1024**3)throw new HttpError(507,'The import would exceed the storage limit.');
      const entry=transaction(db,()=>{
        db.prepare('INSERT INTO imported_books VALUES(?,?,?,?)').run(imported.title.id,userId,JSON.stringify(imported.title),JSON.stringify(imported.chapters));
        const insert=db.prepare('INSERT INTO chapter_contents VALUES(?,?,?,?)');
        for(const content of imported.contents)insert.run(content.chapter.id,imported.title.id,userId,JSON.stringify(content));
        if(imported.original)db.prepare('INSERT INTO book_files VALUES(?,?,?,?,?,?)').run(imported.title.id,userId,imported.original.filename,imported.original.format,imported.original.bytes,digest);
        const result=addLibrary(db,userId,imported.title);
        return result;
      });
      storageUsed=Promise.resolve(used+bytes);return entry;
    }catch(e){await rm(join(uploadsDir,imported.title.sourceId),{recursive:true,force:true});throw e;}
  }
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 80 * 1024 * 1024, files: 1, fields: 2, parts: 3 },
  });
  app.post(
    '/api/import',
    rateLimit({
      windowMs: 60_000,
      limit: 10,
      skip: () => !!options.disableRateLimit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
    (req, res, next) => {
      if (importing) {
        next(new HttpError(429, 'Another import is running. Please try again in a moment.'));
        return;
      }
      const token = Symbol('import');
      importing = token;
      const release = () => {
        if (importing === token) importing = undefined;
      };
      res.once('finish', release);
      res.once('close', () => { if (!res.locals.importProcessing) release(); });
      upload.single('file')(req, res, next);
    },
    async (req, res) => {
      res.locals.importProcessing=true;
      if (!req.file) throw new HttpError(400, 'Choose a book file to import.');
      const token = importing;
      try {
        const entry = await persistImport(req.user!.id, req.file, req.body?.category === 'book');
        res.status(201).json({entry});
      } finally {
        if (importing === token) importing = undefined;
      }
    },
  );
  app.get('/api/progress', (req, res) =>
    res.json({
      progress: db
        .prepare('SELECT data_json FROM progress WHERE user_id=?')
        .all(req.user!.id)
        .map((row) => parseJSON(row.data_json, {})),
    }),
  );
  app.post('/api/progress', async (req, res) => {
    const input = progressInputSchema.parse(req.body);
    const chapter=await verifyOwnedChapter(req.user!.id, input.titleId, input.chapterId);
    const result = transaction(db, () => {
      if (input.mutationId) {
        const done = db
          .prepare('SELECT result_json FROM mutations WHERE user_id=? AND mutation_id=?')
          .get(req.user!.id, input.mutationId);
        if (done) return parseJSON(done.result_json, {});
      }
      const previous = getProgress(db, req.user!.id, input.titleId);
      // Compare-and-swap protects newer progress from stale offline devices. A caller must explicitly retry with the current revision.
      const conflict = !!previous && (input.baseRevision ?? 0) !== previous.revision;
      let progress: Progress;
      if (conflict) {
        progress = previous!;
      } else {
        progress = {
          titleId: input.titleId,
          chapterId: input.chapterId,
          chapterTitle: input.chapterTitle,
          chapterNumber:chapter && !chapter.numberInferred ? chapter.number : undefined,
          textAnchor: input.textAnchor,
          textOffset: input.textOffset,
          position: input.position,
          page: input.page,
          completed: input.completed,
          deviceId: input.deviceId,
          clientUpdatedAt: input.clientUpdatedAt,
          revision: (previous?.revision ?? 0) + 1,
          updatedAt: now(),
        };
        db.prepare(
          'INSERT INTO progress VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET chapter_id=excluded.chapter_id,data_json=excluded.data_json,revision=excluded.revision,updated_at=excluded.updated_at',
        ).run(
          req.user!.id,
          input.titleId,
          input.chapterId,
          JSON.stringify(progress),
          progress.revision,
          progress.updatedAt,
        );
        const earlierChapter = db
          .prepare('SELECT data_json FROM reading_history WHERE user_id=? AND chapter_id=?')
          .get(req.user!.id, input.chapterId);
        const completedBefore = parseJSON<Partial<Progress>>(
          earlierChapter?.data_json,
          {},
        ).completed;
        const historyProgress = { ...progress, completed: progress.completed || !!completedBefore };
        db.prepare(
          'INSERT INTO reading_history VALUES(?,?,?,?,?) ON CONFLICT(user_id,chapter_id) DO UPDATE SET data_json=excluded.data_json,updated_at=excluded.updated_at',
        ).run(
          req.user!.id,
          input.chapterId,
          input.titleId,
          JSON.stringify(historyProgress),
          progress.updatedAt,
        );
        db.prepare(
          "UPDATE library SET status=CASE WHEN status='planned' THEN 'reading' ELSE status END,updated_at=? WHERE user_id=? AND (title_id=? OR EXISTS (SELECT 1 FROM json_each(library.linked_sources_json) WHERE json_extract(value,'$.id')=?))",
        ).run(progress.updatedAt, req.user!.id, input.titleId,input.titleId);
      }
      const response = { progress, conflict };
      if (input.mutationId)
        db.prepare('INSERT INTO mutations VALUES(?,?,?,?)').run(
          req.user!.id,
          input.mutationId,
          JSON.stringify(response),
          now(),
        );
      db.prepare("DELETE FROM mutations WHERE created_at < datetime('now','-30 days')").run();
      return response;
    });
    if('conflict' in result && !result.conflict)tracking.autoSync(req.user!.id,input.titleId,req.cookies.omni_anilist_browser);
    res.json(result);
  });
  app.get('/api/history', (req, res) => {
    const titleId = queryString(req, 'titleId');
    const uid = req.user!.id;
    const rows = titleId
      ? db.prepare('SELECT data_json FROM reading_history WHERE user_id=? AND title_id=? ORDER BY updated_at DESC LIMIT 20000').all(uid, titleId)
      : db.prepare('SELECT data_json FROM reading_history WHERE user_id=? ORDER BY updated_at DESC LIMIT 200').all(uid);
    const history = rows.map(row => parseJSON<Progress>(row.data_json, {} as Progress));
    if (!history.length || queryString(req, 'includeTitle') === '0') {
      res.json({ history });
      return;
    }
    const wanted = new Set(history.map(item => item.titleId));
    const titles = new Map<string, Title>();
    const primary = db.prepare('SELECT title_id,title_json FROM library WHERE user_id=? AND title_id IN (SELECT value FROM json_each(?))').all(uid, JSON.stringify([...wanted]));
    for (const row of primary) {
      titles.set(String(row.title_id), parseJSON<Title>(row.title_json, {} as Title));
      wanted.delete(String(row.title_id));
    }
    if (wanted.size) {
      const linked = db.prepare(`
        SELECT s.value FROM library l, json_each(l.linked_sources_json) s
        WHERE l.user_id=? AND json_extract(s.value,'$.id') IN (SELECT value FROM json_each(?))
      `).all(uid, JSON.stringify([...wanted]));
      for (const row of linked) {
        const title = parseJSON<Title>(row.value, {} as Title);
        titles.set(title.id, title);
      }
    }
    res.json({ history: history.map(item => ({ ...item, title: titles.get(item.titleId) })) });
  });
  app.get('/api/preferences', (req, res) =>
    res.json({
      preferences: parseJSON(
        db.prepare('SELECT data_json FROM preferences WHERE user_id=?').get(req.user!.id)
          ?.data_json,
        DEFAULT_PREFERENCES,
      ),
    }),
  );
  app.put('/api/preferences', (req, res) => {
    const preferences = preferencesSchema.parse(req.body);
    db.prepare(
      'INSERT INTO preferences VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data_json=excluded.data_json',
    ).run(req.user!.id, JSON.stringify(preferences));
    res.json({ preferences });
  });
  app.get('/api/bookmarks', (req, res) => {
    const titleId = queryString(req, 'titleId');
    const rows = titleId
      ? db
          .prepare(
            'SELECT * FROM bookmarks WHERE user_id=? AND title_id=? ORDER BY created_at DESC',
          )
          .all(req.user!.id, titleId)
      : db
          .prepare('SELECT * FROM bookmarks WHERE user_id=? ORDER BY created_at DESC')
          .all(req.user!.id);
    res.json({ bookmarks: rows.map((row) => bookmark(row as Row)) });
  });
  app.post('/api/bookmarks', async (req, res) => {
    const input = bookmarkSchema.parse(req.body);
    await verifyOwnedChapter(req.user!.id, input.titleId, input.chapterId);
    const id = input.id ?? randomUUID();
    const existing = db
      .prepare('SELECT * FROM bookmarks WHERE id=? AND user_id=?')
      .get(id, req.user!.id);
    if (existing) {
      res.json({ bookmark: bookmark(existing as Row) });
      return;
    }
    db.prepare('INSERT INTO bookmarks VALUES(?,?,?,?,?,?,?,?)').run(
      id,
      req.user!.id,
      input.titleId,
      input.chapterId,
      input.position,
      input.page,
      input.note,
      now(),
    );
    res
      .status(201)
      .json({
        bookmark: bookmark(db.prepare('SELECT * FROM bookmarks WHERE id=?').get(id) as Row),
      });
  });
  app.delete('/api/bookmarks/:id', (req, res) => {
    db.prepare('DELETE FROM bookmarks WHERE id=? AND user_id=?').run(
      pathParam(req, 'id'),
      req.user!.id,
    );
    res.status(204).end();
  });
  app.use('/api', (_req, _res, next) =>
    next(new HttpError(404, 'This API endpoint does not exist.')),
  );
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION',
          message: error.issues
            .map((i) => `${i.path.join('.') || 'Input'}: ${i.message}`)
            .slice(0, 4)
            .join('; '),
        },
      });
      return;
    }
    if (error instanceof multer.MulterError) {
      res
        .status(400)
        .json({
          error: {
            code: 'UPLOAD',
            message:
              error.code === 'LIMIT_FILE_SIZE'
                ? 'The file is too large. Maximum upload size is 80 MB.'
                : error.message,
          },
        });
      return;
    }
    if (error instanceof HttpError || error instanceof ProviderError) {
      res
        .status(error.status)
        .json({
          error: {
            code: error instanceof HttpError ? error.code : 'PROVIDER_ERROR',
            message: error.message,
          },
        });
      return;
    }
    const err = error as { status?: number; code?: string; name?: string; message?: string };
    if (err.name === 'ImportError') {
      res.status(400).json({ error: { code: 'IMPORT', message: err.message } });
      return;
    }
    if (err.status && err.status >= 400 && err.status < 500) {
      res
        .status(err.status)
        .json({
          error: {
            code: 'REQUEST_FAILED',
            message: err.status === 404 ? 'File not found.' : 'The request could not be processed.',
          },
        });
      return;
    }
    console.error('[server] Request failed:', err.name ?? 'Error', err.code ?? '');
    res
      .status(500)
      .json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
  });
  return { app, db, dataDir, comics, novels, updates, tracking };
}
