import type {
  Chapter,
  ChapterContent,
  ContentFormat,
  Provider,
  SearchOptions,
  Title,
  TitleDetail,
} from '../../shared/types.js';
import { mediaUrl, ProviderError, sourceJson } from './http.js';
import { sortChapters } from '../../shared/chapters';

const API = 'https://api.mangadex.org';
type Relationship = { id: string; type: string; attributes?: { name?: string; fileName?: string } };
type Manga = {
  id: string;
  attributes: {
    title: Record<string, string>;
    altTitles?: Record<string, string>[];
    description?: Record<string, string>;
    originalLanguage?: string;
    availableTranslatedLanguages?: string[];
    status?: string;
    year?: number;
    updatedAt?: string;
    links?: Record<string,string>;
    tags?: { id: string; attributes: { name: Record<string, string> } }[];
  };
  relationships?: Relationship[];
};
type MangaChapter = {
  id: string;
  attributes: {
    title?: string;
    chapter?: string;
    volume?: string;
    translatedLanguage?: string;
    publishAt?: string;
    externalUrl?: string | null;
    pages?: number;
    isUnavailable?: boolean;
  };
  relationships?: Relationship[];
};
type List<T> = { data: T[]; total: number; offset: number; limit: number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkedId(id: string) {
  if (!UUID.test(id)) throw new ProviderError('Invalid MangaDex identifier.', 400);
  return id;
}
function english(record?: Record<string, string>): string {
  return record?.en || Object.values(record ?? {}).find(Boolean) || '';
}
function sourceLink(value?:string):string|undefined {
  try{const url=new URL(value||'');if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port)return url.href;}catch{/* missing/invalid source metadata */}
}
function trackerId(value?:string){return value&&/^\d{1,8}$/.test(value)&&Number(value)>0?Number(value):undefined;}
function publisher(url:string){const host=new URL(url).hostname.replace(/^www\./,'');return ({'webtoons.com':'WEBTOON','tapas.io':'Tapas','tappytoon.com':'Tappytoon','comic.naver.com':'NAVER WEBTOON'} as Record<string,string>)[host]||host;}
function apiUrl(path: string, params?: URLSearchParams) {
  return `${API}${path}${params?.size ? `?${params}` : ''}`;
}

export function mapManga(manga: Manga): Title {
  const a = manga.attributes;
  const cover = manga.relationships?.find((r) => r.type === 'cover_art')?.attributes?.fileName;
  const language = a.originalLanguage ?? 'ja';
  const format: ContentFormat =
    language === 'ko' ? 'manhwa' : language.startsWith('zh') ? 'manhua' : 'manga';
  return {
    id: `mangadex:${manga.id}`,
    providerId: 'mangadex',
    sourceId: manga.id,
    title: a.title.en || a.altTitles?.find(t=>t.en)?.en || english(a.title) || 'Untitled',
    altTitles: (a.altTitles ?? []).flatMap(Object.values),
    description: english(a.description),
    ...(cover
      ? {
          coverUrl: mediaUrl(
            `https://uploads.mangadex.org/covers/${encodeURIComponent(manga.id)}/${encodeURIComponent(cover)}.256.jpg`,
          ),
        }
      : {}),
    format,
    authors: [
      ...new Set(
        (manga.relationships ?? [])
          .filter((r) => ['author', 'artist'].includes(r.type))
          .map((r) => r.attributes?.name)
          .filter((name): name is string => Boolean(name)),
      ),
    ],
    genres: (a.tags ?? []).map((t) => english(t.attributes.name)),
    languages: a.availableTranslatedLanguages?.filter(Boolean) ?? [language],
    status: a.status ?? 'unknown',
    ...(a.year ? { year: a.year } : {}),
    url: `https://mangadex.org/title/${manga.id}`,
    updatedAt: a.updatedAt,
    trackingIds:{anilist:trackerId(a.links?.al),mal:trackerId(a.links?.mal)},
    readingLinks:[...(sourceLink(a.links?.engtl)?[{label:`English edition on ${publisher(sourceLink(a.links?.engtl)!)}`,url:sourceLink(a.links?.engtl)!,language:'en'}]:[]),...(sourceLink(a.links?.raw)?[{label:`Original edition on ${publisher(sourceLink(a.links?.raw)!)}`,url:sourceLink(a.links?.raw)!,language}]:[])],
  };
}

export function mapMangaChapter(chapter: MangaChapter, titleId?: string): Chapter {
  const a = chapter.attributes;
  const sourceTitle = chapter.relationships?.find((r) => r.type === 'manga')?.id;
  const numeric = a.chapter ? Number(a.chapter) : undefined;
  return {
    id: `mangadex:${chapter.id}`,
    sourceId: chapter.id,
    titleId: titleId || `mangadex:${sourceTitle ?? ''}`,
    title: [a.chapter ? `Chapter ${a.chapter}` : 'Oneshot', a.title].filter(Boolean).join(' — '),
    ...(Number.isFinite(numeric) ? { number: numeric } : {}),
    volume: a.volume || undefined,
    language: a.translatedLanguage ?? 'en',
    group:
      chapter.relationships
        ?.filter((r) => r.type === 'scanlation_group')
        .map((r) => r.attributes?.name)
        .filter(Boolean)
        .join(', ') || undefined,
    publishedAt: a.publishAt,
    readable: !a.externalUrl && !a.isUnavailable && (a.pages === undefined || a.pages > 0),
    externalUrl: a.externalUrl && /^https:\/\//i.test(a.externalUrl) ? a.externalUrl : undefined,
    unavailableReason: a.externalUrl ? 'Read on the linked website' : a.isUnavailable || a.pages===0 ? 'Pages are unavailable on MangaDex' : undefined,
    offlineAllowed: false,
  };
}

async function metadata(sourceId:string):Promise<Title>{
  checkedId(sourceId);const params=new URLSearchParams();['cover_art','author','artist'].forEach(v=>params.append('includes[]',v));
  return mapManga((await sourceJson<{data:Manga}>(apiUrl(`/manga/${sourceId}`,params))).data);
}
export const mangadex: Provider = {
  metadata,
  info: {
    id: 'mangadex',
    name: 'MangaDex',
    description:
      'Community comic catalogue and available chapters through the official MangaDex API. Some licensed chapters are unavailable.',
    url: 'https://mangadex.org',
    languages: ['en', 'ja', 'ko', 'zh', 'zh-hk', 'es', 'fr', 'de', 'it', 'pt-br', 'ru'],
    formats: ['manga', 'manhwa', 'manhua', 'webtoon'],
    supportsOffline: false,
    enabled: false,
    priority: 10,
    language: 'en',
  },
  async search(options: SearchOptions) {
    if (options.format === 'novel') return { titles: [], hasMore: false };
    const page = Math.max(1, Math.min(options.page ?? 1, 400));
    const params = new URLSearchParams({
      limit: '24',
      offset: String((page - 1) * 24),
      'includes[]': 'cover_art',
      'contentRating[]': 'safe',
      hasAvailableChapters: 'true',
    });
    params.append('includes[]', 'author');
    params.append('includes[]', 'artist');
    params.append('contentRating[]', 'suggestive');
    if (options.query?.trim()) params.set('title', options.query.trim().slice(0, 200));
    if (options.language) params.set('availableTranslatedLanguage[]', options.language);
    if (options.format === 'manhwa') params.set('originalLanguage[]', 'ko');
    if (options.format === 'manhua') {
      params.append('originalLanguage[]', 'zh');
      params.append('originalLanguage[]', 'zh-hk');
    }
    if (options.format === 'manga') params.set('originalLanguage[]', 'ja');
    if (options.year) params.set('year', String(options.year));
    if (['ongoing', 'completed', 'hiatus', 'cancelled'].includes(options.status ?? ''))
      params.set('status[]', options.status!);
    if (options.genre || options.format === 'webtoon') {
      const tags = await sourceJson<{
        data: { id: string; attributes: { name: Record<string, string> } }[];
      }>(apiUrl('/manga/tag'), 60 * 60_000, options.signal);
      const requested = [
        options.genre,
        options.format === 'webtoon' ? 'Long Strip' : undefined,
      ].filter(Boolean);
      for (const name of requested) {
        const tag = tags.data.find(
          (t) => english(t.attributes.name).toLowerCase() === name!.toLowerCase(),
        );
        if (!tag) return { titles: [], hasMore: false };
        params.append('includedTags[]', tag.id);
      }
    }
    const order =
      options.sort === 'latest'
        ? 'latestUploadedChapter'
        : options.sort === 'rating'
          ? 'rating'
          : options.query && !options.sort
            ? 'relevance'
            : 'followedCount';
    params.set(`order[${order}]`, 'desc');
    const data = await sourceJson<List<Manga>>(apiUrl('/manga', params), undefined, options.signal);
    return {
      titles: data.data.map(mapManga),
      hasMore: data.offset + data.limit < Math.min(data.total, 10_000),
    };
  },
  async detail(sourceId: string, language = 'en'): Promise<TitleDetail> {
    const title = await metadata(sourceId);
    const feed = new URLSearchParams({
      limit: '500',
      offset: '0',
      'translatedLanguage[]': language,
      'order[volume]': 'asc',
      'order[chapter]': 'asc',
      'includes[]': 'scanlation_group',
      includeFutureUpdates: '0',
      includeEmptyPages: '1',
      includeExternalUrl: '1',
      'contentRating[]': 'safe',
    });
    feed.append('contentRating[]', 'suggestive');
    const chapters: Chapter[] = [];
    let total = 1;
    while (chapters.length < total && chapters.length < 10_000) {
      feed.set('offset', String(chapters.length));
      const part = await sourceJson<List<MangaChapter>>(apiUrl(`/manga/${sourceId}/feed`, feed));
      total = part.total;
      if (!part.data.length) break;
      chapters.push(...part.data.map((ch) => mapMangaChapter(ch, title.id)));
    }
    return { title, chapters: sortChapters(chapters) };
  },
  async content(sourceId: string, titleId?: string): Promise<ChapterContent> {
    checkedId(sourceId);
    const metadata = await sourceJson<{ data: MangaChapter }>(
      apiUrl(`/chapter/${sourceId}`, new URLSearchParams({ 'includes[]': 'scanlation_group' })),
    );
    const chapter = mapMangaChapter(metadata.data);
    if (titleId && chapter.titleId !== titleId)
      throw new ProviderError('This chapter belongs to a different title.', 400);
    if (!chapter.readable)
      throw new ProviderError(
        'This chapter is hosted externally or is unavailable for in-app reading.',
        404,
      );
    const data = await sourceJson<{
      baseUrl: string;
      chapter: { hash: string; data: string[]; dataSaver: string[] };
    }>(apiUrl(`/at-home/server/${sourceId}`), 60_000);
    if (!data.chapter?.data?.length)
      throw new ProviderError('No readable pages are available for this chapter.', 404);
    const pages = data.chapter.data.map((file) => ({
      url: mediaUrl(
        `${data.baseUrl}/data/${encodeURIComponent(data.chapter.hash)}/${encodeURIComponent(file)}`,
      ),
    }));
    return { kind: 'images', chapter, pages };
  },
};
