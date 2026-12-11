import { SourceGate } from './source-gate';
import { SharedAbortableFlights } from './search-flight';
import { ComicRuntime, boundedBytes, KEIYOUSHI_INDEX, type ComicConnection } from './comic-runtime';
import { parseJSON, type DB } from './db';
import { BoundedCache } from './providers/bounded-cache';
import { ProviderError } from './providers/http';
import { sortChapters } from '../shared/chapters';
import {
  readComicSnapshot,
  readComicChapter,
  refreshComicSnapshot,
  fetchComicPages,
  type NativeManga as Manga,
  type NativeChapter,
  type NativeSnapshot,
} from './comic-native';
import type { Chapter, ContentFormat, Provider, ProviderInfo, Title, TitleDetail } from '../shared/types';

/** Keiyoushi exposes genre tags, but no reliable original country or comic format. */
export function comicFormatFromGenres(genres: readonly string[]): ContentFormat {
  if (genres.some(value => /\bmanhwa\b/i.test(value))) return 'manhwa';
  if (genres.some(value => /\bmanhua\b/i.test(value))) return 'manhua';
  if (genres.some(value => /\bwebtoons?\b/i.test(value))) return 'webtoon';
  if (genres.some(value => /\bmanga\b/i.test(value))) return 'manga';
  return 'unknown';
}

const TITLE_TTL = 5 * 60_000;

export const extensionProviderId = (id: string) => /^keiyoushi--?\d{1,20}$/.test(id);
export const DEFAULT_COMIC_EXTENSIONS = [
  'eu.kanade.tachiyomi.extension.en.mangadotnet',
  'eu.kanade.tachiyomi.extension.en.comix',
  'eu.kanade.tachiyomi.extension.all.mangafire',
  'eu.kanade.tachiyomi.extension.en.atsumaru',
];
const sourceRank = (source: Source) => {
  const host = siteUrl(source.baseUrl) && new URL(source.baseUrl!).hostname;
  const identity = `${source.name} ${source.displayName || ''} ${host || ''}`.toLowerCase();
  if (source.lang !== 'en' && source.lang !== 'all') return 5;
  if (/mangadot/.test(identity)) return 1;
  if (/comix/.test(identity)) return 2;
  if (/mangafire/.test(identity)) return 3;
  if (/atsumaru/.test(identity)) return 4;
  return 5;
};
type Source = {
  id: string;
  name: string;
  displayName?: string;
  lang: string;
  baseUrl?: string;
  supportsLatest: boolean;
  isConfigurable: boolean;
  isNsfw: boolean;
};
type Extension = {
  repo?: string;
  pkgName: string;
  name: string;
  lang: string;
  versionName: string;
  installed: boolean;
  hasUpdate: boolean;
  obsolete: boolean;
  isNsfw: boolean;
};
const integer = (value: string) => {
  if (!/^\d{1,10}$/.test(value) || Number(value) < 1 || Number(value) > 2147483647)
    throw new ProviderError('Invalid comic identifier.', 400);
  return Number(value);
};
const siteUrl = (url?: string) => {
  try {
    const parsed = new URL(url || '');
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password)
      return parsed.href;
  } catch {
    /* missing source link */
  }
  return undefined;
};

export class ComicSources {
  runtime: ComicRuntime;
  private cache = new BoundedCache<any>(24 * 1024 * 1024, 300);
  private titles = new BoundedCache<Title>(4 * 1024 * 1024, 500);
  private details = new BoundedCache<TitleDetail>(16 * 1024 * 1024, 100);
  private detailFlights = new Map<string, Promise<TitleDetail>>();
  private refreshErrors = new BoundedCache<string>(256 * 1024, 100);
  private images = new BoundedCache<{ body: Buffer; contentType: string }>(16 * 1024 * 1024, 100);
  private imageFlights = new Map<string, Promise<{ body: Buffer; contentType: string }>>();
  private pageFlights = new Map<string, Promise<NativeChapter>>();
  private pageRepairs = new BoundedCache<boolean>(1024, 1000);
  private generation = 0;
  private inflight = new Map<string, Promise<any>>();
  private searchFlights = new SharedAbortableFlights<any>();
  private mutating = false;
  private settingUp?: Promise<void>;
  private setupError = '';
  private setupMessage = '';
  private sourceQueues = new Map<string, SourceGate>();
  private restarting?: Promise<void>;
  private closing = false;
  constructor(
    private db: DB,
    private dataDir: string,
    private connection?: ComicConnection,
    private automaticDefaults = false,
  ) {
    this.runtime = new ComicRuntime(dataDir, connection);
  }
  async resume() {
    if (this.automaticDefaults || this.runtime.configured) await this.setup();
  }
  status() {
    const status = this.runtime.status();
    if (this.restarting && !this.settingUp)
      return { ...status, phase: 'starting' as const, message: 'Restarting comic sources…' };
    if (this.setupError) return { ...status, phase: 'error' as const, message: this.setupError };
    return this.settingUp
      ? {
          ...status,
          phase: status.phase === 'ready' ? ('starting' as const) : status.phase,
          message:
            status.phase === 'ready'
              ? this.setupMessage || 'Connecting the Keiyoushi extension repository…'
              : status.message,
        }
      : status;
  }
  async setup() {
    if (this.closing) throw new Error('Comic sources are stopping.');
    if (this.settingUp) return this.settingUp;
    this.setupError = '';
    this.settingUp = (async () => {
      await this.runtime.setup();
      this.setupMessage = 'Connecting the Keiyoushi extension repository…';
      const result = await this.runtime.json('/api/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query:
            'mutation($url:String!){addExtensionStore(input:{indexUrl:$url}){extensionStore{name indexUrl}}}',
          variables: { url: KEIYOUSHI_INDEX },
        }),
      });
      if (result?.errors?.length)
        throw new Error('The Keiyoushi repository could not be connected. Retry setup shortly.');
      this.clearCaches();
      await this.syncSources();
      if (this.automaticDefaults) await this.installDefaults();
    })()
      .catch((error) => {
        this.setupError = error instanceof Error ? error.message : 'Comic setup failed.';
        throw error;
      })
      .finally(() => {
        this.settingUp = undefined;
        this.setupMessage = '';
      });
    return this.settingUp;
  }
  async restart() {
    if (this.restarting) return this.restarting;
    this.restarting = (async () => {
      const pending = this.settingUp;
      await this.runtime.close();
      await pending?.catch(() => {});
      if (this.closing) throw new Error('Comic sources are stopping.');
      this.runtime = new ComicRuntime(this.dataDir, this.connection);
      this.setupError = '';
      await this.setup();
    })()
      .catch((error) => {
        this.setupError =
          error instanceof Error ? error.message : 'Comic sources could not restart.';
        throw error;
      })
      .finally(() => {
        this.restarting = undefined;
      });
    return this.restarting;
  }
  async close() {
    this.closing = true;
    this.searchFlights.clear();
    await this.runtime.close();
    await this.settingUp?.catch(() => {});
    await this.restarting?.catch(() => {});
  }
  private async installDefaults() {
    for (const pkg of DEFAULT_COMIC_EXTENSIONS) {
      const key = `package:${pkg}`;
      if (this.db.prepare('SELECT key FROM comic_defaults WHERE key=?').get(key)) continue;
      const extension = (await this.catalogue()).find((item) => item.pkgName === pkg);
      if (!extension || extension.obsolete)
        throw new Error(
          'A default comic extension is temporarily unavailable. Retry comic setup shortly.',
        );
      this.setupMessage = `Installing ${extension.name} automatically…`;
      if (!extension.installed) await this.changeExtension(pkg, 'install');
      this.db.prepare('INSERT OR IGNORE INTO comic_defaults(key) VALUES(?)').run(key);
    }
    this.db.prepare('INSERT OR IGNORE INTO comic_defaults(key) VALUES(?)').run('defaults-v1');
    for (const user of this.db.prepare('SELECT id FROM users').all())
      this.applyDefaults(String(user.id));
  }
  applyDefaults(userId: string) {
    if (
      !this.automaticDefaults ||
      !this.db.prepare("SELECT key FROM comic_defaults WHERE key='defaults-v1'").get()
    ) return;
    const initialKey = `user:${userId}`;
    const extraKey = `user:comic-defaults-v2:${userId}`;
    const hasInitial = !!this.db.prepare('SELECT key FROM comic_defaults WHERE key=?').get(initialKey);
    // A user may open Sources while new packages are still installing. Never mark
    // the migration finished until both packages are available to be enabled.
    const newPackagesReady = DEFAULT_COMIC_EXTENSIONS.slice(2).every(pkg =>
      !!this.db.prepare('SELECT key FROM comic_defaults WHERE key=?').get(`package:${pkg}`),
    );
    const hasExtras = !!this.db.prepare('SELECT key FROM comic_defaults WHERE key=?').get(extraKey);
    if (hasInitial && (!newPackagesReady || hasExtras)) return;
    const selected = this.infos().filter(source => source.priority >= 1 && source.priority <= 4);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const setting = this.db.prepare(
        'INSERT INTO provider_settings(user_id,provider_id,data_json) VALUES(?,?,?) ON CONFLICT(user_id,provider_id) DO UPDATE SET data_json=excluded.data_json',
      );
      if (!hasInitial) {
        for (const source of selected) {
          const current = parseJSON<Partial<ProviderInfo>>(
            this.db.prepare('SELECT data_json FROM provider_settings WHERE user_id=? AND provider_id=?')
              .get(userId, source.id)?.data_json,
            {},
          );
          setting.run(userId, source.id, JSON.stringify({
            ...current, enabled: true, language: 'en', priority: source.priority,
          }));
        }
        const legacy = parseJSON<Partial<ProviderInfo>>(
          this.db.prepare("SELECT data_json FROM provider_settings WHERE user_id=? AND provider_id='mangadex'")
            .get(userId)?.data_json,
          {},
        );
        setting.run(userId, 'mangadex', JSON.stringify({ ...legacy, enabled: false }));
        this.db.prepare('INSERT INTO comic_defaults(key) VALUES(?)').run(initialKey);
      }
      if (newPackagesReady && !hasExtras) {
        // Enable newly introduced defaults on existing profiles only when they
        // do not already have a manual enabled/disabled setting.
        for (const source of selected.filter(item => item.priority === 3 || item.priority === 4)) {
          this.db.prepare(
            'INSERT OR IGNORE INTO provider_settings(user_id,provider_id,data_json) VALUES(?,?,?)',
          ).run(userId, source.id, JSON.stringify({
            enabled: true, language: 'en', priority: source.priority,
          }));
        }
        // The old default Comix priority was 3. Upgrade that default value,
        // without touching accounts which chose a different priority or disabled it.
        for (const source of selected.filter(item => item.priority === 2)) {
          const row = this.db.prepare(
            'SELECT data_json FROM provider_settings WHERE user_id=? AND provider_id=?',
          ).get(userId, source.id);
          const current = parseJSON<Partial<ProviderInfo>>(row?.data_json, {});
          if (row && current.priority === 3)
            setting.run(userId, source.id, JSON.stringify({ ...current, priority: 2 }));
        }
        this.db.prepare('INSERT INTO comic_defaults(key) VALUES(?)').run(extraKey);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private clearCaches() {
    this.generation++;
    this.searchFlights.clear();
    this.cache.clear();
    this.titles.clear();
    this.details.clear();
    this.refreshErrors.clear();
    this.images.clear();
    this.pageRepairs.clear();
  }
  private async call(path: string, ttl = 30000, cacheKey = path, refresh = false) {
    const cached = !refresh && this.cache.get(cacheKey);
    if (cached) return cached;
    const flightKey = `${this.generation}:${cacheKey}`;
    if (this.inflight.has(flightKey)) return this.inflight.get(flightKey);
    const generation = this.generation;
    const pending = this.runtime
      .json(path)
      .then((value) => {
        if (generation === this.generation && ttl && value !== null)
          this.cache.set(cacheKey, value, ttl, Buffer.byteLength(JSON.stringify(value)));
        return value;
      })
      .catch((error) => {
        throw new ProviderError(
          error instanceof Error ? error.message : 'Comic source is unavailable.',
        );
      })
      .finally(() => this.inflight.delete(flightKey));
    this.inflight.set(flightKey, pending);
    return pending;
  }
  /** An abandoned search stops its HTTP request only after all matching callers leave. */
  private async searchPage(path: string, signal?: AbortSignal, refresh = false) {
    signal?.throwIfAborted();
    const cached = !refresh && this.cache.get(path);
    if (cached) return cached;
    const generation = this.generation;
    return this.searchFlights.run(`${generation}:${path}:${refresh}`, signal, async sharedSignal => {
      const data = await this.runtime.json(path, { signal: sharedSignal });
      sharedSignal.throwIfAborted();
      if (generation === this.generation && data !== null)
        this.cache.set(path, data, 30000, Buffer.byteLength(JSON.stringify(data)));
      return data;
    });
  }
  infos(): ProviderInfo[] {
    return this.db
      .prepare('SELECT source_id,data_json FROM comic_sources WHERE installed=1')
      .all()
      .map((row) => {
        const source = parseJSON<Source>(row.data_json, {} as Source);
        return this.info(source);
      });
  }
  private info(source: Source): ProviderInfo {
    return {
      id: `keiyoushi-${source.id}`,
      name: source.displayName || source.name,
      description: `${source.name} through your installed Keiyoushi extension. Chapter availability depends on this source.`,
      url: siteUrl(source.baseUrl) || 'https://keiyoushi.github.io/',
      languages: [source.lang],
      formats: ['manga', 'manhwa', 'manhua', 'webtoon'],
      language: source.lang === 'all' ? 'en' : source.lang,
      supportsOffline: true,
      enabled: false,
      priority: sourceRank(source),
    };
  }
  async syncSources() {
    const sources = (await this.call('/api/v1/source/list', 0)) as Source[];
    if (!Array.isArray(sources) || sources.length > 10000)
      throw new ProviderError('Comic server returned an invalid source list.');
    const update = this.db.prepare(
      'INSERT INTO comic_sources(source_id,data_json,installed) VALUES(?,?,1) ON CONFLICT(source_id) DO UPDATE SET data_json=excluded.data_json,installed=1',
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE comic_sources SET installed=0').run();
      for (const source of sources) {
        if (!/^-?\d{1,20}$/.test(source.id) || source.id === '0' || !source.baseUrl) continue;
        update.run(source.id, JSON.stringify(source));
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return this.infos();
  }
  async catalogue() {
    const extensions = (await this.call('/api/v1/extension/list', 60000)) as Extension[];
    if (!Array.isArray(extensions) || extensions.length > 10000)
      throw new ProviderError('Comic server returned an invalid extension catalogue.');
    return extensions.filter(
      (extension) =>
        extension.repo &&
        /^https:\/\/(?:raw\.githubusercontent\.com\/keiyoushi\/extensions\/|github\.com\/keiyoushi\/extensions(?:\/|$))/.test(
          extension.repo,
        ),
    );
  }
  async changeExtension(pkg: string, action: 'install' | 'update' | 'uninstall') {
    if (this.mutating)
      throw new ProviderError('Another extension is being changed. Try again shortly.', 409);
    if (!/^[a-zA-Z0-9_.]{1,240}$/.test(pkg))
      throw new ProviderError('Invalid extension package.', 400);
    this.mutating = true;
    try {
      const extension = (await this.catalogue()).find((item) => item.pkgName === pkg);
      if (
        !extension ||
        (action !== 'install' && !extension.installed) ||
        (action === 'install' && extension.obsolete)
      )
        throw new ProviderError(
          'This extension is not available in the Keiyoushi repository.',
          404,
        );
      await this.call(`/api/v1/extension/${action}/${encodeURIComponent(pkg)}`, 0);
      this.clearCaches();
      await this.syncSources();
    } finally {
      this.mutating = false;
    }
  }
  async uninstallSource(id: string) {
    const source = this.infos().find(item => item.id === id);
    if (!source) throw new ProviderError('Installed comic source not found.', 404);
    const sourceId = id.slice('keiyoushi-'.length);
    const result = await this.runtime.json('/api/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query OmniReaderSourceExtension($id:Long!){source(id:$id){sourceId:id extension{pkgName}}}',
        variables: { id: sourceId },
      }),
    });
    const native = result?.data?.source;
    if (result?.errors?.length || String(native?.sourceId) !== sourceId || typeof native?.extension?.pkgName !== 'string')
      throw new ProviderError('Could not identify this source’s extension. Try again.');
    await this.changeExtension(native.extension.pkgName, 'uninstall');
  }
  private source(id: string): Source | undefined {
    if (!extensionProviderId(id)) return;
    const row = this.db
      .prepare('SELECT data_json FROM comic_sources WHERE source_id=?')
      .get(id.slice('keiyoushi-'.length));
    return row ? parseJSON<Source>(row.data_json, {} as Source) : undefined;
  }
  private sourceGate(id: string) {
    let gate = this.sourceQueues.get(id);
    if (!gate) {
      gate = new SourceGate();
      this.sourceQueues.set(id, gate);
    }
    return gate;
  }
  private exclusiveSource<T>(id: string, operation: () => Promise<T>): Promise<T> {
    return this.sourceGate(id).write(operation);
  }
  private async withComicMirror<T>(source: Source, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const url = siteUrl(source.baseUrl);
    if (source.lang !== 'en' || !url || !['comix.to', 'comix.ws'].includes(new URL(url).hostname)) return operation();
    // Comix exposes its two hosts as one source. Serialize preference changes so a
    // temporary mirror retry cannot race another reader or the settings screen.
    try {
      return await this.sourceGate(source.id).read(operation);
    } catch (firstError) {
      signal?.throwIfAborted();
      return this.exclusiveSource(source.id, async () => {
        signal?.throwIfAborted();
        if (
          this.runtime.status().phase !== 'ready' ||
          (firstError instanceof ProviderError && firstError.status < 500) ||
          /embedded browser|Java|stopping|timeout|timed out|abort/i.test(String(firstError))
        )
          throw firstError;
        const prefs = await this.call(`/api/v1/source/${source.id}/preferences`, 0).catch(() => []);
        if (!Array.isArray(prefs)) throw firstError;
        const position = prefs.findIndex((pref: any) => pref.props?.key === 'preferred_mirror');
        const prop = prefs[position]?.props;
        const primary = prop?.entries?.findIndex((entry: string) => entry === 'comix.to');
        const secondary = prop?.entries?.findIndex((entry: string) => entry === 'comix.ws');
        if (
          !(primary >= 0 && secondary >= 0) ||
          String(prop.currentValue) !== prop.entryValues[primary]
        )
          throw firstError;
        const setMirror = (value: string) =>
          this.runtime.json(`/api/v1/source/${source.id}/preferences`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ position, value }),
          });
        await setMirror(prop.entryValues[secondary]);
        try {
          return await operation();
        } finally {
          await setMirror(prop.entryValues[primary]);
        }
      });
    }
  }
  private async withSource<T>(source: Source, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try {
      return await this.withComicMirror(source, operation, signal);
    } catch (error) {
      const reason = /timeout|timed out|abort/i.test(String(error))
        ? 'The source took too long to finish. Try again or choose another source.'
        : error instanceof Error
          ? error.message
          : 'Comic source is unavailable.';
      throw new ProviderError(
        `${source.displayName || source.name}: ${reason}`,
        error instanceof ProviderError ? error.status : 502,
      );
    }
  }
  private async snapshot(
    providerId: string,
    id: string,
    chapters: boolean,
    fresh = false,
  ): Promise<NativeSnapshot> {
    const source = this.source(providerId);
    if (!source) throw new ProviderError('Comic source is not installed.', 404);
    const key = `snapshot:${providerId}:${integer(id)}:${chapters}`;
    const cached = !fresh && this.cache.get(key);
    if (cached) return cached;
    const generation = this.generation;
    const flightKey = `${generation}:${key}`;
    if (this.inflight.has(flightKey)) return this.inflight.get(flightKey);
    const pending = readComicSnapshot(this.runtime, Number(id), source.id, chapters)
      .then((snapshot) => {
        if (generation === this.generation) {
          this.cache.set(key, snapshot, 30000, Buffer.byteLength(JSON.stringify(snapshot)));
          this.rememberTitle(source, snapshot.manga, true);
        }
        return snapshot;
      })
      .finally(() => this.inflight.delete(flightKey));
    this.inflight.set(flightKey, pending);
    return pending;
  }
  private async manga(providerId: string, id: string): Promise<Manga> {
    return (await this.snapshot(providerId, id, false)).manga;
  }
  private rememberTitle(source: Source, manga: Manga, replace = false): Title {
    const title = this.title(source, manga);
    if (replace || !this.titles.get(title.id))
      this.titles.set(title.id, title, TITLE_TTL, Buffer.byteLength(JSON.stringify(title)));
    return title;
  }
  private mapDetail(source: Source, snapshot: NativeSnapshot): TitleDetail {
    return {
      title: this.title(source, snapshot.manga),
      chapters: sortChapters(snapshot.chapters
        .map((chapter) => this.chapter(source, snapshot.manga, chapter))),
      chapterState: {
        updating: false,
        partial: snapshot.manga.initialized === false && snapshot.chapters.length > 0,
        ...(snapshot.manga.chaptersLastFetchedAt
          ? { updatedAt: new Date(snapshot.manga.chaptersLastFetchedAt * 1000).toISOString() }
          : {}),
      },
    };
  }
  private async detail(
    source: Source,
    providerId: string,
    sourceId: string,
    refresh: boolean,
    background = false,
  ): Promise<TitleDetail> {
    integer(sourceId);
    const key = `${providerId}:${sourceId}`;
    const generation = this.generation;
    const flightKey = `${generation}:${key}`;
    let detail = this.details.get(key);
    let snapshot: NativeSnapshot | undefined;
    if (!detail || this.detailFlights.has(flightKey)) {
      snapshot = await this.snapshot(providerId, sourceId, true, this.detailFlights.has(flightKey));
      detail = this.mapDetail(source, snapshot);
      if (generation === this.generation)
        this.details.set(key, detail, TITLE_TTL, Buffer.byteLength(JSON.stringify(detail)));
    }
    const age = detail.chapterState?.updatedAt
      ? Date.now() - Date.parse(detail.chapterState.updatedAt)
      : Infinity;
    const failure = this.refreshErrors.get(key);
    // Reopening a stored book is a read, not a request to scrape it again.
    // Explicit refresh checks for new chapters without competing with reading.
    const needed =
      refresh ||
      detail.chapterState?.partial ||
      (!detail.chapters.length && (age < 0 || age >= TITLE_TTL));
    if (needed && (!failure || refresh) && !this.detailFlights.has(flightKey)) {
      if (this.detailFlights.size >= 64)
        throw new ProviderError('Too many titles are loading. Try again shortly.', 429);
      const pending = this.withSource(source, async () => {
        const original = snapshot || (await this.snapshot(providerId, sourceId, true));
        const updated = await refreshComicSnapshot(
          this.runtime,
          original,
          source.id,
          refresh || !original.manga.initialized,
        );
        const result = this.mapDetail(source, updated);
        if (generation === this.generation) {
          this.rememberTitle(source, updated.manga, true);
          this.refreshErrors.delete(key);
          this.details.set(key, result, TITLE_TTL, Buffer.byteLength(JSON.stringify(result)));
          for (const withChapters of [true, false])
            this.cache.set(
              `snapshot:${providerId}:${sourceId}:${withChapters}`,
              withChapters ? updated : { manga: updated.manga, chapters: [] },
              30000,
              Buffer.byteLength(JSON.stringify(updated)),
            );
          this.cache.set(
            `/api/v1/manga/${sourceId}/chapters`,
            updated.chapters,
            30000,
            Buffer.byteLength(JSON.stringify(updated.chapters)),
          );
        }
        return result;
      })
        .catch((error) => {
          if (generation === this.generation)
            this.refreshErrors.set(
              key,
              error instanceof Error ? error.message : 'Source refresh failed.',
              30000,
              1024,
            );
          throw error;
        })
        .finally(() => this.detailFlights.delete(flightKey));
      this.detailFlights.set(flightKey, pending);
      void pending.catch(() => {}); // Stored chapters remain usable during background refresh.
    }
    const pending = this.detailFlights.get(flightKey);
    if (!background && (refresh || !detail.chapters.length)) {
      if (pending) return pending;
      if (failure) throw new ProviderError(failure);
    }
    return {
      ...detail,
      chapterState: {
        ...detail.chapterState,
        updating: !!pending,
        partial: !!detail.chapterState?.partial,
        stale: age < 0 || age >= TITLE_TTL,
        ...(failure ? { error: failure } : {}),
      },
    };
  }
  private async pages(source: Source, providerId: string, mangaId: string, chapterId: string) {
    const generation = this.generation;
    const key = `${generation}:${providerId}:${mangaId}:${chapterId}`;
    const previous = this.pageFlights.get(key);
    if (previous) return previous;
    if (this.pageFlights.size >= 32)
      throw new ProviderError('Too many chapters are loading. Try again shortly.', 429);
    const pending = this.withSource(source, () =>
      fetchComicPages(this.runtime, integer(mangaId), integer(chapterId)),
    )
      .then((chapter) => {
        if (generation === this.generation) {
          const snapshot = this.cache.get(`snapshot:${providerId}:${mangaId}:true`) as
            | NativeSnapshot
            | undefined;
          const stored = snapshot?.chapters.find((item) => item.id === chapter.id);
          if (stored) Object.assign(stored, chapter);
        }
        return chapter;
      })
      .finally(() => this.pageFlights.delete(key));
    this.pageFlights.set(key, pending);
    return pending;
  }
  private title(source: Source, manga: Manga): Title {
    const id = String(manga.id);
    const providerId = `keiyoushi-${source.id}`;
    const genre = manga.genre || [];
    return {
      id: `${providerId}:${id}`,
      providerId,
      sourceId: id,
      title: manga.title || 'Untitled',
      coverUrl: `/api/comics/media/${providerId}/${id}/cover`,
      description: manga.description || '',
      authors: [...new Set([manga.author, manga.artist].filter((name): name is string => !!name))],
      genres: genre,
      format: comicFormatFromGenres(genre),
      languages: [source.lang],
      status: (manga.status || 'unknown').toLowerCase().replaceAll('_', '-'),
      url: siteUrl(manga.realUrl) || siteUrl(source.baseUrl),
    };
  }
  private chapter(source: Source, manga: Manga, chapter: NativeChapter): Chapter {
    const providerId = `keiyoushi-${source.id}`;
    return {
      id: `${providerId}:${manga.id}.${chapter.id}`,
      sourceId: `${manga.id}.${chapter.id}`,
      titleId: `${providerId}:${manga.id}`,
      title: chapter.name,
      ...(Number.isFinite(chapter.chapterNumber) && chapter.chapterNumber >= 0
        ? { number: chapter.chapterNumber }
        : {}),
      language: source.lang,
      group: chapter.scanlator || undefined,
      ...(chapter.uploadDate && chapter.uploadDate > 0
        ? { publishedAt: new Date(chapter.uploadDate).toISOString() }
        : {}),
      readable: true,
      offlineAllowed: true,
    };
  }
  provider(id: string): Provider | undefined {
    const source = this.source(id);
    if (!source) return;
    return {
      info: this.info(source),
      search: async (options) =>
        this.withSource(source, async () => {
          options.signal?.throwIfAborted();
          if (options.format === 'novel') return { titles: [], hasMore: false };
          if (options.language && source.lang !== 'all' && source.lang !== options.language)
            return { titles: [], hasMore: false };
          const page = Math.max(1, Math.min(100, options.page || 1));
          const path = options.query
            ? `/api/v1/source/${source.id}/search?${new URLSearchParams({ searchTerm: options.query, pageNum: String(page) })}`
            : `/api/v1/source/${source.id}/${['updated','latest'].includes(options.sort||'') && source.supportsLatest ? 'latest' : 'popular'}/${page}`;
          const data = (await this.searchPage(path, options.signal, options.refresh)) as { mangaList: Manga[]; hasNextPage: boolean };
          if (!Array.isArray(data.mangaList))
            throw new ProviderError('This extension returned an invalid search result.');
          let titles = data.mangaList
            .filter((manga) => String(manga.sourceId) === source.id)
            .map((manga) => this.rememberTitle(source, manga));
          if (options.genre)
            titles = titles.filter((title) =>
              title.genres.some((genre) =>
                genre.toLowerCase().includes(options.genre!.toLowerCase()),
              ),
            );
          options.signal?.throwIfAborted();
          return { titles, hasMore: !!data.hasNextPage };
        }, options.signal),
      preview: (sourceId) => this.titles.get(`${id}:${integer(sourceId)}`),
      // Ratings and preview metadata must not wait in the source's browser/mirror queue.
      metadata: async (sourceId) =>
        this.titles.get(`${id}:${integer(sourceId)}`) ||
        this.title(source, await this.manga(id, sourceId)),
      detail: (sourceId, _language, options) =>
        this.detail(source, id, sourceId, !!options?.refresh, !!options?.background),
      content: async (chapterId, titleId) => {
        const [mangaId, nativeId, extra] = chapterId.split('.');
        integer(mangaId);
        integer(nativeId);
        if (extra || (titleId && titleId !== `${id}:${mangaId}`))
          throw new ProviderError('This chapter belongs to a different title.', 400);
        const snapshot = await this.snapshot(id, mangaId, true);
        const chapter = snapshot.chapters.find((item) => item.id === Number(nativeId));
        if (!chapter)
          throw new ProviderError('This chapter is no longer available at the source.', 404);
        const content = (loaded: NativeChapter) => {
          if (
            loaded.id !== chapter.id ||
            !loaded.pageCount ||
            loaded.pageCount < 1 ||
            loaded.pageCount > 5000
          )
            throw new ProviderError('This extension did not return readable pages.');
          return {
            kind: 'images' as const,
            chapter: this.chapter(source, snapshot.manga, loaded),
            pages: Array.from({ length: loaded.pageCount }, (_, page) => ({
              url: `/api/comics/media/${id}/${mangaId}/${nativeId}/${page}`,
            })),
          };
        };
        // Native page URLs and counts persist in its database. Already opened
        // chapters must not wait behind catalogue searches or mirror changes.
        if (chapter.pageCount && chapter.pageCount > 0) return content(chapter);
        const loaded = await this.pages(source, id, mangaId, nativeId);
        return content(loaded);
      },
    };
  }
  async media(providerId: string, mangaId: string, chapterId?: string, page?: string) {
    integer(mangaId);
    if (chapterId !== undefined) {
      integer(chapterId);
      if (!/^\d{1,4}$/.test(page || '') || Number(page) > 4999)
        throw new ProviderError('Invalid comic page.', 400);
    }
    // Validate ownership against local native data; never initialise details just
    // to show a cover or re-read one image.
    await this.manga(providerId, mangaId);
    const key = `${providerId}:${mangaId}:${chapterId || 'cover'}:${page || '0'}`;
    const cached = this.images.get(key);
    if (cached) return cached;
    const generation = this.generation;
    const flightKey = `${generation}:${key}`;
    const previous = this.imageFlights.get(flightKey);
    if (previous) return previous;
    if (this.imageFlights.size >= 32)
      throw new ProviderError('Too many images are loading. Retry this page shortly.', 429);
    const pending = (async () => {
      let index: number | undefined;
      const resolveIndex = async () =>
        (await readComicChapter(this.runtime, Number(mangaId), Number(chapterId))).index;
      if (chapterId !== undefined) index = await resolveIndex();
      const path = () =>
        index === undefined
          ? `/api/v1/manga/${mangaId}/thumbnail`
          : `/api/v1/manga/${mangaId}/chapter/${index}/page/${page}?updateProgress=false`;
      let response = await this.runtime.raw(path());
      if (response.status === 404 && chapterId !== undefined) {
        await response.body?.cancel();
        index = await resolveIndex();
        response = await this.runtime.raw(path());
      } else if ([502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        response = await this.runtime.raw(path()); // One bounded transient retry.
      }
      // Persisted page counts outlive signed image URLs. Repair the page list
      // once per chapter, sharing the operation across failing page requests.
      // A failed repair is throttled too, so one refused chapter cannot spawn
      // dozens of embedded browsers as the reader scrolls.
      if (
        !response.ok &&
        [403, 404, 410, 500, 502, 503, 504].includes(response.status) &&
        chapterId !== undefined
      ) {
        await response.body?.cancel();
        const repairKey = `${providerId}:${mangaId}:${chapterId}`;
        const source = this.source(providerId)!;
        const repair = this.pageFlights.get(`${generation}:${repairKey}`);
        if (repair || !this.pageRepairs.get(repairKey)) {
          this.pageRepairs.set(repairKey, true, 30000, 1);
          const chapter = await (repair || this.pages(source, providerId, mangaId, chapterId));
          if (Number(page) >= chapter.pageCount!)
            throw new ProviderError(
              'The source changed this chapter. Reopen it to update its pages.',
              404,
            );
          index = chapter.index;
          response = await this.runtime.raw(path());
        }
      }
      if (chapterId !== undefined && response.ok) {
        const currentIndex = await resolveIndex();
        if (currentIndex !== index) {
          await response.body?.cancel();
          index = currentIndex;
          response = await this.runtime.raw(path());
          if (response.ok && (await resolveIndex()) !== index) {
            await response.body?.cancel();
            throw new ProviderError('Chapter order is changing. Retry this page shortly.');
          }
        }
      }
      const contentType = response.headers.get('content-type')?.split(';')[0] || '';
      if (
        !response.ok ||
        !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(contentType)
      ) {
        await response.body?.cancel();
        throw new ProviderError(
          'This source could not load the image. Retry the page or choose another source.',
        );
      }
      const result = { body: await boundedBytes(response, 16 * 1024 * 1024), contentType };
      if (generation === this.generation)
        this.images.set(key, result, TITLE_TTL, result.body.byteLength);
      return result;
    })().finally(() => this.imageFlights.delete(flightKey));
    this.imageFlights.set(flightKey, pending);
    return pending;
  }
  async preferences(id: string) {
    const source = this.source(id);
    if (!source) throw new ProviderError('Source not found.', 404);
    return this.call(`/api/v1/source/${source.id}/preferences`, 0);
  }
  async savePreference(id: string, position: number, value: string, key?: string) {
    const source = this.source(id);
    if (!source) throw new ProviderError('Source not found.', 404);
    return this.exclusiveSource(source.id, async () => {
      const preferences = (await this.preferences(id)) as {
        props: { key?: string; defaultValueType?: string; enabled?: boolean };
      }[];
      if (key) position = preferences.findIndex((preference) => preference.props.key === key);
      const preference = preferences[position]?.props;
      if (
        !preference?.key ||
        preference.enabled === false ||
        !['String', 'Boolean', 'Set<String>'].includes(preference.defaultValueType || '')
      )
        throw new ProviderError(
          'This source setting is unavailable. Reopen the source settings.',
          400,
        );
      if (preference.defaultValueType === 'Boolean' && !['true', 'false'].includes(value))
        throw new ProviderError('Invalid source setting value.', 400);
      if (preference.defaultValueType === 'Set<String>') {
        try {
          const values = JSON.parse(value);
          if (!Array.isArray(values) || values.some((item) => typeof item !== 'string'))
            throw new Error();
        } catch {
          throw new ProviderError('Invalid source setting values.', 400);
        }
      }
      await this.runtime.json(`/api/v1/source/${source.id}/preferences`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position, value }),
      });
      this.clearCaches();
    });
  }
}
