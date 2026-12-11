import { XMLParser } from 'fast-xml-parser';
import type { Chapter, ChapterContent, Title } from '../../shared/types.js';
import type { ArchiveFile } from './archive.js';
import {
  decodeText,
  htmlToText,
  IMPORT_LIMITS,
  ImportError,
  inspectImage,
  resolveArchivePath,
  safeXml,
  sanitizeBookHtml,
} from './security.js';

interface EpubContext {
  id: string;
  title: Title;
  writeAsset(buffer: Buffer, extension: string): Promise<string>;
}
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  trimValues: true,
});
function list<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
function valueText(value: any): string {
  return htmlToText(
    typeof value === 'object' ? String(value?.['#text'] ?? '') : String(value ?? ''),
  ).slice(0, 2000);
}

export async function parseEpub(
  files: ArchiveFile[],
  context: EpubContext,
): Promise<{ chapters: Chapter[]; contents: ChapterContent[] }> {
  const map = new Map(files.map((file) => [file.name, file]));
  const mimetype = map.get('mimetype');
  if (!mimetype || decodeText(await mimetype.read()).trim() !== 'application/epub+zip')
    throw new ImportError('This EPUB is missing its required mimetype marker.');
  if (map.has('META-INF/encryption.xml'))
    throw new ImportError(
      'Encrypted or DRM-protected EPUB files cannot be imported. Export an authorised DRM-free copy.',
    );
  const containerFile = map.get('META-INF/container.xml');
  if (!containerFile) throw new ImportError('The EPUB has no container manifest.');
  let container: any;
  try {
    container = parser.parse(safeXml(decodeText(await containerFile.read())));
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('The EPUB container XML is invalid.');
  }
  const rootfile = list<any>(container?.container?.rootfiles?.rootfile).find(
    (item) => item['media-type'] === 'application/oebps-package+xml',
  );
  const opfPath = rootfile?.['full-path'];
  if (typeof opfPath !== 'string' || !map.has(opfPath))
    throw new ImportError('The EPUB package document could not be found.');
  let pkg: any;
  try {
    pkg = parser.parse(safeXml(decodeText(await map.get(opfPath)!.read())))?.package;
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('The EPUB package XML is invalid.');
  }
  if (!pkg?.manifest || !pkg?.spine)
    throw new ImportError('The EPUB is missing a manifest or reading order.');
  const metadata = pkg.metadata || {};
  const title = valueText(list(metadata.title)[0]);
  if (title) context.title.title = title;
  context.title.authors = list(metadata.creator).map(valueText).filter(Boolean);
  context.title.genres = list(metadata.subject).map(valueText).filter(Boolean).slice(0, 50);
  context.title.description =
    valueText(metadata.description) || 'Imported from your personal EPUB library.';
  const language = valueText(list(metadata.language)[0]) || 'en';
  context.title.languages = [language];
  const date = valueText(list(metadata.date)[0]);
  const year = Number(date.slice(0, 4));
  if (year > 0 && year < 3000) context.title.year = year;
  if(context.title.book) {
    context.title.book.isbn=list(metadata.identifier).map(valueText).map(v=>v.replace(/^urn:isbn:/i,'').replace(/-/g,'')).filter(v=>/^(?:\d{13}|\d{9}[\dXx])$/.test(v)).slice(0,30);
    const meta=list<any>(metadata.meta);
    const series=meta.find(v=>v.name==='calibre:series')?.content || meta.find(v=>v.property==='belongs-to-collection')?.['#text'];
    const order=meta.find(v=>v.name==='calibre:series_index')?.content || meta.find(v=>v.property==='group-position')?.['#text'];
    if(typeof series==='string')context.title.book.series=series.trim().slice(0,200);
    if(order!==undefined&&Number.isFinite(Number(order))&&Number(order)>=0)context.title.book.seriesPosition=Number(order);
  }
  const manifest = list<any>(pkg.manifest.item);
  const byId = new Map<string, any>();
  for (const item of manifest) {
    if (typeof item.id !== 'string' || typeof item.href !== 'string' || byId.has(item.id))
      throw new ImportError('The EPUB manifest has invalid or duplicate identifiers.');
    byId.set(item.id, item);
  }
  const assets = new Map<string, string>();
  let imageCount = 0;
  for (const item of manifest) {
    if (!String(item['media-type'] || '').startsWith('image/')) continue;
    const path = resolveArchivePath(opfPath, item.href);
    const file = path && map.get(path);
    if (!path || !file) continue;
    const buffer = await file.read();
    const info = inspectImage(buffer);
    if (!info) continue; // SVG and other active/unsupported image formats are intentionally excluded.
    if (++imageCount > IMPORT_LIMITS.pages)
      throw new ImportError('The EPUB contains too many images.');
    assets.set(path, await context.writeAsset(buffer, info.extension));
  }
  const coverMeta = list<any>(metadata.meta).find((item) => item.name === 'cover');
  const coverItem =
    manifest.find((item) =>
      String(item.properties || '')
        .split(/\s+/)
        .includes('cover-image'),
    ) || byId.get(coverMeta?.content);
  const coverPath = coverItem && resolveArchivePath(opfPath, coverItem.href);
  if (coverPath && assets.has(coverPath)) context.title.coverUrl = assets.get(coverPath);
  const labels = new Map<string, string>();
  const tocItem =
    byId.get(pkg.spine.toc) ||
    manifest.find((item) => item['media-type'] === 'application/x-dtbncx+xml');
  if (tocItem) {
    const path = resolveArchivePath(opfPath, tocItem.href);
    const file = path && map.get(path);
    if (path && file) {
      let toc: any;
      try {
        toc = parser.parse(safeXml(decodeText(await file.read())));
      } catch (error) {
        if (error instanceof ImportError) throw error;
      }
      const visit = (nodes: any, depth: number) => {
        if (depth > 30) return;
        for (const point of list<any>(nodes)) {
          const target =
            typeof point?.content?.src === 'string' && resolveArchivePath(path, point.content.src);
          const label = valueText(point?.navLabel?.text);
          if (target && label && !labels.has(target)) labels.set(target, label);
          visit(point?.navPoint, depth + 1);
        }
      };
      visit(toc?.ncx?.navMap?.navPoint, 0);
    }
  }
  // EPUB 3 navigation labels supplement the EPUB 2 NCX when supplied.
  const navItem = manifest.find((item) =>
    String(item.properties || '')
      .split(/\s+/)
      .includes('nav'),
  );
  if (navItem) {
    const path = resolveArchivePath(opfPath, navItem.href);
    const file = path && map.get(path);
    if (path && file) {
      const navigation = decodeText(await file.read());
      for (const match of navigation.matchAll(
        /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      )) {
        const target = resolveArchivePath(path, match[1]);
        const label = htmlToText(match[2]).slice(0, 500);
        if (target && label && !labels.has(target)) labels.set(target, label);
      }
    }
  }
  const spine = list<any>(pkg.spine.itemref).filter((item) => item.linear !== 'no');
  if (!spine.length || spine.length > IMPORT_LIMITS.chapters)
    throw new ImportError('The EPUB has no readable chapters or exceeds the chapter limit.');
  const chapters: Chapter[] = [],
    contents: ChapterContent[] = [];
  for (const itemref of spine) {
    const item = byId.get(String(itemref.idref));
    if (!item || !['application/xhtml+xml', 'text/html'].includes(item['media-type'])) continue;
    const path = resolveArchivePath(opfPath, item.href);
    const file = path && map.get(path);
    if (!path || !file) throw new ImportError('A chapter listed in the EPUB is missing.');
    const raw = safeXml(decodeText(await file.read()));
    const html = sanitizeBookHtml(raw, (src) => {
      const target = resolveArchivePath(path, src);
      return target ? assets.get(target) : undefined;
    });
    const text = htmlToText(html);
    if (!text && !html.includes('<img')) continue;
    const heading =
      raw.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] ||
      raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const chapter: Chapter = {
      id: `local:${context.id}:${chapters.length + 1}`,
      sourceId: `${context.id}:${chapters.length + 1}`,
      titleId: context.title.id,
      title:
        labels.get(path) ||
        (heading && htmlToText(heading).slice(0, 300)) ||
        `Chapter ${chapters.length + 1}`,
      number: chapters.length + 1,
      language,
      readable: true,
      offlineAllowed: true,
    };
    chapters.push(chapter);
    contents.push({ kind: 'text', chapter, html, text });
  }
  if (!chapters.length)
    throw new ImportError('The EPUB contains no supported readable text chapters.');
  return { chapters, contents };
}
