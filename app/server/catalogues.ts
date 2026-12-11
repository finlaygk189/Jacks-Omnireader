import { discoveryGenre } from '../shared/discovery-genres';
import type { CatalogueTitle, Title, ExternalRating } from '../shared/types';
import { BoundedCache } from './providers/bounded-cache';
import { ProviderError, mediaUrl } from './providers/http';
import { awaitOrAbort, SharedAbortableFlights } from './search-flight';

export const catalogueNames = ['anilist', 'mal', 'mangabaka'] as const;
export const shelfNames = ['trending', 'top', 'popular', 'manga', 'manhwa', 'manhua', 'novels'] as const;
export type Catalogue = typeof catalogueNames[number];
export type Shelf = typeof shelfNames[number];
const fields = 'id idMal title{english romaji native} synonyms format countryOfOrigin startDate{year} coverImage{large} averageScore siteUrl description(asHtml:false) genres';
const detailFields = `${fields} staff(perPage:10){edges{role node{name{full}}}}`;
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()
  .replace(/['’‘]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/^the /, '').trim();
const positive = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const names = (values: unknown): string[] => Array.isArray(values)
  ? [...new Set(values.map(item => text(typeof item === 'string' ? item : item?.name?.full || item?.name || item?.title || item?.person?.name)).filter((name): name is string => !!name))]
  : [];
function cover(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try { return mediaUrl(value); } catch { return; }
}
function ani(item: any): CatalogueTitle {
  return {
    id: item.id, title: item.title?.english || item.title?.romaji || item.title?.native || 'Untitled',
    altTitles: [...new Set<string>([...Object.values(item.title || {}), ...(item.synonyms || [])].filter((s): s is string => typeof s === 'string' && !!s))],
    format: item.format || 'MANGA', country: item.countryOfOrigin, year: item.startDate?.year || undefined,
    coverUrl: cover(item.coverImage?.large), description: text(item.description), genres: names(item.genres),
    authors: names(item.staff?.edges?.filter((edge: any) => /story|art|original|author|illustrat/i.test(edge.role || '')).map((edge: any) => edge.node?.name?.full)),
    score: item.averageScore || undefined, scale: 100,
    url: `https://anilist.co/manga/${item.id}`,
    trackingIds: { anilist: positive(item.id), mal: positive(item.idMal) },
  };
}
function mal(item: any): CatalogueTitle {
  return {
    id: item.mal_id, title: item.title_english || item.title || 'Untitled',
    altTitles: [...new Set<string>([item.title, item.title_english, item.title_japanese, ...(item.title_synonyms || [])].filter(Boolean))],
    format: item.type === 'Light Novel' || item.type === 'Novel' ? 'NOVEL' : 'MANGA',
    country: item.type === 'Manhwa' ? 'KR' : item.type === 'Manhua' ? 'CN' : undefined,
    year: item.published?.prop?.from?.year || undefined,
    coverUrl: cover(item.images?.jpg?.large_image_url || item.images?.jpg?.image_url),
    description: text(item.synopsis), authors: names(item.authors), genres: names(item.genres),
    score: item.score || undefined, scale: 10, url: `https://myanimelist.net/manga/${item.mal_id}`,
    trackingIds: { mal: positive(item.mal_id) },
  };
}
function baka(item: any): CatalogueTitle {
  const titles = (item.titles || []).filter((entry: any) => typeof entry.title === 'string');
  const english = titles.find((entry: any) => entry.language === 'en' && entry.traits?.includes('official')) || titles.find((entry: any) => entry.language === 'en');
  const image = item.cover || item.cover_image || {};
  const sized = image.x350 || image.x250 || image.raw;
  const source = item.source || {};
  const anilist = positive(source.anilist?.id), malId = positive(source.my_anime_list?.id);
  const trackerRatings: CatalogueTitle['trackerRatings'] = {};
  const snapshot = (id: number, score: unknown, scale: 100 | 10, url: string): ExternalRating | undefined =>
    typeof score === 'number' && Number.isFinite(score) && score > 0 && score <= scale
      ? { status: 'rated', score, scale, url: `${url}${id}`, checkedAt: item.last_updated_at, via: 'mangabaka' } : undefined;
  if (anilist) trackerRatings.anilist = snapshot(anilist, typeof source.anilist?.rating === 'number' ? source.anilist.rating * 10 : undefined, 100, 'https://anilist.co/manga/');
  if (malId) trackerRatings.mal = snapshot(malId, source.my_anime_list?.rating, 10, 'https://myanimelist.net/manga/');
  return {
    id: Number(item.id), title: english?.title || item.title || titles[0]?.title || 'Untitled',
    altTitles: titles.map((entry: any) => entry.title), format: item.type === 'novel' ? 'NOVEL' : 'MANGA',
    country: item.type === 'manhwa' ? 'KR' : item.type === 'manhua' ? 'CN' : undefined,
    year: Number(item.year) || Number(item.published?.start_date?.slice(0, 4)) || undefined, coverUrl: cover(typeof sized === 'string' ? sized : sized?.url || sized?.x1),
    description: text(item.description) || text(item.synopsis) || text(item.summary),
    authors: names(item.authors), genres: names(item.genres).length ? names(item.genres) : names(item.tags?.filter((tag: any) => tag.is_genre)),
    // MangaBaka's aggregate is not an AniList or MAL score. Keep it separate.
    score: typeof item.rating === 'number' && item.rating > 0 && item.rating <= 100 ? Math.round(item.rating * 10) / 10 : undefined,
    scale: 100, url: `https://mangabaka.org/${item.type || 'manga'}/${Number(item.id)}`, trackingIds: { anilist, mal: malId }, trackerRatings,
  };
}
/** Public metadata only. Catalogue cards search installed reading sources. */
export function createCatalogueService() {
  const cache = new BoundedCache<any>(8 * 1024 * 1024, 250);
  const flights = new SharedAbortableFlights<any>();
  let nextMal = 0;
  async function load<T>(key: string, task: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const old = cache.get(key);
    if (old) { if (old.error) throw new ProviderError(old.error); return old; }
    if (!flights.has(key) && flights.size >= 8) throw new ProviderError('Catalogue is busy. Try again shortly.', 429);
    return flights.run(key, signal, async upstream => {
      try {
        const value = await task(upstream);
        upstream.throwIfAborted();
        cache.set(key, value, 30 * 60_000, JSON.stringify(value).length * 2);
        return value;
      } catch (error) {
        // Cancellation is not a provider failure and must not poison retries.
        if (!upstream.aborted) cache.set(key, { error: 'Catalogue is temporarily unavailable. Retry shortly.' }, 30_000, 100);
        throw error;
      }
    });
  }
  async function json(url: string, body?: unknown, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (url.startsWith('https://api.jikan.moe/')) {
      const wait = Math.max(0, nextMal - Date.now());
      if (wait > 2500) throw new ProviderError('MAL catalogue is busy. Retry shortly.', 429);
      nextMal = Math.max(nextMal, Date.now()) + 400;
      if (wait) await awaitOrAbort(new Promise(resolve => setTimeout(resolve, wait)), signal);
    }
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) { await response.body?.cancel(); throw new ProviderError(`Catalogue request failed (HTTP ${response.status}). Retry shortly.`); }
    const reader = response.body!.getReader(); const parts: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 3 * 1024 * 1024) { await reader.cancel(); throw new ProviderError('Catalogue response too large.'); }
      parts.push(value);
    }
    const data = JSON.parse(Buffer.concat(parts).toString());
    if (data.errors?.length) throw new ProviderError('Catalogue could not complete this request.');
    return data;
  }
  const graph = (query: string, variables: unknown, signal?: AbortSignal) => json('https://graphql.anilist.co', { query, variables }, signal);
  async function browse(source: Catalogue, shelf: Shelf, page = 1, genreId?:string): Promise<CatalogueTitle[]> {
    return load(`browse:${source}:${shelf}:${page}:${genreId || ''}`, async () => {
      const selectedGenre = genreId ? discoveryGenre(genreId) : undefined;
      if (genreId && (!selectedGenre || source !== 'anilist')) throw new ProviderError('This genre requires AniList browsing.');
      if (source === 'mangabaka') {
        const params = new URLSearchParams({ limit: '18', page: String(page), sort_by: shelf === 'top' ? 'score_desc' : shelf === 'trending' ? 'trending_7d' : 'popularity_asc', content_rating: 'safe' });
        if (shelf === 'manga' || shelf === 'manhwa' || shelf === 'manhua' || shelf === 'novels') params.set('type', shelf === 'novels' ? 'novel' : shelf);
        const data = await json(`https://api.mangabaka.org/v2/series/search?${params}`);
        if (!Array.isArray(data.data)) throw new ProviderError('MangaBaka returned an unsupported catalogue response.');
        return data.data.map(baka);
      }
      if (source === 'anilist') {
        const sort = shelf === 'top' ? 'SCORE_DESC' : shelf === 'trending' ? 'TRENDING_DESC' : 'POPULARITY_DESC';
        const country = shelf === 'manga' ? 'JP' : shelf === 'manhwa' ? 'KR' : shelf === 'manhua' ? 'CN' : undefined;
        const format = shelf === 'novels' ? 'NOVEL' : undefined;
        const exclude = country ? 'NOVEL' : undefined;
        const data = await graph(`query($sort:[MediaSort],$country:CountryCode,$format:MediaFormat,$exclude:MediaFormat,$page:Int,$genre:String,$tag:String){Page(page:$page,perPage:18){media(type:MANGA,isAdult:false,sort:$sort,countryOfOrigin:$country,format:$format,format_not:$exclude,genre:$genre,tag:$tag){${fields}}}}`, { sort: [sort], country, format, exclude, page, genre:selectedGenre && 'genre' in selectedGenre ? selectedGenre.genre : undefined, tag:selectedGenre && 'tag' in selectedGenre ? selectedGenre.tag : undefined });
        return (data.data?.Page?.media || []).map(ani);
      }
      const params = new URLSearchParams({ limit: '18', page: String(page) });
      const type = shelf === 'manga' ? 'manga' : shelf === 'manhwa' ? 'manhwa' : shelf === 'manhua' ? 'manhua' : shelf === 'novels' ? 'lightnovel' : undefined;
      if (type) params.set('type', type);
      // Jikan exposes MAL popularity, not a real-time trending ranking.
      if (shelf !== 'top') params.set('filter', 'bypopularity');
      const data = await json(`https://api.jikan.moe/v4/top/manga?${params}`);
      return (data.data || []).map(mal);
    });
  }
  async function search(query: string, source: Catalogue = 'mangabaka', suggestions = false, signal?: AbortSignal): Promise<CatalogueTitle[]> {
    const limit = suggestions ? 24 : 10;
    return load(`${suggestions ? 'suggest' : 'search'}:${source}:${query.trim().toLowerCase()}`, async upstream => {
      if (source === 'mangabaka') {
        const data = await json(`https://api.mangabaka.org/v2/series/search?${new URLSearchParams({ q: query, limit: String(limit), content_rating: 'safe' })}`, undefined, upstream);
        if (!Array.isArray(data.data)) throw new ProviderError('MangaBaka returned an unsupported catalogue response.');
        return data.data.map(baka);
      }
      if (source === 'anilist') {
        const data = await graph(`query($search:String!){Page(perPage:${limit}){media(search:$search,type:MANGA,isAdult:false){${detailFields}}}}`, { search: query }, upstream);
        return (data.data?.Page?.media || []).map(ani);
      }
      const data = await json(`https://api.jikan.moe/v4/manga?${new URLSearchParams({ q: query, limit: String(limit), sfw: 'true' })}`, undefined, upstream);
      return (data.data || []).map(mal);
    }, signal);
  }

  const compatible = (candidate: CatalogueTitle, title: Title) =>
    (candidate.format === 'NOVEL') === (title.format === 'novel') &&
    (!title.trackingIds?.anilist || !candidate.trackingIds.anilist || candidate.trackingIds.anilist === title.trackingIds.anilist) &&
    (!title.trackingIds?.mal || !candidate.trackingIds.mal || candidate.trackingIds.mal === title.trackingIds.mal);
  const sharesName = (candidate: CatalogueTitle, title: Title) => {
    const wanted = new Set([title.title, ...(title.altTitles || [])].map(normalize).filter(Boolean));
    return [candidate.title, ...candidate.altTitles].some(name => wanted.has(normalize(name)));
  };
  const choose = (items: CatalogueTitle[], title: Title, trustId = false): CatalogueTitle | undefined => {
    const matches = items.filter(candidate => compatible(candidate, title) && (trustId || sharesName(candidate, title)));
    if (matches.length === 1) return matches[0];
    const names = matches.filter(candidate => sharesName(candidate, title));
    if (names.length === 1) return names[0];
    const byYear = names.filter(candidate => title.year && candidate.year === title.year);
    return byYear.length === 1 ? byYear[0] : undefined;
  };
  async function bakaDetail(id: number): Promise<CatalogueTitle> {
    return load(`baka:detail:${id}`, async () => {
      const result = await json(`https://api.mangabaka.org/v2/series/${id}?schema=full`);
      const item = result.data;
      if (!item || positive(item.id) !== id || item.state === 'deleted' || item.state === 'merged')
        throw new ProviderError('MangaBaka series is unavailable or merged.');
      return baka(item);
    });
  }
  /** Exact tracker ID lookups are safer and use MangaBaka's less restrictive non-search quota. */
  async function bakaByIds(title: Title): Promise<CatalogueTitle | undefined> {
    const lookups = [
      { path: 'anilist', id: title.trackingIds?.anilist, key: 'anilist' as const },
      { path: 'my-anime-list', id: title.trackingIds?.mal, key: 'mal' as const },
    ].filter((lookup): lookup is { path: string; id: number; key: 'anilist' | 'mal' } => !!positive(lookup.id));
    for (const lookup of lookups) {
      try {
        const found = await load(`baka:source:${lookup.path}:${lookup.id}`, () =>
          json(`https://api.mangabaka.org/v1/source/${lookup.path}/${lookup.id}`));
        if (!Array.isArray(found?.data?.series)) continue;
        const possible = await Promise.all(found.data.series.slice(0, 6).map(async (entry: any) => {
          const id = positive(entry?.id);
          if (!id) return undefined;
          try {
            const candidate = await bakaDetail(id);
            if (candidate.trackingIds[lookup.key] && candidate.trackingIds[lookup.key] !== lookup.id)
              return undefined;
            return { ...candidate, trackingIds: { ...candidate.trackingIds, [lookup.key]: lookup.id } };
          } catch { return undefined; }
        })) as (CatalogueTitle | undefined)[];
        const matched = choose(possible.filter((item): item is CatalogueTitle => !!item), title, true);
        if (matched) return matched;
      } catch { /* A missing MangaBaka ID must not prevent independent tracker fallback. */ }
    }
  }
  const fillMissing = (primary: CatalogueTitle, backup?: CatalogueTitle): CatalogueTitle => !backup ? primary : ({
    ...primary,
    altTitles: [...new Set([...primary.altTitles, ...backup.altTitles])],
    description: primary.description || backup.description,
    authors: primary.authors?.length ? primary.authors : backup.authors,
    genres: primary.genres?.length ? primary.genres : backup.genres,
    coverUrl: primary.coverUrl || backup.coverUrl,
    year: primary.year || backup.year,
    trackingIds: {
      anilist: primary.trackingIds.anilist || backup.trackingIds.anilist,
      mal: primary.trackingIds.mal || backup.trackingIds.mal,
    },
  });
  const needsMetadata = (title: Pick<Partial<CatalogueTitle>, 'title' | 'altTitles' | 'description' | 'authors' | 'genres'>) =>
    !title.description || !title.authors?.length || !title.genres?.length ||
    !(title.altTitles || []).some(alias => normalize(alias) !== normalize(title.title || ''));
  async function directById(title: Title): Promise<CatalogueTitle | undefined> {
    let result: CatalogueTitle | undefined;
    if (positive(title.trackingIds?.anilist)) {
      try {
        const data = await load(`ani:detail:${title.trackingIds!.anilist}`, () =>
          graph(`query($id:Int!){Media(id:$id,type:MANGA){${detailFields}}}`, { id: title.trackingIds!.anilist }));
        const item = data.data?.Media;
        if (item?.id === title.trackingIds!.anilist) {
          const found = ani(item);
          if (compatible(found, title)) result = found;
        }
      } catch { /* MAL may still respond. */ }
    }
    if (needsMetadata(result || {}) &&
        positive(title.trackingIds?.mal)) {
      try {
        const data = await load(`mal:detail:${title.trackingIds!.mal}`, () =>
          json(`https://api.jikan.moe/v4/manga/${title.trackingIds!.mal}/full`));
        const item = data.data;
        if (item?.mal_id === title.trackingIds!.mal) {
          const found = mal(item);
          if (compatible(found, title)) result = result ? fillMissing(result, found) : found;
        }
      } catch { /* No reliable title metadata can be established. */ }
    }
    return result;
  }
  async function findMatch(title: Title): Promise<CatalogueTitle | undefined> {
    if (positive(title.trackingIds?.anilist) || positive(title.trackingIds?.mal)) {
      const exact = await bakaByIds(title);
      if (exact) return exact;
      const direct = await directById(title);
      if (direct) return direct;
    }
    // Without verified IDs, use only unambiguous title/alias matches in the same medium.
    const queries = [...new Set([title.title, ...(title.altTitles || []).slice(0, 1)])].filter(Boolean);
    try {
      const result = choose(await search(title.title, 'mangabaka'), title);
      if (result) return result;
    } catch { /* Independent catalogues remain available. */ }
    for (const query of queries) {
      try { const result = choose(await search(query, 'anilist'), title); if (result) return result; }
      catch { break; }
    }
    try { return choose(await search(title.title, 'mal'), title); }
    catch { return undefined; }
  }
  async function match(title: Title): Promise<CatalogueTitle | undefined> {
    const result = await load(`match:${JSON.stringify([title.title, title.altTitles, title.format, title.year, title.trackingIds])}`, async () => ({ title: await findMatch(title) }));
    return result.title;
  }
  /** Enrich a discovery card without changing its identity or any saved reading-source ID. */
  async function enrich(source: Catalogue, id: number, title: Title): Promise<CatalogueTitle | undefined> {
    let primary: CatalogueTitle | undefined;
    if (source === 'mangabaka') {
      try { primary = await bakaDetail(id); }
      catch { /* A cached card may still have tracker IDs for fallback. */ }
    }
    const known: Title = {
      ...title,
      trackingIds: {
        ...title.trackingIds,
        ...(source === 'anilist' ? { anilist: id } : {}),
        ...(source === 'mal' ? { mal: id } : {}),
      },
    };
    if (primary && !compatible(primary, known)) primary = undefined;
    primary = primary || await bakaByIds(known);
    if (primary && !needsMetadata(primary)) return primary;
    const fallback = await directById({ ...known, trackingIds: {
      anilist: known.trackingIds?.anilist || primary?.trackingIds.anilist,
      mal: known.trackingIds?.mal || primary?.trackingIds.mal,
    } });
    return primary ? fillMissing(primary, fallback) : fallback || await findMatch(known);
  }
  async function artwork(anilist:number):Promise<string|undefined> {
    const result=await load(`artwork:${anilist}`,async()=>{
      const data=await graph('query($id:Int!){Media(id:$id,type:MANGA){id bannerImage relations{edges{relationType node{type bannerImage isAdult}}}}}',{id:anilist});
      const media=data.data?.Media;
      if(media?.id!==anilist)return {url:undefined};
      const adaptation=media.relations?.edges?.find((edge:any)=>edge.relationType==='ADAPTATION' && edge.node?.type==='ANIME' && !edge.node.isAdult && edge.node.bannerImage);
      return {url:cover(media.bannerImage || adaptation?.node.bannerImage)};
    });
    return result.url;
  }
  return { browse, search, match, enrich, artwork };
}
