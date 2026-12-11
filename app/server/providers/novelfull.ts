import { load } from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import type { Provider, Title, TitleDetail } from '../../shared/types';
import { sourceText, mediaUrl, ProviderError } from './http';
import { BoundedCache } from './bounded-cache';
const origin = 'https://novelfull.net';
const cache = new BoundedCache<TitleDetail>(24 * 1024 * 1024, 50);
const flights = new Map<string, Promise<TitleDetail>>();
const previews = new BoundedCache<Title>(4 * 1024 * 1024, 500);
const slug = (v: string) => {
  if (!/^[a-z0-9][a-z0-9-]{0,180}$/.test(v))
    throw new ProviderError('Invalid novel identifier.', 400);
  return v;
};
function book($: ReturnType<typeof load>, value: string): Title {
  const name = $('h1.tit').first().text().trim() || $('h1').first().text().trim();
  const image = $('meta[property="og:image"]').attr('content');
  let coverUrl: string | undefined;
  try {
    if (image) coverUrl = mediaUrl(new URL(image, origin).href);
  } catch {
    /* missing cover */
  }
  return {
    id: `novelfull:${value}`,
    providerId: 'novelfull',
    sourceId: value,
    title: name,
    format: 'novel',
    authors: $('a[href*="/author/"]')
      .map((_, a) => $(a).text().trim())
      .get(),
    genres: $('a[href*="/genre/"]')
      .map((_, a) => $(a).text().trim())
      .get(),
    languages: ['en'],
    status: 'unknown',
    description:
      $('.desc-text').text().trim() || $('meta[property="og:description"]').attr('content') || '',
    url: `${origin}/${value}.html`,
    coverUrl,
  };
}
async function detail(value: string): Promise<TitleDetail> {
  slug(value);
  const saved = cache.get(value);
  if (saved) return saved;
  const pending = flights.get(value);
  if (pending) return pending;
  if (flights.size >= 8)
    throw new ProviderError('Too many novels are loading. Try again shortly.', 429);
  const task = (async () => {
    const first = await sourceText(`${origin}/${value}.html`);
    const $ = load(first);
    const title = book($, value);
    if (!title.title || !$('#list-chapter a').length)
      throw new ProviderError('This novel has no chapters listed at the source.', 404);
    const pages = Math.max(
      1,
      ...$('a[href*="?page="]')
        .map(
          (_, a) =>
            Number(
              $(a)
                .attr('href')
                ?.match(/[?&]page=(\d+)/)?.[1],
            ) || 1,
        )
        .get(),
    );
    if (pages > 150)
      throw new ProviderError(
        'This novel catalogue is too large. Open the source for its complete list.',
        413,
      );
    const documents = [first];
    for (let page = 2; page <= pages; page += 3)
      documents.push(
        ...(await Promise.all(
          Array.from({ length: Math.min(3, pages - page + 1) }, (_, n) =>
            sourceText(`${origin}/${value}.html?page=${page + n}`),
          ),
        )),
      );
    const chapters = new Map<string, TitleDetail['chapters'][number]>();
    for (const html of documents) {
      const doc = load(html);
      doc('#list-chapter a[href]').each((_, a) => {
        const path = doc(a).attr('href') || '';
        const match = new RegExp(`^/${value}/([a-z0-9-]+)\\.html$`).exec(path);
        if (!match) return;
        const sourceId = `${value}.${match[1]}`;
        const name = doc(a).text().trim();
        const number = Number(name.match(/chapter\s*(\d+(?:\.\d+)?)/i)?.[1]);
        chapters.set(sourceId, {
          id: `novelfull:${sourceId}`,
          sourceId,
          titleId: title.id,
          title: name,
          ...(Number.isFinite(number) ? { number } : {}),
          language: 'en',
          readable: true,
          offlineAllowed: false,
        });
      });
    }
    const result = {
      title,
      chapters: [...chapters.values()].sort(
        (a, b) =>
          (a.number ?? Infinity) - (b.number ?? Infinity) ||
          a.title.localeCompare(b.title, undefined, { numeric: true }),
      ),
    };
    cache.set(value, result, 300000, Buffer.byteLength(JSON.stringify(result)));
    return result;
  })().finally(() => flights.delete(value));
  flights.set(value, task);
  return task;
}
export const novelfull: Provider = {
  info: {
    id: 'novelfull',
    name: 'NovelFull',
    description:
      'Translated light novels and web novels, with chapter lists and in-app text reading. Availability depends on the source.',
    url: origin,
    languages: ['en'],
    formats: ['novel'],
    language: 'en',
    enabled: false,
    priority: 14,
    supportsOffline: false,
  },
  async search(options) {
    if (options.format && options.format !== 'novel') return { titles: [], hasMore: false };
    const params = new URLSearchParams({
      keyword: options.query || '',
      page: String(options.page || 1),
    });
    const $ = load(
      await sourceText(
        options.query
          ? `${origin}/search?${params}`
          : `${origin}/most-popular?page=${options.page || 1}`,
        options.signal,
      ),
    );
    const found = new Map<string, Title>();
    $('h3.tit a[href$=".html"], h2.tit a[href$=".html"]').each((_, a) => {
      const path = $(a).attr('href') || '';
      const match = /^\/([a-z0-9][a-z0-9-]*)\.html$/.exec(path);
      const title = $(a).attr('title') || $(a).text().trim();
      if (!match || !title || title.length < 2) return;
      const value = match[1];
      if (found.has(value)) return;
      const image = $(a).find('img').attr('src');
      let coverUrl: string | undefined;
      try {
        if (image) coverUrl = mediaUrl(new URL(image, origin).href);
      } catch {
        /* no cover */
      }
      found.set(value, {
        id: `novelfull:${value}`,
        providerId: 'novelfull',
        sourceId: value,
        title,
        format: 'novel',
        description: '',
        authors: [],
        genres: [],
        languages: ['en'],
        status: 'unknown',
        url: new URL(path, origin).href,
        coverUrl,
      });
    });
    const titles = [...found.values()];
    for (const title of titles)
      previews.set(title.sourceId, title, 300000, Buffer.byteLength(JSON.stringify(title)));
    return { titles, hasMore: $('a[rel="next"]').length > 0 };
  },
  detail,
  preview: (value) => previews.get(value),
  async metadata(value) {
    return previews.get(value) || (await detail(value)).title;
  },
  async content(value, titleId) {
    const [novel, chapter, extra] = value.split('.');
    slug(novel);
    slug(chapter);
    if (extra || (titleId && titleId !== `novelfull:${novel}`))
      throw new ProviderError('This chapter belongs to another novel.', 400);
    const saved = await detail(novel);
    const info = saved.chapters.find((c) => c.sourceId === value);
    if (!info) throw new ProviderError('Chapter not listed for this novel.', 404);
    const $ = load(await sourceText(`${origin}/${novel}/${chapter}.html`));
    const html = $('#chapter-content').first().html();
    if (!html) throw new ProviderError('The source did not return readable chapter text.');
    return {
      kind: 'text',
      chapter: info,
      html: sanitizeHtml(html, {
        allowedTags: sanitizeHtml.defaults.allowedTags,
        allowedAttributes: {},
      }),
    };
  },
};
