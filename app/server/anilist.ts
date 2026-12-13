import { Router, type Request, type Response, type NextFunction } from 'express';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { requireUser } from './auth';
import type { DB } from './db';

class TrackingError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const statuses: Record<string, string> = {
  planned: 'PLANNING',
  reading: 'CURRENT',
  completed: 'COMPLETED',
  'on-hold': 'PAUSED',
  dropped: 'DROPPED',
};
export function createAniList(db: DB, dataDir: string, production: boolean, _origin?: string, _allowLan=false, canConfigure:(req:Request)=>boolean=()=>false) {
  db.exec(`CREATE TABLE IF NOT EXISTS anilist_browser_accounts(user_id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, token TEXT NOT NULL, viewer_json TEXT NOT NULL, auto_sync INTEGER NOT NULL DEFAULT 0, last_sync TEXT, last_error TEXT);
  CREATE TABLE IF NOT EXISTS anilist_links(user_id TEXT NOT NULL REFERENCES users(id),title_id TEXT NOT NULL,media_id INTEGER NOT NULL,PRIMARY KEY(user_id,title_id));
  CREATE TABLE IF NOT EXISTS jacks_anilist_hints(user_id TEXT NOT NULL,name TEXT NOT NULL,media_id INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,name));
  CREATE TABLE IF NOT EXISTS anilist_oauth(state_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,cookie_hash TEXT NOT NULL,redirect_uri TEXT NOT NULL,expires_at INTEGER NOT NULL);`);
  const appConfigPath = join(dataDir, 'anilist-app.json');
  const validClientId = (value:unknown):value is string => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
  const applicationSchema = z.object({clientId:z.string().regex(/^[1-9]\d{0,19}$/),redirectUri:z.url()}).strict();
  let application:z.infer<typeof applicationSchema>|undefined;
  try { application = applicationSchema.parse(JSON.parse(readFileSync(appConfigPath,'utf8'))); } catch { /* Missing/invalid setup remains disconnected; existing tokens are unaffected. */ }
  const clientId = () => application?.clientId || (validClientId(process.env.ANILIST_CLIENT_ID) ? process.env.ANILIST_CLIENT_ID : undefined);
  const redirectUri = (req:Request) => application?.redirectUri || process.env.ANILIST_REDIRECT_URI || `${req.protocol}://${req.get('host')}/anilist/callback`;
  const keyPath = join(dataDir, 'anilist.key');
  let key: Buffer;
  try {
    key = readFileSync(keyPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const value = randomBytes(32);
    try {
      writeFileSync(keyPath, value, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    key = readFileSync(keyPath);
  }
  if (key.length !== 32)
    throw new Error('Invalid AniList encryption key. Restore anilist.key or reconnect tracking.');
  const seal = (token: string) => {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', key, iv);
    return [
      iv.toString('base64'),
      Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]).toString('base64'),
      cipher.getAuthTag().toString('base64'),
    ].join('.');
  };
  const unseal = (value: string) => {
    try {
      const [iv, data, tag] = value.split('.').map((s) => Buffer.from(s, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      throw new TrackingError('Reconnect AniList: the saved token could not be decrypted.', 401);
    }
  };
  async function requestJson(url: string, body: unknown, token?: string) {
    let response: globalThis.Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
    } catch {
      throw new TrackingError(
        'AniList did not respond. Reading and local progress are still available.',
        502,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new TrackingError(
        response.status === 401
          ? 'AniList access expired. Reconnect your account.'
          : response.status === 429
            ? 'AniList rate limit reached. Try again in a minute.'
            : 'AniList could not complete the request.',
        response.status === 401 ? 401 : 502,
      );
    }
    const reader = response.body!.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new TrackingError('AniList response was too large.', 502);
      }
      chunks.push(value);
    }
    let result: any;
    try {
      result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new TrackingError('AniList returned an invalid response.', 502);
    }
    if (result.errors?.length)
      throw new TrackingError(
        'AniList rejected this operation. Check your account connection and title match.',
        502,
      );
    return result;
  }
  const graph = async (query: string, variables: unknown, token?: string) =>
    (await requestJson('https://graphql.anilist.co', { query, variables }, token)).data;
  const tokenFor = (uid: string) => {
    const row = db.prepare('SELECT token,expires_at FROM anilist_browser_accounts WHERE user_id=?').get(uid);
    if (!row) throw new TrackingError('Connect AniList first.');
    if (Number(row.expires_at) <= Date.now()) throw new TrackingError('AniList access expired. Reconnect AniList.', 401);
    return unseal(String(row.token));
  };
  async function connect(uid: string, token: string, expiresAt: number) {
    const data = await graph('query { Viewer { id name siteUrl } }', {}, token);
    if (!data?.Viewer?.id) throw new TrackingError('AniList did not identify an account.', 502);
    db.prepare(
      `INSERT INTO anilist_browser_accounts(user_id,token,viewer_json,expires_at,auto_sync) VALUES(?,?,?,?,1) ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,viewer_json=excluded.viewer_json,expires_at=excluded.expires_at,
      auto_sync=CASE WHEN json_extract(anilist_browser_accounts.viewer_json,'$.id')=json_extract(excluded.viewer_json,'$.id') THEN anilist_browser_accounts.auto_sync ELSE 1 END,last_sync=NULL,last_error=NULL`,
    ).run(uid, seal(token), JSON.stringify(data.Viewer), expiresAt);
  }
  function primaryTitle(uid:string,titleId:string) {
    return String(db.prepare("SELECT title_id FROM library WHERE user_id=? AND (title_id=? OR EXISTS (SELECT 1 FROM json_each(library.linked_sources_json) WHERE json_extract(value,'$.id')=?))").get(uid,titleId,titleId)?.title_id || titleId);
  }
  function knownNumber(progress:any):number|undefined {
    if(Number.isFinite(progress.chapterNumber))return progress.chapterNumber;
    const id=String(progress.chapterId||''),separator=id.indexOf(':');
    const row=id.startsWith('lnreader-')?db.prepare('SELECT chapter_json AS data FROM novel_chapters WHERE provider=? AND id=?').get(id.slice(0,separator),id.slice(separator+1)):db.prepare('SELECT content_json AS data FROM chapter_contents WHERE chapter_id=?').get(id);
    if(row){const data=JSON.parse(String(row.data));const chapter=data.chapter||data;if(!chapter.numberInferred && Number.isFinite(chapter.number))return chapter.number;}
    const value=String(progress.chapterTitle||'').match(/(?:chapter|part)\s*(\d+(?:\.\d+)?)/i);return value?Number(value[1]):undefined;
  }
  // Serialize a user's manual and automatic writes so a slow request cannot win last.
  const writes=new Map<string,Promise<unknown>>();
  function push(uid:string,titleId:string,cid:string){
    titleId=primaryTitle(uid,titleId);
    const token=tokenFor(cid);
    const previous=writes.get(cid)||Promise.resolve();
    const result=previous.catch(()=>{}).then(()=>pushNow(uid,titleId,token,cid));
    writes.set(cid,result);
    void result.finally(()=>{if(writes.get(cid)===result)writes.delete(cid);}).catch(()=>{});
    return result;
  }
  async function pushNow(uid: string, titleId: string, token:string, cid:string) {
    if(tokenFor(cid)!==token)throw new TrackingError('AniList connection changed. Try sync again.',409);
    const row = db
      .prepare(
        'SELECT l.*,a.media_id FROM library l JOIN anilist_links a ON a.user_id=l.user_id AND a.title_id=l.title_id WHERE l.user_id=? AND l.title_id=?',
      )
      .get(uid, titleId);
    if (!row) throw new TrackingError('Match this library title to AniList first.');
    const library=JSON.parse(String(row.linked_sources_json||'[]')) as {id:string}[];
    const identities=[String(row.title_id),...library.map(title=>title.id)];
    const completed:number[]=[];
    for(const identity of identities){
      const history=db.prepare('SELECT data_json FROM reading_history WHERE user_id=? AND title_id=?').all(uid,identity);
      const current=db.prepare('SELECT data_json FROM progress WHERE user_id=? AND title_id=?').get(uid,identity);
      for(const saved of [...history,...(current?[current]:[])]){const progress=JSON.parse(String(saved.data_json));const number=knownNumber(progress);if(number!==undefined)completed.push(Math.max(0,Math.floor(number)-(progress.completed?0:1)));}
    }
    const input: any = {
      mediaId: Number(row.media_id),
      status: statuses[String(row.status)] || 'PLANNING',
    };
    // Unknown chapter numbering is omitted instead of resetting the external count to zero.
    if (completed.some((n) => n > 0)) input.progress = Math.max(...completed);
    const remote = await graph(
      'query($id:Int!){Media(id:$id,type:MANGA){id mediaListEntry{progress}}}',
      { id: Number(row.media_id) },
      token,
    );
    if (input.progress !== undefined && typeof remote.Media?.mediaListEntry?.progress === 'number')
      input.progress = Math.max(input.progress, remote.Media.mediaListEntry.progress);
    if(tokenFor(cid)!==token)throw new TrackingError('AniList connection changed. Try sync again.',409);
    const result = await graph(
      'mutation($mediaId:Int!,$status:MediaListStatus,$progress:Int){SaveMediaListEntry(mediaId:$mediaId,status:$status,progress:$progress){id status progress}}',
      input,
      token,
    );
    db.prepare('UPDATE anilist_browser_accounts SET last_sync=?,last_error=NULL WHERE user_id=?').run(
      new Date().toISOString(),
      cid,
    );
    return result.SaveMediaListEntry;
  }
  const router = Router();
  // Jacks-Omnireader: one AniList connection per profile, shared by the PC, phone and laptop
  // (upstream kept one per browser). The browser cookie is no longer part of the key.
  const connectionKey = (uid: string, _cookie?: unknown) => digest(uid + ':profile');
  // Carry over a connection made before this change (newest valid one wins).
  for (const user of db.prepare('SELECT id FROM users').all() as any[]) {
    const key = connectionKey(String(user.id));
    if (db.prepare('SELECT 1 FROM anilist_browser_accounts WHERE user_id=?').get(key)) continue;
    const old: any = db.prepare('SELECT * FROM anilist_browser_accounts WHERE expires_at>? ORDER BY expires_at DESC LIMIT 1').get(Date.now());
    if (old) db.prepare('INSERT INTO anilist_browser_accounts(user_id,expires_at,token,viewer_json,auto_sync,last_sync,last_error) VALUES(?,?,?,?,?,?,?)')
      .run(key, old.expires_at, old.token, old.viewer_json, old.auto_sync, old.last_sync, old.last_error);
  }
  const connection = (req: Request) => connectionKey(req.user!.id, req.cookies.omni_anilist_browser);
  router.use(requireUser);
  router.use((req, res, next) => {
    if (req.get('X-OmniReader-User') && req.get('X-OmniReader-User') !== req.user!.id) { res.status(409).json({error:{message:'The local profile changed. Reload before changing tracking.'}}); return; }
    res.set('Cache-Control', 'no-store');
    if (!connection(req)) {
      const cookie = randomBytes(32).toString('hex');
      res.cookie('omni_anilist_browser', cookie, {httpOnly:true, secure:production || req.secure, sameSite:'lax', path:'/api', maxAge:365*86400000});
      req.cookies.omni_anilist_browser = cookie;
    }
    next();
  });
  router.get('/status', (req, res) => {
    const row = db
      .prepare(
        'SELECT viewer_json,auto_sync,last_sync,last_error,expires_at FROM anilist_browser_accounts WHERE user_id=?',
      )
      .get(connection(req));
    res.json({
      configured: !!clientId(),
      canConfigure: canConfigure(req),
      ...(canConfigure(req) ? {clientId:clientId(),redirectUri:redirectUri(req)} : {}),
      connected: !!row && Number(row.expires_at) > Date.now(),
      expiresAt: row?.expires_at,
      reconnect: !!row,
      viewer: row && Number(row.expires_at) > Date.now() ? JSON.parse(String(row.viewer_json)) : null,
      autoSync: !!row?.auto_sync,
      lastSync: row?.last_sync,
      lastError: row?.last_error,
      links: db
        .prepare('SELECT title_id,media_id FROM anilist_links WHERE user_id=?')
        .all(req.user!.id),
    });
  });
  router.put('/application', (req,res) => {
    if (!canConfigure(req) || req.get('origin') !== `${req.protocol}://${req.get('host')}`) throw new TrackingError('Set up AniList in the localhost browser on your PC.',403);
    const input = z.object({clientId:z.string().trim().regex(/^[1-9]\d{0,19}$/)}).strict().parse(req.body);
    const next = {clientId:input.clientId,redirectUri:`${req.protocol}://${req.get('host')}/anilist/callback`};
    writeFileSync(appConfigPath+'.tmp',JSON.stringify(next),{mode:0o600});
    renameSync(appConfigPath+'.tmp',appConfigPath);
    application = next;
    db.prepare('DELETE FROM anilist_oauth').run();
    res.json({ok:true});
  });
  router.post('/connect', (req, res) => {
    const id = clientId();
    if (!id) throw new TrackingError('The application owner has not configured the AniList client ID.');
    const redirect = redirectUri(req);
    if (new URL(redirect).origin !== `${req.protocol}://${req.get('host')}`) throw new TrackingError('Open OmniReader at its registered AniList callback address to connect.');
    const state = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM anilist_oauth WHERE expires_at<?').run(Date.now());
    db.prepare('INSERT INTO anilist_oauth VALUES(?,?,?,?,?)').run(digest(state),req.user!.id,connection(req),redirect,Date.now()+600000);
    // Jacks-Omnireader: AniList's implicit grant only takes client_id and response_type;
    // extra parameters fail with "unsupported_grant_type". The page keeps the state itself.
    res.json({url:`https://anilist.co/api/v2/oauth/authorize?${new URLSearchParams({client_id:id,response_type:'token'})}`,state});
  });
  router.post('/complete', async (req, res) => {
    const body = z.object({state:z.string().regex(/^[a-f0-9]{64}$/),token:z.string().min(1).max(10000),expiresIn:z.number().int().positive().max(366*86400)}).parse(req.body);
    const row = db.prepare('DELETE FROM anilist_oauth WHERE state_hash=? AND user_id=? AND cookie_hash=? AND expires_at>? RETURNING *').get(digest(body.state),req.user!.id,connection(req),Date.now());
    if (!row) throw new TrackingError('AniList authorisation expired. Connect again.');
    await connect(connection(req),body.token,Date.now()+body.expiresIn*1000);
    res.json({ok:true});
  });
  router.delete('/connection', (req, res) => {
    cancelPending(connection(req));
    db.prepare('DELETE FROM anilist_browser_accounts WHERE user_id=?').run(connection(req));
    db.prepare('DELETE FROM anilist_oauth WHERE cookie_hash=?').run(connection(req));
    res.json({ ok: true });
  });
  router.put('/settings', (req, res) => {
    const auto = z.boolean().parse(req.body.autoSync);
    if(!auto)cancelPending(connection(req));
    db.prepare('UPDATE anilist_browser_accounts SET auto_sync=? WHERE user_id=?').run(
      Number(auto),
      connection(req),
    );
    res.json({ ok: true });
  });
  router.get('/search', async (req, res) => {
    const search = z.string().min(1).max(200).parse(req.query.q);
    const data = await graph(
      'query($search:String!){Page(perPage:10){media(search:$search,type:MANGA){id title{english romaji native} format chapters siteUrl}}}',
      { search },
    );
    res.json({ results: data.Page.media });
  });
  router.put('/match', async (req, res) => {
    const titleId = z.string().min(1).max(240).parse(req.body.titleId),
      mediaId = z.number().int().positive().parse(req.body.mediaId);
    if (
      !db
        .prepare('SELECT id FROM library WHERE user_id=? AND title_id=?')
        .get(req.user!.id, titleId)
    )
      throw new TrackingError('Add this title to your library first.');
    const data = await graph('query($id:Int!){Media(id:$id,type:MANGA){id}}', { id: mediaId });
    if (!data.Media?.id) throw new TrackingError('AniList title not found.');
    db.prepare(
      'INSERT INTO anilist_links VALUES(?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET media_id=excluded.media_id',
    ).run(req.user!.id, titleId, mediaId);
    res.json({ ok: true });
  });
  router.post('/sync', async (req, res) =>
    res.json({
      entry: await push(req.user!.id, z.string().min(1).max(240).parse(req.body.titleId),connection(req)),
    }),
  );
  router.post('/pull', async (req, res) => {
    const uid = req.user!.id;
    const data = await graph('query{Viewer{id}}', {}, tokenFor(connection(req)));
    const lists = await graph(
      'query($userId:Int!){MediaListCollection(userId:$userId,type:MANGA){lists{entries{mediaId status progress}}}}',
      { userId: data.Viewer.id },
      tokenFor(connection(req)),
    );
    const remote = (lists.MediaListCollection?.lists || []).flatMap((list: any) => list.entries);
    let updated = 0;
    for (const link of db.prepare('SELECT * FROM anilist_links WHERE user_id=?').all(uid)) {
      const found = remote.find((r: any) => r.mediaId === link.media_id);
      const status = Object.entries(statuses).find(([, v]) => v === found?.status)?.[0];
      if (status) {
        db.prepare('UPDATE library SET status=?,updated_at=? WHERE user_id=? AND title_id=?').run(
          status,
          new Date().toISOString(),
          uid,
          link.title_id,
        );
        updated++;
      }
    }
    res.json({
      updated,
      message: 'Linked reading statuses imported. Exact reader positions were preserved.',
    });
  });
  // Jacks-Omnireader: anime list, progress and lifetime stats for the Anime and Stats tabs.
  const animeStatus = z.enum(['CURRENT','PLANNING','COMPLETED','DROPPED','PAUSED','REPEATING']);
  router.get('/anime-list', async (req, res) => {
    const token = tokenFor(connection(req));
    const viewer = await graph('query{Viewer{id}}', {}, token);
    const data = await graph(`query($userId:Int!){MediaListCollection(userId:$userId,type:ANIME){lists{entries{mediaId status progress
      score(format:POINT_10_DECIMAL) updatedAt media{id title{userPreferred english romaji} coverImage{large} episodes duration format}}}}}`,
      { userId: viewer.Viewer.id }, token);
    const seen = new Set<number>();
    const entries = (data.MediaListCollection?.lists || []).flatMap((list: any) => list.entries)
      .filter((e: any) => !seen.has(e.mediaId) && seen.add(e.mediaId))
      .map((e: any) => ({ mediaId: e.mediaId, status: e.status, progress: e.progress || 0, score: e.score || null, updatedAt: e.updatedAt || 0,
        media: { title: e.media.title.english || e.media.title.userPreferred || e.media.title.romaji, coverUrl: e.media.coverImage?.large,
          episodes: e.media.episodes, duration: e.media.duration, format: e.media.format } }));
    res.json({ entries });
  });
  router.put('/anime-entry', async (req, res) => {
    const input = z.object({ mediaId: z.number().int().positive(), status: animeStatus, progress: z.number().int().min(0).max(10000),
      score: z.number().min(0).max(10).nullish() }).strict().parse(req.body);
    const data = await graph(`mutation($mediaId:Int,$status:MediaListStatus,$progress:Int${input.score != null ? ',$score:Float' : ''}){
      SaveMediaListEntry(mediaId:$mediaId,status:$status,progress:$progress${input.score != null ? ',score:$score' : ''}){id status progress}}`,
      { mediaId: input.mediaId, status: input.status, progress: input.progress, ...(input.score != null ? { score: input.score } : {}) }, tokenFor(connection(req)));
    res.json({ entry: data.SaveMediaListEntry });
  });
  router.delete('/anime-entry/:mediaId', async (req, res) => {
    const mediaId = z.coerce.number().int().positive().parse(req.params.mediaId);
    const token = tokenFor(connection(req));
    const viewer = await graph('query{Viewer{id}}', {}, token);
    const found = await graph('query($userId:Int,$mediaId:Int){MediaList(userId:$userId,mediaId:$mediaId){id}}', { userId: viewer.Viewer.id, mediaId }, token).catch(() => null);
    if (found?.MediaList?.id) await graph('mutation($id:Int){DeleteMediaListEntry(id:$id){deleted}}', { id: found.MediaList.id }, token);
    res.json({ ok: true });
  });
  // Manga you're reading on AniList that OmniReader doesn't know about yet.
  router.get('/reading', async (req, res) => {
    const uid = req.user!.id, token = tokenFor(connection(req));
    const viewer = await graph('query{Viewer{id}}', {}, token);
    const data = await graph(`query($userId:Int!){MediaListCollection(userId:$userId,type:MANGA,status_in:[CURRENT,REPEATING]){lists{entries{
      mediaId progress updatedAt media{id format chapters title{userPreferred english romaji native} synonyms coverImage{large} countryOfOrigin}}}}}`, { userId: viewer.Viewer.id }, token);
    const linked = new Set((db.prepare('SELECT media_id FROM anilist_links WHERE user_id=?').all(uid) as any[]).map(r => Number(r.media_id)));
    const known = new Set<string>();
    for (const r of db.prepare('SELECT title_json FROM library WHERE user_id=?').all(uid) as any[]) {
      try { const t = JSON.parse(String(r.title_json)); for (const n of [t.title, ...(t.altTitles || [])]) if (plain(n)) known.add(plain(n)); } catch { /* skip */ }
    }
    const entries = (data.MediaListCollection?.lists || []).flatMap((l: any) => l.entries)
      .filter((e: any) => !linked.has(e.mediaId) && ![e.media.title.english, e.media.title.romaji, e.media.title.native, ...(e.media.synonyms || [])].some(n => known.has(plain(n))))
      .sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((e: any) => ({ mediaId: e.mediaId, progress: e.progress || 0, chapters: e.media.chapters, updatedAt: e.updatedAt, format: e.media.format,
        country: e.media.countryOfOrigin, title: e.media.title.english || e.media.title.userPreferred || e.media.title.romaji,
        altTitles: [e.media.title.romaji, e.media.title.english, ...(e.media.synonyms || [])].filter(Boolean), coverUrl: e.media.coverImage?.large }));
    res.json({ entries });
  });
  // Remember which AniList entry a series came from, so it links to exactly that one.
  router.post('/hint', (req, res) => {
    const input = z.object({ mediaId: z.number().int().positive(), names: z.array(z.string().max(300)).min(1).max(12) }).strict().parse(req.body);
    for (const name of input.names.map(plain).filter(n => n.length >= 2))
      db.prepare('INSERT INTO jacks_anilist_hints VALUES(?,?,?,?) ON CONFLICT(user_id,name) DO UPDATE SET media_id=excluded.media_id,created_at=excluded.created_at')
        .run(req.user!.id, name, input.mediaId, Date.now());
    for (const key of [...triedLinks.keys()]) if (key.startsWith(req.user!.id + ':')) triedLinks.delete(key);
    res.json({ ok: true });
  });
  // Jacks-Omnireader: AniList details for a library series (title page and Home banner).
  const infoCache = new Map<string, { at: number; data: any }>();
  const cached = async (key: string, ttl: number, load: () => Promise<any>) => {
    const hit = infoCache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    const data = await load();
    if (infoCache.size > 500) infoCache.delete(infoCache.keys().next().value!);
    infoCache.set(key, { at: Date.now(), data });
    return data;
  };
  router.get('/title-info', async (req, res) => {
    const titleId = primaryTitle(req.user!.id, z.string().min(1).max(300).parse(req.query.titleId));
    const link: any = db.prepare('SELECT media_id FROM anilist_links WHERE user_id=? AND title_id=?').get(req.user!.id, titleId);
    if (!link) { res.json({ linked: false }); return; }
    const token = tokenFor(connection(req));
    const data = await cached(`info:${link.media_id}`, 5 * 60_000, () => graph(`query($id:Int){Media(id:$id){id siteUrl bannerImage coverImage{extraLarge large color}
      averageScore status chapters volumes mediaListEntry{progress status score}}}`, { id: Number(link.media_id) }, token));
    res.json({ linked: true, ...data.Media });
  });
  // "Because you read X": AniList recommendations for series you've read recently.
  router.get('/recommendations', async (req, res) => {
    const token = tokenFor(connection(req));
    const data = await cached(`recs2:${connection(req)}`, 60 * 60_000, async () => {
      const viewer = await graph('query{Viewer{id}}', {}, token);
      const list = await graph(`query($userId:Int!){MediaListCollection(userId:$userId,type:MANGA,status_in:[CURRENT,COMPLETED,REPEATING]){lists{entries{
        mediaId updatedAt score media{title{english userPreferred}}}}}}`, { userId: viewer.Viewer.id }, token);
      const entries = (list.MediaListCollection?.lists || []).flatMap((l: any) => l.entries);
      const mine = new Set(entries.map((e: any) => e.mediaId));
      const picks = entries.sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 3);
      const shelves = [];
      for (const pick of picks) {
        const recs = await graph(`query($id:Int){Media(id:$id){recommendations(sort:RATING_DESC,perPage:25){nodes{rating mediaRecommendation{
          id format countryOfOrigin averageScore title{english userPreferred romaji} coverImage{large} mediaListEntry{status}}}}}}`, { id: pick.mediaId }, token);
        const items = (recs.Media?.recommendations?.nodes || []).map((n: any) => n.mediaRecommendation)
          .filter((m: any) => m && !mine.has(m.id) && !m.mediaListEntry && ['MANGA', 'NOVEL', 'ONE_SHOT'].includes(m.format)).slice(0, 20);
        if (items.length) shelves.push({ because: { mediaId: pick.mediaId, title: pick.media.title.english || pick.media.title.userPreferred }, items });
      }
      return shelves;
    });
    res.json({ shelves: data });
  });
  // Jacks-Omnireader: Sekai Wrapped. Everything you logged on AniList in a year, from your list activity.
  router.get('/wrapped', async (req, res) => {
    const year = z.coerce.number().int().min(2008).max(2100).parse(req.query.year ?? new Date().getFullYear());
    const token = tokenFor(connection(req));
    const data = await cached(`wrapped2:${connection(req)}:${year}`, 3 * 3600_000, async () => {
      const viewer = (await graph('query{Viewer{id name avatar{large} siteUrl}}', {}, token)).Viewer;
      const from = Math.floor(Date.UTC(year, 0, 1) / 1000), to = Math.floor(Date.UTC(year + 1, 0, 1) / 1000);
      const acts: any[] = [];
      for (let page = 1; page <= 40; page++) {
        const r = await graph(`query($id:Int,$p:Int,$from:Int,$to:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} activities(userId:$id,type_in:[ANIME_LIST,MANGA_LIST],createdAt_greater:$from,createdAt_lesser:$to,sort:ID_DESC){
          ... on ListActivity{status progress createdAt media{id type format episodes chapters duration genres title{english userPreferred} coverImage{large color}}}}}}`, { id: viewer.id, p: page, from, to }, token);
        acts.push(...(r.Page?.activities || []).filter((a: any) => a?.media));
        if (!r.Page?.pageInfo?.hasNextPage) break;
      }
      // "watched episode 3 - 5" counts 3; "watched episode 7" counts 1; "completed" adds nothing on its own.
      const span = (p: any) => { if (!p) return 0; const m = String(p).match(/(\d+)\s*-\s*(\d+)/); return m ? Math.max(1, Number(m[2]) - Number(m[1]) + 1) : /\d/.test(String(p)) ? 1 : 0; };
      const media = new Map<number, any>();
      const months = Array.from({ length: 12 }, () => ({ episodes: 0, chapters: 0 }));
      const genres: Record<string, number> = {};
      let episodes = 0, chapters = 0, minutes = 0;
      const completed = { anime: 0, manga: 0 }, started = { anime: 0, manga: 0 };
      for (const a of acts) {
        const m = a.media, anime = m.type === 'ANIME';
        const n = /^(watched|read|rewatched|reread)/i.test(a.status) ? span(a.progress) : 0;
        if (!media.has(m.id)) media.set(m.id, { id: m.id, type: m.type, title: m.title.english || m.title.userPreferred, cover: m.coverImage?.large, color: m.coverImage?.color, format: m.format, count: 0, genres: m.genres || [] });
        const e = media.get(m.id); e.count += n;
        const month = new Date(a.createdAt * 1000).getUTCMonth();
        if (anime) { episodes += n; minutes += n * (m.duration || 24); months[month].episodes += n; } else { chapters += n; months[month].chapters += n; }
        if (/^completed/i.test(a.status)) { completed[anime ? 'anime' : 'manga']++; e.done = { month, total: anime ? m.episodes : m.chapters, duration: m.duration }; }
        if (/^(watched|read)/i.test(a.status) && Number(String(a.progress).match(/^\s*1\b/)?.[0]) === 1) started[anime ? 'anime' : 'manga']++;
        for (const g of m.genres || []) genres[g] = (genres[g] || 0) + Math.max(n, 1);
      }
      // Series marked completed in one go (no episode-by-episode activity): count their full length.
      for (const e of media.values()) if (!e.count && e.done?.total) {
        e.count = e.done.total;
        if (e.type === 'ANIME') { episodes += e.count; minutes += e.count * (e.done.duration || 24); months[e.done.month].episodes += e.count; }
        else { chapters += e.count; months[e.done.month].chapters += e.count; }
        for (const g of e.genres) genres[g] = (genres[g] || 0) + e.count;
      }
      const list = [...media.values()];
      const top = (type: string) => list.filter(x => x.type === type && x.count).sort((a, b) => b.count - a.count).slice(0, 5);
      const busiest = months.map((m, i) => ({ i, total: m.episodes + m.chapters })).sort((a, b) => b.total - a.total)[0];
      return {
        year, user: { name: viewer.name, avatar: viewer.avatar?.large, url: viewer.siteUrl },
        activities: acts.length, episodes, chapters, minutes, completed, started,
        titles: { anime: list.filter(x => x.type === 'ANIME').length, manga: list.filter(x => x.type === 'MANGA').length },
        topAnime: top('ANIME'), topManga: top('MANGA'),
        genres: Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([genre, weight]) => ({ genre, weight })),
        months, busiestMonth: busiest?.total ? busiest.i : null,
      };
    });
    res.json(data);
  });

  // Jacks-Omnireader: Friends. People you follow on AniList, what they've been up to, and what you share.
  router.get('/friends', async (req, res) => {
    const token = tokenFor(connection(req));
    const data = await cached(`friends:${connection(req)}`, 10 * 60_000, async () => {
      const viewer = (await graph('query{Viewer{id}}', {}, token)).Viewer;
      const following = (await graph(`query($id:Int!){Page(perPage:50){following(userId:$id,sort:USERNAME){id name siteUrl avatar{medium} statistics{anime{count episodesWatched} manga{count chaptersRead}}}}}`, { id: viewer.id }, token)).Page?.following || [];
      if (!following.length) return { following: [], activity: [], shared: [] };
      const ids = following.map((f: any) => f.id);
      const activity = (await graph(`query($ids:[Int]){Page(perPage:40){activities(userId_in:$ids,type_in:[ANIME_LIST,MANGA_LIST],sort:ID_DESC){
        ... on ListActivity{id status progress createdAt user{id name avatar{medium}} media{id type format title{english userPreferred} coverImage{large} mediaListEntry{status progress}}}}}}`, { ids }, token)).Page?.activities || [];
      // Shared: titles on your list that the people you follow are into right now.
      const sharedMap = new Map<number, any>();
      for (const a of activity) {
        if (!a?.media?.mediaListEntry) continue;
        const e = sharedMap.get(a.media.id) || { media: a.media, people: [] as string[] };
        if (!e.people.includes(a.user.name)) e.people.push(a.user.name);
        sharedMap.set(a.media.id, e);
      }
      return {
        following: following.map((f: any) => ({ id: f.id, name: f.name, url: f.siteUrl, avatar: f.avatar?.medium, anime: f.statistics?.anime?.count || 0, episodes: f.statistics?.anime?.episodesWatched || 0, manga: f.statistics?.manga?.count || 0, chapters: f.statistics?.manga?.chaptersRead || 0 })),
        activity: activity.filter((a: any) => a?.media).map((a: any) => ({ id: a.id, status: a.status, progress: a.progress, at: a.createdAt * 1000, user: { name: a.user.name, avatar: a.user.avatar?.medium },
          media: { id: a.media.id, type: a.media.type, format: a.media.format, title: a.media.title.english || a.media.title.userPreferred, cover: a.media.coverImage?.large, mine: a.media.mediaListEntry?.status || null } })),
        shared: [...sharedMap.values()].map(e => ({ id: e.media.id, type: e.media.type, title: e.media.title.english || e.media.title.userPreferred, cover: e.media.coverImage?.large, mine: e.media.mediaListEntry.status, people: e.people })),
      };
    });
    res.json(data);
  });
  // AniList matches for the main search, with your list status.
  router.get('/search-manga', async (req, res) => {
    const q = z.string().trim().min(1).max(120).parse(req.query.q);
    let token: string | undefined; try { token = tokenFor(connection(req)); } catch { /* public results */ }
    const data = await cached(`search:${q.toLowerCase()}:${!!token}`, 5 * 60_000, () => graph(`query($q:String){Page(perPage:8){media(search:$q,type:MANGA,isAdult:false,sort:[SEARCH_MATCH,POPULARITY_DESC]){
      id format countryOfOrigin chapters averageScore status title{english userPreferred romaji} synonyms coverImage{large} ${token ? 'mediaListEntry{status progress}' : ''}}}}`, { q }, token));
    res.json({ results: data.Page.media });
  });
  router.post('/plan', async (req, res) => {
    const mediaId = z.number().int().positive().parse(req.body.mediaId);
    const token = tokenFor(connection(req));
    const result = await graph('mutation($mediaId:Int){SaveMediaListEntry(mediaId:$mediaId,status:PLANNING){id status}}', { mediaId }, token);
    for (const key of [...infoCache.keys()]) if (key.startsWith('search:') || key.startsWith('recs:')) infoCache.delete(key);
    res.json({ entry: result.SaveMediaListEntry });
  });
  router.get('/viewer-stats', async (req, res) => {
    const data = await graph(`query{Viewer{name siteUrl avatar{large} statistics{
      anime{count episodesWatched minutesWatched meanScore genres(limit:6,sort:COUNT_DESC){genre count}}
      manga{count chaptersRead volumesRead meanScore genres(limit:6,sort:COUNT_DESC){genre count}}}}}`, {}, tokenFor(connection(req)));
    res.json(data.Viewer);
  });
  router.use((error: any, req: Request, res: Response, _next: NextFunction) => {
    if (error.status === 401) db.prepare('UPDATE anilist_browser_accounts SET expires_at=0 WHERE user_id=?').run(connection(req));
    res
      .status(error instanceof z.ZodError ? 400 : error.status || 500)
      .json({
        error: {
          code: 'ANILIST',
          message:
            error instanceof z.ZodError
              ? 'Invalid tracking request.'
              : error instanceof TrackingError
                ? error.message
                : 'AniList operation failed. Your reading data is safe.',
        },
      });
  });
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const triedLinks = new Map<string, number>();
  const plain = (v: unknown) => String(v || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  async function autoLink(uid: string, titleId: string) {
    const key = uid + ':' + titleId;
    if (Date.now() - (triedLinks.get(key) || 0) < 6 * 3600_000) return false;
    triedLinks.set(key, Date.now());
    const row: any = db.prepare('SELECT title_json FROM library WHERE user_id=? AND title_id=?').get(uid, titleId);
    if (!row) return false;
    const title = JSON.parse(String(row.title_json));
    const names = new Set([title.title, ...(title.altTitles || [])].map(plain).filter((n: string) => n.length >= 2));
    if (!names.size) return false;
    const novel = title.format === 'novel';
    // A series opened from AniList (Continue from AniList, or an anime's source manga) links to that exact entry.
    for (const name of names) {
      const hint: any = db.prepare('SELECT media_id FROM jacks_anilist_hints WHERE user_id=? AND name=?').get(uid, name);
      if (hint) { db.prepare('INSERT INTO anilist_links VALUES(?,?,?) ON CONFLICT(user_id,title_id) DO NOTHING').run(uid, titleId, Number(hint.media_id)); return true; }
    }
    const data = await graph('query($search:String!){Page(perPage:10){media(search:$search,type:MANGA){id format title{english romaji native} synonyms}}}', { search: title.title });
    const found = (data.Page?.media || []).filter((m: any) => (m.format === 'NOVEL') === novel &&
      [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms || [])].some(n => names.has(plain(n))));
    // Only link when exactly one AniList entry matches, so a wrong series is never updated.
    if (found.length !== 1) return false;
    db.prepare('INSERT INTO anilist_links VALUES(?,?,?) ON CONFLICT(user_id,title_id) DO NOTHING').run(uid, titleId, found[0].id);
    return true;
  }
  function cancelPending(uid:string){for(const [id,timer] of pending)if(id.startsWith(uid+':')){clearTimeout(timer);pending.delete(id);}}
  const autoSync = (uid: string, titleId: string, cookie?: string) => {
    titleId=primaryTitle(uid,titleId);
    const cid = connectionKey(uid,cookie);
    if (!db.prepare('SELECT 1 FROM anilist_browser_accounts WHERE user_id=? AND auto_sync=1').get(cid)) return;
    const id = `${cid}:${titleId}`;
    clearTimeout(pending.get(id));
    const timer = setTimeout(async () => {
      pending.delete(id);
      if(!db.prepare('SELECT 1 FROM anilist_browser_accounts WHERE user_id=? AND auto_sync=1').get(cid))return;
      // Jacks-Omnireader: link unlinked series automatically when AniList has an exact title match.
      if(!db.prepare('SELECT 1 FROM anilist_links WHERE user_id=? AND title_id=?').get(uid, titleId)&&!await autoLink(uid,titleId).catch(()=>false))return;
      void push(uid, titleId,cid).catch((error) => {
        try {
          db.prepare('UPDATE anilist_browser_accounts SET last_error=? WHERE user_id=?').run(
            error instanceof TrackingError
              ? error.message
              : 'Automatic AniList sync failed. Try manual sync.',
            cid,
          );
        } catch {
          /* server closing */
        }
      });
    }, 5000);
    timer.unref();
    pending.set(id, timer);
  };
  const close=()=>{for(const timer of pending.values())clearTimeout(timer);pending.clear();};
  // Jacks-Omnireader: used by the library import in app.ts.
  async function mangaList(uid: string) {
    const token = tokenFor(connectionKey(uid));
    const viewer = await graph('query{Viewer{id}}', {}, token);
    const data = await graph(`query($userId:Int!){MediaListCollection(userId:$userId,type:MANGA){lists{entries{mediaId status progress updatedAt
      media{id format chapters countryOfOrigin title{userPreferred english romaji native} synonyms coverImage{large}}}}}}`, { userId: viewer.Viewer.id }, token);
    const seen = new Set<number>();
    return (data.MediaListCollection?.lists || []).flatMap((l: any) => l.entries).filter((e: any) => !seen.has(e.mediaId) && seen.add(e.mediaId));
  }
  const connected = (uid: string) => {
    const row: any = db.prepare('SELECT expires_at FROM anilist_browser_accounts WHERE user_id=?').get(connectionKey(uid));
    return !!row && Number(row.expires_at) > Date.now();
  };
  const link = (uid: string, titleId: string, mediaId: number) =>
    db.prepare('INSERT INTO anilist_links VALUES(?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET media_id=excluded.media_id').run(uid, titleId, mediaId);
  return { router, autoSync, close, mangaList, connected, link };
}
