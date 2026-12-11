import { XMLParser } from 'fast-xml-parser';
import type { SearchOptions } from '../../shared/types.js';
import type { GutenbergBook } from './gutenberg.js';
import { ProviderError, sourceCatalogue } from './http.js';
import { BoundedCache } from './bounded-cache.js';
import { SharedAbortableFlights } from '../search-flight';

interface CatalogueRow {
  id: number;
  title: string;
  language: string[];
  authors: string[];
  subjects: string[];
  shelves: string[];
  search: string;
}
let catalogue: { expires: number; rows: CatalogueRow[] } | undefined;
const catalogueFlights = new SharedAbortableFlights<CatalogueRow[]>();
const bookCache = new BoundedCache<GutenbergBook>(8 * 1024 * 1024, 250);

export function clearOfficialCatalogueCache() {
  catalogue = undefined;
  catalogueFlights.clear();
  bookCache.clear();
}
const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** RFC 4180 fields, including quoted multiline titles and doubled quote escapes. */
export function parseCatalogueCsv(csv: string): CatalogueRow[] {
  const records: CatalogueRow[] = [];
  let header: string[] | undefined;
  const acceptRow = (r: string[]) => {
    if (!r.some(Boolean)) return;
    if (!header) {
      header = r;
      if (r[0] !== 'Text#' || r[3] !== 'Title' || r[8] !== 'Bookshelves')
        throw new ProviderError('The official book catalogue format has changed.');
      return;
    }
    if (r.length < 9 || r[1] !== 'Text' || !/^[1-9]\d{0,7}$/.test(r[0])) return;
    records.push({
      id: Number(r[0]),
      title: r[3].replace(/\s+/g, ' ').trim(),
      language: r[4].split(';').map((x) => x.trim()),
      authors: r[5]
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean),
      subjects: r[6]
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean),
      shelves: r[8]
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean),
      search: normalize(`${r[3]} ${r[5]}`),
    });
  };
  let row: string[] = [],
    field = '',
    quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === '"') {
      if (quoted && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || field === '') quoted = !quoted;
      else field += char;
    } else if (char === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && csv[i + 1] === '\n') i++;
      row.push(field);
      acceptRow(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (quoted) throw new ProviderError('The official book catalogue is incomplete.');
  if (field || row.length) {
    row.push(field);
    acceptRow(row);
  }
  if (!header) throw new ProviderError('The official book catalogue format has changed.');
  return records;
}

async function officialCatalogue(signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (catalogue && catalogue.expires > Date.now()) return catalogue.rows;
  return catalogueFlights.run('catalogue', signal, async sharedSignal => {
    const csv = await sourceCatalogue('https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv', sharedSignal);
    sharedSignal.throwIfAborted();
    const rows = parseCatalogueCsv(csv);
    sharedSignal.throwIfAborted();
    if (!rows.length)
      throw new ProviderError('The official book catalogue contains no readable titles.');
    catalogue = { expires: Date.now() + 24 * 60 * 60_000, rows };
    return rows;
  });
}
export async function searchOfficialCatalogue(
  options: SearchOptions,
): Promise<{ books: GutenbergBook[]; hasMore: boolean }> {
  const rows = await officialCatalogue(options.signal);
  options.signal?.throwIfAborted();
  const words = normalize(options.query?.trim() ?? '')
    .split(/\s+/)
    .filter(Boolean);
  const genre = normalize(options.genre ?? '');
  const selected = rows.filter(
    (row) =>
      words.every((word) => row.search.includes(word)) &&
      (!options.language || row.language.includes(options.language)) &&
      (!genre || normalize(`${row.subjects.join(' ')} ${row.shelves.join(' ')}`).includes(genre)),
  );
  options.signal?.throwIfAborted();
  // The CSV has no ranking data. Alphabetical browsing is intentional, never fabricated popularity.
  selected.sort(
    options.sort === 'latest'
      ? (a, b) => b.id - a.id
      : (a, b) => a.title.localeCompare(b.title) || a.id - b.id,
  );
  const page = Math.max(1, Math.min(options.page ?? 1, 5000)),
    offset = (page - 1) * 24;
  return {
    books: selected.slice(offset, offset + 24).map((row) => ({
      id: row.id,
      title: row.title,
      authors: row.authors.map((name) => ({ name })),
      subjects: row.subjects,
      bookshelves: row.shelves,
      languages: row.language,
      copyright: null,
      media_type: 'Text',
      formats: {
        'image/jpeg': `https://www.gutenberg.org/cache/epub/${row.id}/pg${row.id}.cover.medium.jpg`,
      },
    })),
    hasMore: offset + 24 < selected.length,
  };
}

const list = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];
const text = (value: any): string => (typeof value === 'string' ? value : (value?.['#text'] ?? ''));

export function parseBookRdf(xml: string, id: string): GutenbergBook {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new ProviderError('Unsafe book catalogue XML was rejected.');
  const parsed = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    parseTagValue: false,
  }).parse(xml);
  const entry = parsed?.RDF?.ebook;
  if (!entry || entry['@_about'] !== `ebooks/${id}` || !text(entry.title))
    throw new ProviderError('The book metadata is invalid.');
  const formats: Record<string, string> = {};
  for (const item of list<any>(entry.hasFormat)) {
    const file = item.file;
    if (!file?.['@_about']) continue;
    for (const format of list<any>(file.format)) {
      const mime = text(format?.Description?.value);
      const url = String(file['@_about']);
      if (!mime || url.endsWith('.zip')) continue;
      if (!formats[mime] || url.includes('cover.medium')) formats[mime] = url;
    }
  }
  const copyright = /public domain in the usa/i.test(text(entry.rights)) ? false : true;
  return {
    id: Number(id),
    title: text(entry.title),
    authors: list<any>(entry.creator)
      .map((creator) => ({ name: text(creator.agent?.name) }))
      .filter((author) => author.name),
    summaries: text(entry.marc520) ? [text(entry.marc520)] : undefined,
    subjects: list<any>(entry.subject)
      .map((subject) => text(subject.Description?.value))
      .filter(Boolean),
    bookshelves: list<any>(entry.bookshelf)
      .map((shelf) => text(shelf.Description?.value))
      .filter(Boolean),
    languages: list<any>(entry.language)
      .map((language) => text(language.Description?.value))
      .filter(Boolean),
    copyright,
    media_type: text(entry.type?.Description?.value),
    formats,
    ...(Number.isFinite(Number(text(entry.downloads)))
      ? { download_count: Number(text(entry.downloads)) }
      : {}),
  };
}

export async function officialBook(id: string): Promise<GutenbergBook> {
  if (!/^[1-9]\d{0,7}$/.test(id)) throw new ProviderError('Invalid Gutenberg identifier.', 400);
  const cached = bookCache.get(id);
  if (cached) return cached;
  const xml = await sourceCatalogue(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.rdf`);
  const book = parseBookRdf(xml, id);
  bookCache.set(id, book, 60 * 60_000, JSON.stringify(book).length * 3);
  return book;
}
