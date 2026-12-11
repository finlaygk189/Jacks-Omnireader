import type { Provider, Title } from '../../shared/types';
import { sourceJson, mediaUrl, ProviderError } from './http';
const id = (value: string) => {
  if (!/^[1-9]\d{0,8}$/.test(value)) throw new ProviderError('Invalid novel identifier.', 400);
  return value;
};
export function novelTitle(book: any): Title {
  const cover =
    book.image &&
    !book.image.nsfw &&
    !book.image.spoiler &&
    /^[\w.-]+\.\w+$/.test(book.image.filename)
      ? mediaUrl(`https://images.ranobedb.org/${book.image.filename}`)
      : undefined;
  const links: NonNullable<Title['readingLinks']> = [];
  for (const release of book.releases || []) {
    if (release.lang !== 'en' || release.hidden) continue;
    for (const field of ['website', 'bookwalker', 'amazon', 'rakuten']) {
      try {
        const url = new URL(release[field]);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          links.some((link) => link.url === url.href)
        )
          continue;
        links.push({
          label: `English edition on ${url.hostname.replace(/^www\./, '')}`,
          url: url.href,
          language: 'en',
        });
      } catch {
        /* no published link */
      }
    }
  }
  return {
    id: `ranobedb:${book.id}`,
    providerId: 'ranobedb',
    sourceId: String(book.id),
    title: book.title,
    altTitles: book.title_orig && book.title_orig !== book.title ? [book.title_orig] : [],
    coverUrl: cover,
    description:
      book.description ||
      'Light-novel catalogue entry. Open an available edition link or import your own book to read.',
    format: 'novel',
    authors: [
      ...new Set<string>(
        (book.editions || []).flatMap((edition: any) =>
          (edition.staff || [])
            .filter((staff: any) => staff.role_type === 'author')
            .map((staff: any) => staff.romaji || staff.name),
        ),
      ),
    ],
    genres: (book.series?.tags || []).map((tag: any) => tag.name),
    languages: ['en'],
    status: 'unknown',
    url: `https://ranobedb.org/book/${book.id}`,
    readingLinks: links.slice(0, 10),
  };
}
async function metadata(value: string) {
  const data = await sourceJson<any>(`https://ranobedb.org/api/v0/book/${id(value)}`);
  if (!data.book) throw new ProviderError('Novel not found.', 404);
  return novelTitle(data.book);
}
export const ranobedb: Provider = {
  info: {
    id: 'ranobedb',
    name: 'RanobeDB',
    description:
      'Modern light-novel discovery, English titles and available edition links. Catalogue only; import owned books for in-app reading.',
    url: 'https://ranobedb.org',
    languages: ['en'],
    formats: ['novel'],
    language: 'en',
    enabled: true,
    priority: 15,
    supportsOffline: false,
  },
  async search(options) {
    if (options.format && options.format !== 'novel') return { titles: [], hasMore: false };
    const params = new URLSearchParams({
      lang: 'en',
      limit: '24',
      page: String(options.page || 1),
    });
    if (options.query) params.set('q', options.query);
    const data = await sourceJson<any>(`https://ranobedb.org/api/v0/books?${params}`, undefined, options.signal);
    if (!Array.isArray(data.books))
      throw new ProviderError('The novel catalogue returned invalid data.');
    return {
      titles: data.books.filter((b: any) => b.title && !b.image?.nsfw).map(novelTitle),
      hasMore: Number(data.currentPage) < Number(data.totalPages),
    };
  },
  metadata,
  async detail(value) {
    const data = await sourceJson<any>(`https://ranobedb.org/api/v0/book/${id(value)}`);
    if (!data.book) throw new ProviderError('Novel not found.', 404);
    const title = novelTitle(data.book);
    const books = (data.book.series?.books || []).filter((book: any) => book.lang === data.book.lang || String(book.id) === value).map(novelTitle);
    const currentIndex = books.findIndex((book: Title) => book.id === title.id);
    return { title, chapters: [], ...(books.length > 1 && currentIndex >= 0 ? { series: { name: data.book.series.title, books, currentIndex } } : {}) };
  },
  async content() {
    throw new ProviderError(
      'This source provides edition links. Import your book to read it in OmniReader.',
      400,
    );
  },
};
