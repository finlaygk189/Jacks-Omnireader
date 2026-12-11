import type { ComicRuntime } from './comic-runtime';
import { ProviderError } from './providers/http';

export type NativeManga = {
  id: number;
  sourceId: string;
  title: string;
  initialized?: boolean;
  thumbnailUrl?: string;
  author?: string;
  artist?: string;
  description?: string;
  genre?: string[];
  status?: string;
  realUrl?: string;
  url?: string;
  chaptersLastFetchedAt?: number;
};
export type NativeChapter = {
  id: number;
  mangaId: number;
  index: number;
  name: string;
  chapterNumber: number;
  scanlator?: string;
  uploadDate?: number;
  pageCount?: number;
};
export type NativeSnapshot = { manga: NativeManga; chapters: NativeChapter[] };
const mangaFields =
  'id sourceId title initialized thumbnailUrl author artist description genre status realUrl url chaptersLastFetchedAt';
const chapterFields =
  'id mangaId index:sourceOrder name chapterNumber scanlator uploadDate pageCount';

/** GraphQL database reads never initialise a title or scrape its website. REST
 * getManga(false) and getChapterList(false) do, when their stored data is empty. */
export async function readComicSnapshot(
  runtime: ComicRuntime,
  mangaId: number,
  sourceId: string,
  chapters: boolean,
): Promise<NativeSnapshot> {
  const result = await runtime.json('/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query OmniReaderSnapshot($id:Int!,$chapters:Boolean!){manga(id:$id){${mangaFields} chapters @include(if:$chapters){nodes{${chapterFields}}}}}`,
      variables: { id: mangaId, chapters },
    }),
  });
  if (result?.errors?.length || !result?.data?.manga)
    throw new ProviderError(
      'The comic engine could not read this saved title. Check that it is up to date.',
    );
  const manga = result.data.manga;
  const list = chapters ? manga.chapters?.nodes : [];
  return validateSnapshot(mangaId, sourceId, manga, list);
}

/** One extension update lets current Keiyoushi sources share a navigation for
 * details and chapters instead of opening the same website in two browser runs. */
export async function refreshComicSnapshot(
  runtime: ComicRuntime,
  snapshot: NativeSnapshot,
  sourceId: string,
  metadata: boolean,
): Promise<NativeSnapshot> {
  const result = await runtime.json('/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Large catalogues are deliberately paced by their extension. A short
    // deadline discards a healthy full walk; the UI polls this shared job.
    signal: AbortSignal.timeout(10 * 60_000),
    body: JSON.stringify({
      query: `mutation OmniReaderRefresh($id:Int!,$metadata:Boolean!){fetchMangaAndChapters(input:{id:$id,fetchManga:$metadata,fetchChapters:true}){manga{${mangaFields}} chapters{${chapterFields}}}}`,
      variables: { id: snapshot.manga.id, metadata },
    }),
  });
  // The engine can return OLD data alongside errors. Never label that as a
  // successful refresh or replace the last good list with a partial result.
  if (result?.errors?.length) {
    const error = JSON.stringify(result.errors);
    if (/Stub!|UnsupportedOperation|not implemented/i.test(error))
      throw new ProviderError(
        'This extension needs an embedded browser function the engine does not support. Update the engine or choose another installed source.',
      );
    if (/captcha|cloudflare|HTTP.*403|verify.*human/i.test(error))
      throw new ProviderError(
        'This website refused access or needs browser verification. Try another source or its website.',
      );
    throw new ProviderError(
      'This source could not refresh its chapters. Try again or use another installed source.',
    );
  }
  const payload = result?.data?.fetchMangaAndChapters;
  return validateSnapshot(snapshot.manga.id, sourceId, payload?.manga, payload?.chapters);
}

/** Cheap stable-ID lookup while a background update can reorder chapter indices. */
export async function readComicChapter(
  runtime: ComicRuntime,
  mangaId: number,
  chapterId: number,
): Promise<NativeChapter> {
  const result = await runtime.json('/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query OmniReaderChapter($id:Int!){chapter(id:$id){${chapterFields}}}`,
      variables: { id: chapterId },
    }),
  });
  const chapter = result?.data?.chapter;
  if (
    result?.errors?.length ||
    chapter?.id !== chapterId ||
    chapter?.mangaId !== mangaId ||
    !Number.isInteger(chapter?.index) ||
    chapter.index < 0
  )
    throw new ProviderError('This chapter is no longer available for this title.', 404);
  return chapter;
}

/** Resolve pages by immutable chapter ID, never a cached source-order index. */
export async function fetchComicPages(
  runtime: ComicRuntime,
  mangaId: number,
  chapterId: number,
): Promise<NativeChapter> {
  const result = await runtime.json('/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(300_000),
    body: JSON.stringify({
      query: `mutation OmniReaderPages($id:Int!){fetchChapterPages(input:{chapterId:$id}){chapter{${chapterFields}}}}`,
      variables: { id: chapterId },
    }),
  });
  const chapter = result?.data?.fetchChapterPages?.chapter;
  if (
    result?.errors?.length ||
    !chapter ||
    typeof chapter.name !== 'string' ||
    chapter.id !== chapterId ||
    chapter.mangaId !== mangaId ||
    !Number.isInteger(chapter.index) ||
    chapter.index < 0 ||
    !Number.isInteger(chapter.pageCount) ||
    chapter.pageCount < 1 ||
    chapter.pageCount > 5000
  )
    throw new ProviderError(
      'This extension could not load this chapter’s pages. Try again or use another source.',
    );
  return { ...chapter, uploadDate: timestamp(chapter.uploadDate, 1) };
}

function validateSnapshot(
  mangaId: number,
  sourceId: string,
  manga: NativeManga | undefined,
  chapters: NativeChapter[] | undefined,
): NativeSnapshot {
  if (!manga || manga.id !== mangaId || String(manga.sourceId) !== sourceId)
    throw new ProviderError('This book belongs to a different comic source.', 400);
  if (
    !Array.isArray(chapters) ||
    chapters.length > 30000 ||
    chapters.some(
      (ch) =>
        !Number.isInteger(ch.id) ||
        ch.id < 1 ||
        ch.mangaId !== mangaId ||
        !Number.isInteger(ch.index) ||
        ch.index < 0 ||
        typeof ch.name !== 'string',
    )
  )
    throw new ProviderError('The comic engine returned an invalid chapter list.');
  // Suwayomi GraphQL Long values are strings; REST used numbers. Normalise
  // timestamps explicitly, while source IDs must remain exact strings.
  return {
    manga: { ...manga, chaptersLastFetchedAt: timestamp(manga.chaptersLastFetchedAt, 1000) },
    chapters: chapters.map((ch) => ({ ...ch, uploadDate: timestamp(ch.uploadDate, 1) })),
  };
}

function timestamp(value: unknown, scale: number): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number * scale <= 8.64e15 ? number : undefined;
}
