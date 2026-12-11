import type {
  Chapter,
  ChapterContent,
  Provider,
  SearchOptions,
  Title,
  TitleDetail,
} from '../../shared/types.js';
import { mediaUrl, ProviderError, sourceJson, sourceText, validateRemoteUrl } from './http.js';
import {
  clearOfficialCatalogueCache,
  officialBook,
  searchOfficialCatalogue,
} from './gutenberg-catalogue.js';
import { BoundedCache } from './bounded-cache.js';

export interface GutenbergBook {
  id: number;
  title: string;
  authors: { name: string; birth_year?: number; death_year?: number }[];
  summaries?: string[];
  subjects: string[];
  bookshelves: string[];
  languages: string[];
  copyright: boolean | null;
  media_type: string;
  formats: Record<string, string>;
  download_count?: number;
}
interface BookSection {
  title: string;
  text: string;
}
const sectionCache = new BoundedCache<{ sections: BookSection[]; book: GutenbergBook }>(
  48 * 1024 * 1024,
  12,
);
const sectionInflight = new Map<
  string,
  Promise<{ sections: BookSection[]; book: GutenbergBook }>
>();
let gutendexRetryAt = 0;
export function clearGutenbergCache() {
  sectionCache.clear();
  sectionInflight.clear();
  clearOfficialCatalogueCache();
  gutendexRetryAt = 0;
}

function bookId(value: string): string {
  if (!/^[1-9]\d{0,7}$/.test(value))
    throw new ProviderError('Invalid Gutenberg book identifier.', 400);
  return value;
}
function secureBookUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol === 'http:' && ['www.gutenberg.org', 'gutenberg.org'].includes(url.hostname))
    url.protocol = 'https:';
  // Use the published generated-file location directly. The /ebooks alias may
  // redirect to HTTP (or a malformed URL behind an upstream proxy); never follow
  // a transport downgrade or weaken outbound URL verification.
  const textAlias = /^\/ebooks\/([1-9]\d{0,7})\.txt\.utf-8$/.exec(url.pathname);
  if (textAlias && ['www.gutenberg.org', 'gutenberg.org'].includes(url.hostname))
    url.pathname = `/cache/epub/${textAlias[1]}/pg${textAlias[1]}.txt`;
  return validateRemoteUrl(url.href).href;
}
function textUrl(book: GutenbergBook): string | undefined {
  const preferred =
    book.formats['text/plain; charset=utf-8'] ||
    book.formats['text/plain; charset=us-ascii'] ||
    book.formats['text/plain'];
  if (preferred) return secureBookUrl(preferred);
  const fallback = Object.entries(book.formats).find(
    ([mime, url]) => mime.startsWith('text/plain') && !url.endsWith('.zip'),
  )?.[1];
  return fallback ? secureBookUrl(fallback) : undefined;
}
function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

export function textToHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => `<p>${escapeHtml(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/** Preserve the entire supplied text, including provenance and the Gutenberg licence. */
export function splitGutenbergText(original: string): BookSection[] {
  const text = original.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const headings = [
    ...text.matchAll(/^(?:CHAPTER|CHAP\.|BOOK|PART)\s+(?:[IVXLCDM]+|\d+)(?:[. :—–-].*)?\s*$/gim),
  ];
  if (headings.length < 2) return [{ title: 'Complete text', text }];
  // Gutenberg tables of contents can repeat chapter labels. Ignore the compact listing
  // by keeping the last occurrence of the first heading when repetitions exist.
  const firstLabel = headings[0][0].trim().toLowerCase();
  const repeatedFirst = headings.filter((h) => h[0].trim().toLowerCase() === firstLabel);
  const startAt =
    repeatedFirst.length > 1 ? repeatedFirst[repeatedFirst.length - 1].index! : headings[0].index!;
  const selected = headings.filter((h) => h.index! >= startAt);
  if (selected.length < 2) return [{ title: 'Complete text', text }];
  const sections: BookSection[] = [];
  const preface = text.slice(0, startAt).trim();
  if (preface) sections.push({ title: 'Title page & introduction', text: preface });
  for (let i = 0; i < selected.length; i++) {
    const heading = selected[i];
    sections.push({
      title: heading[0].trim().slice(0, 180),
      text: text.slice(heading.index!, selected[i + 1]?.index ?? text.length).trim(),
    });
  }
  return sections;
}

export function mapGutenbergBook(book: GutenbergBook): Title {
  let coverUrl: string | undefined;
  if (book.formats['image/jpeg']) {
    try {
      coverUrl = mediaUrl(secureBookUrl(book.formats['image/jpeg']));
    } catch {
      /* Cover is optional; never proxy an unreviewed host. */
    }
  }
  return {
    id: `gutenberg:${book.id}`,
    providerId: 'gutenberg',
    sourceId: String(book.id),
    title: book.title,
    description: book.summaries?.join('\n\n') || book.subjects.join(' · '),
    coverUrl,
    format: 'novel',
    authors: book.authors.map((a) => a.name),
    genres: [...new Set([...book.bookshelves, ...book.subjects])].slice(0, 16),
    languages: book.languages,
    status: 'completed',
    url: `https://www.gutenberg.org/ebooks/${book.id}`,
    popularity: book.download_count,
  };
}

async function metadata(id: string): Promise<GutenbergBook> {
  bookId(id);
  let book: GutenbergBook;
  try {
    if (Date.now() < gutendexRetryAt) throw new ProviderError('Catalogue temporarily unavailable.');
    book = await sourceJson<GutenbergBook>(`https://gutendex.com/books/${id}`);
  } catch {
    gutendexRetryAt = Date.now() + 10 * 60_000;
    book = await officialBook(id);
  }
  if (book.copyright !== false)
    throw new ProviderError('This book is not marked public domain by the catalogue.', 403);
  if (book.media_type !== 'Text')
    throw new ProviderError('This catalogue entry is not a text book.', 415);
  return book;
}

async function loadBook(id: string): Promise<{ sections: BookSection[]; book: GutenbergBook }> {
  bookId(id);
  const existing = sectionCache.get(id);
  if (existing) return existing;
  const pending = sectionInflight.get(id);
  if (pending) return pending;
  if (sectionInflight.size >= 8)
    throw new ProviderError('Several books are loading. Please retry in a moment.', 429);
  const request = (async () => {
    const book = await metadata(id);
    const url = textUrl(book);
    if (!url)
      throw new ProviderError('This book does not have an available plain-text edition.', 404);
    let text: string;
    try {
      text = await sourceText(url);
    } catch (error) {
      // Gutenberg's RDF may retain a stale /ebooks/*.txt.utf-8 alias while its
      // published generated text remains available at the canonical cache path.
      if (!(error instanceof ProviderError) || error.status !== 404) throw error;
      text = await sourceText(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`);
    }
    if (text.trim().length < 50) throw new ProviderError('The source returned an empty book.');
    const sections = splitGutenbergText(text);
    const result = { sections, book };
    sectionCache.set(id, result, 30 * 60_000, text.length * 2 + JSON.stringify(book).length * 2);
    return result;
  })();
  sectionInflight.set(id, request);
  try {
    return await request;
  } finally {
    sectionInflight.delete(id);
  }
}

function chapterFor(book: GutenbergBook, section: BookSection, index: number): Chapter {
  return {
    id: `gutenberg:${book.id}-${index}`,
    sourceId: `${book.id}-${index}`,
    titleId: `gutenberg:${book.id}`,
    title: section.title,
    number: index + 1,
    language: book.languages[0] || 'en',
    readable: true,
    offlineAllowed: book.copyright === false,
  };
}

export const gutenberg: Provider = {
  info: {
    id: 'gutenberg',
    name: 'Project Gutenberg',
    description:
      'Books from Gutendex with the official machine-readable catalogue as a fallback. Copyright is checked before reading and is based on US law; check your local law before downloading.',
    url: 'https://www.gutenberg.org',
    languages: ['en', 'fr', 'de', 'es', 'it', 'pt', 'ja', 'zh', 'nl'],
    formats: ['novel'],
    supportsOffline: true,
    enabled: true,
    priority: 20,
    language: 'en',
  },
  async search(options: SearchOptions) {
    if (options.format && options.format !== 'novel') return { titles: [], hasMore: false };
    // Gutendex has no publication-year/rating filter; don't invent missing metadata.
    if (options.year || (options.status && options.status !== 'completed'))
      return { titles: [], hasMore: false };
    const params = new URLSearchParams({
      copyright: 'false',
      mime_type: 'text/plain',
      page: String(Math.max(1, options.page ?? 1)),
    });
    if (options.query?.trim()) params.set('search', options.query.trim().slice(0, 200));
    if (options.language) params.set('languages', options.language);
    if (options.genre) params.set('topic', options.genre);
    params.set('sort', options.sort === 'latest' ? 'descending' : 'popular');
    try {
      if (Date.now() < gutendexRetryAt)
        throw new ProviderError('Catalogue temporarily unavailable.');
      const result = await sourceJson<{
        count: number;
        next: string | null;
        results: GutenbergBook[];
      }>(`https://gutendex.com/books/?${params}`, undefined, options.signal);
      return {
        titles: result.results
          .filter((book) => book.copyright === false && book.media_type === 'Text')
          .map(mapGutenbergBook),
        hasMore: Boolean(result.next),
      };
    } catch {
      options.signal?.throwIfAborted();
      gutendexRetryAt = Date.now() + 10 * 60_000;
      const result = await searchOfficialCatalogue(options);
      return { titles: result.books.map(mapGutenbergBook), hasMore: result.hasMore };
    }
  },
  async detail(sourceId: string): Promise<TitleDetail> {
    const { book, sections } = await loadBook(sourceId);
    return {
      title: mapGutenbergBook(book),
      chapters: sections.map((section, i) => chapterFor(book, section, i)),
    };
  },
  async content(sourceId: string, titleId?: string): Promise<ChapterContent> {
    const match = /^([1-9]\d{0,7})-(\d{1,5})$/.exec(sourceId);
    if (!match) throw new ProviderError('Invalid Gutenberg chapter identifier.', 400);
    if (titleId && titleId !== `gutenberg:${match[1]}`)
      throw new ProviderError('This chapter belongs to a different book.', 400);
    const { book, sections } = await loadBook(match[1]);
    const index = Number(match[2]);
    const section = sections[index];
    if (!section) throw new ProviderError('This chapter no longer exists in this edition.', 404);
    return {
      kind: 'text',
      chapter: chapterFor(book, section, index),
      text: section.text,
      html: textToHtml(section.text),
    };
  },
};
