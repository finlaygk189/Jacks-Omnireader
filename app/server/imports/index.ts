import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { extname, basename, join, resolve } from 'node:path';
import { marked } from 'marked';
import type { Chapter, ChapterContent, Title } from '../../shared/types.js';
import { openZip, type ArchiveFile } from './archive.js';
import { parseEpub } from './epub.js';
import { openRar } from './rar.js';
import {
  decodeText,
  escapeHtml,
  htmlToText,
  IMPORT_LIMITS,
  ImportError,
  inspectImage,
  sanitizeBookHtml,
} from './security.js';

export { ImportError, IMPORT_LIMITS } from './security.js';
export interface ImportFile {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
}
export interface ImportOptions {
  userId: string;
  storageDir: string;
  category?: 'book';
}
export interface ImportedBook {
  title: Title;
  chapters: Chapter[];
  contents: ChapterContent[];
  original?: { filename: string; format: 'epub' | 'pdf'; bytes: number };
}
const supported = new Set([
  '.epub',
  '.cbz',
  '.cbr',
  '.txt',
  '.html',
  '.htm',
  '.md',
  '.markdown',
  '.pdf',
]);

export async function importBook(file: ImportFile, options: ImportOptions): Promise<ImportedBook> {
  if (!options.userId) throw new ImportError('A signed-in user is required to import content.');
  if (
    !Buffer.isBuffer(file.buffer) ||
    !file.buffer.length ||
    file.buffer.length > IMPORT_LIMITS.fileBytes
  )
    throw new ImportError('Choose a non-empty file no larger than 100 MiB.');
  const extension = extname(file.originalname).toLowerCase();
  if (!supported.has(extension))
    throw new ImportError('Supported formats: EPUB, CBZ, CBR, TXT, HTML, Markdown and PDF.');
  const id = randomUUID();
  const directory = join(resolve(options.storageDir), id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const title: Title = {
    id: `local:${id}`,
    providerId: 'local',
    sourceId: id,
    title:
      basename(file.originalname, extname(file.originalname)).replace(/[_]+/g, ' ').slice(0, 300) ||
      'Untitled import',
    description: 'Imported from your personal library.',
    format: extension === '.cbz' || extension === '.cbr' ? 'manga' : 'novel',
    authors: [],
    genres: [],
    languages: ['en'],
    status: 'completed',
    updatedAt: new Date().toISOString(),
    ...(options.category === 'book' ? {book:{}} : {}),
  };
  const writeAsset = async (buffer: Buffer, assetExtension: string): Promise<string> => {
    if (!/^(jpg|png|gif|webp|avif|pdf)$/.test(assetExtension))
      throw new ImportError('Unsupported asset format.');
    const filename = `${randomUUID()}.${assetExtension}`;
    await writeFile(join(directory, filename), buffer, { flag: 'wx', mode: 0o600 });
    return `/api/files/${id}/${filename}`;
  };
  const chapter = (index: number, chapterTitle: string): Chapter => ({
    id: `local:${id}:${index}`,
    sourceId: `${id}:${index}`,
    titleId: title.id,
    title: chapterTitle,
    number: index,
    language: title.languages[0],
    readable: true,
    offlineAllowed: true,
  });
  try {
    if (extension === '.epub') {
      const result = await parseEpub(await openZip(file.buffer), { id, title, writeAsset });
      // Retain the authorised original for export/e-reader delivery. It is never rendered as HTML.
      await writeFile(join(directory,'original.epub'),file.buffer,{flag:'wx',mode:0o600});
      if(title.book)title.book.fileFormat='epub';
      return { title, ...result, original:{filename:'original.epub',format:'epub',bytes:file.buffer.length} };
    }
    if (extension === '.cbz' || extension === '.cbr') {
      const files = extension === '.cbz' ? await openZip(file.buffer) : await openRar(file.buffer);
      const pages = await comicPages(files, writeAsset);
      title.coverUrl = pages[0].url;
      const first = chapter(1, title.title);
      return { title, chapters: [first], contents: [{ kind: 'images', chapter: first, pages }] };
    }
    if (extension === '.pdf') {
      if (
        !file.buffer.subarray(0, 1024).includes(Buffer.from('%PDF-')) ||
        !file.buffer.subarray(Math.max(0, file.buffer.length - 4096)).includes(Buffer.from('%%EOF'))
      )
        throw new ImportError('This file is not a complete PDF document.');
      // Browsers isolate PDFs in their own viewer. Serve with a restrictive CSP;
      // never embed the PDF as HTML or execute its attachment/action streams.
      const documentUrl = await writeAsset(file.buffer, 'pdf');
      if(title.book)title.book.fileFormat='pdf';
      const first = chapter(1, title.title);
      return { title, chapters: [first], contents: [{ kind: 'pdf', chapter: first, documentUrl }], original:{filename:documentUrl.split('/').at(-1)!,format:'pdf',bytes:file.buffer.length} };
    }
    const text = decodeText(file.buffer);
    if (!text.trim()) throw new ImportError('The document contains no text.');
    if (
      extension === '.html' ||
      extension === '.htm' ||
      extension === '.md' ||
      extension === '.markdown'
    ) {
      const raw =
        extension === '.md' || extension === '.markdown'
          ? marked.parse(text, { async: false })
          : text;
      const html = sanitizeBookHtml(raw);
      const plain = htmlToText(html);
      if (!plain)
        throw new ImportError('The document contains no readable text after sanitisation.');
      const heading =
        raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
        raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
      if (heading) title.title = htmlToText(heading).slice(0, 300) || title.title;
      const first = chapter(1, title.title);
      return {
        title,
        chapters: [first],
        contents: [{ kind: 'text', chapter: first, html, text: plain }],
      };
    }
    const parts = splitTextChapters(text);
    const chapters = parts.map((part, index) =>
      chapter(index + 1, part.title || (parts.length === 1 ? title.title : `Part ${index + 1}`)),
    );
    const contents: ChapterContent[] = parts.map((part, index) => ({
      kind: 'text',
      chapter: chapters[index],
      text: part.text,
      html: part.text
        .split(/\n\s*\n/)
        .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
        .join('\n'),
    }));
    return { title, chapters, contents };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    if (error instanceof ImportError) throw error;
    throw new ImportError(
      'The book could not be imported. Check that the file is valid, complete and DRM-free.',
    );
  }
}

async function comicPages(
  files: ArchiveFile[],
  writeAsset: (buffer: Buffer, extension: string) => Promise<string>,
): Promise<NonNullable<ChapterContent['pages']>> {
  const candidates = files
    .filter(
      (file) =>
        /\.(jpe?g|png|gif|webp|avif)$/i.test(file.name) &&
        !file.name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX'),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
  if (!candidates.length)
    throw new ImportError(
      'The comic archive contains no supported images (JPEG, PNG, GIF, WebP or AVIF).',
    );
  if (candidates.length > IMPORT_LIMITS.pages)
    throw new ImportError(
      'A comic may contain at most 1,500 pages. Split it into smaller volumes.',
    );
  const pages: NonNullable<ChapterContent['pages']> = [];
  for (const file of candidates) {
    const buffer = await file.read();
    const info = inspectImage(buffer);
    if (!info)
      throw new ImportError(
        `An image in the archive is invalid: ${basename(file.name).slice(0, 100)}.`,
      );
    pages.push({
      url: await writeAsset(buffer, info.extension),
      ...(info.width ? { width: info.width, height: info.height } : {}),
    });
  }
  return pages;
}

export function splitTextChapters(text: string): { title?: string; text: string }[] {
  const heading =
    /^(?:(?:chapter|book|part|volume)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b[^\n]{0,150}|(?:prologue|epilogue)\b[^\n]{0,150}|第[^\n]{1,20}[章卷部][^\n]{0,100})$/gim;
  const matches = [...text.matchAll(heading)];
  const parts: { title?: string; text: string }[] = [];
  if (matches.length) {
    const preface = text.slice(0, matches[0].index).trim();
    if (preface) parts.push({ title: 'Introduction', text: preface });
    matches.forEach((match, index) =>
      parts.push({
        title: match[0].trim(),
        text: text.slice(match.index, matches[index + 1]?.index).trim(),
      }),
    );
  } else parts.push({ text: text.trim() });
  const chunks: { title?: string; text: string }[] = [];
  for (const part of parts) {
    let remaining = part.text,
      section = 1;
    while (remaining.length > 50000) {
      let cut = remaining.lastIndexOf('\n\n', 50000);
      if (cut < 10000) cut = remaining.lastIndexOf('\n', 50000);
      if (cut < 10000) cut = remaining.lastIndexOf(' ', 50000);
      if (cut < 10000) cut = 50000;
      chunks.push({
        title: part.title ? `${part.title} — ${section++}` : undefined,
        text: remaining.slice(0, cut).trim(),
      });
      remaining = remaining.slice(cut).trim();
    }
    if (remaining)
      chunks.push({
        title: section > 1 && part.title ? `${part.title} — ${section}` : part.title,
        text: remaining,
      });
  }
  if (chunks.length > IMPORT_LIMITS.chapters)
    throw new ImportError('The text contains too many chapters. Split it into separate books.');
  return chunks;
}
