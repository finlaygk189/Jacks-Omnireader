import { posix } from 'node:path';
import sanitizeHtml from 'sanitize-html';

export const IMPORT_LIMITS = {
  fileBytes: 100 * 1024 * 1024,
  expandedBytes: 300 * 1024 * 1024,
  entryBytes: 50 * 1024 * 1024,
  documentBytes: 15 * 1024 * 1024,
  entries: 2500,
  chapters: 1000,
  pages: 1500,
  ratio: 300,
} as const;

export class ImportError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

/** Archive names are inspected before any extraction. No archive paths reach disk. */
export function validateArchivePath(name: string): string {
  if (
    !name ||
    name.includes('\0') ||
    name.includes('\\') ||
    name.startsWith('/') ||
    /^[A-Za-z]:/.test(name) ||
    name.split('/').some((part) => part === '..')
  ) {
    throw new ImportError('The archive contains an unsafe file path.');
  }
  return posix.normalize(name);
}

export function resolveArchivePath(baseFile: string, reference: string): string | undefined {
  try {
    const decoded = decodeURIComponent(reference.split(/[?#]/)[0]);
    if (
      !decoded ||
      decoded.includes('\0') ||
      decoded.includes('\\') ||
      decoded.startsWith('/') ||
      /^[A-Za-z][A-Za-z0-9+.-]*:/.test(decoded)
    )
      return;
    const resolved = posix.normalize(posix.join(posix.dirname(baseFile), decoded));
    if (resolved === '..' || resolved.startsWith('../')) return;
    return resolved;
  } catch {
    return;
  }
}

export function decodeText(buffer: Buffer): string {
  if (buffer.length > IMPORT_LIMITS.documentBytes)
    throw new ImportError('A text document exceeds the 15 MiB limit.');
  try {
    let text: string;
    if (buffer[0] === 0xff && buffer[1] === 0xfe)
      text = new TextDecoder('utf-16le', { fatal: true }).decode(buffer);
    else if (buffer[0] === 0xfe && buffer[1] === 0xff)
      text = new TextDecoder('utf-16be', { fatal: true }).decode(buffer);
    else text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (text.includes('\0')) throw new Error('Binary data');
    return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch {
    throw new ImportError(
      'The text is not valid UTF-8 or UTF-16. Save the document as UTF-8 and try again.',
    );
  }
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function htmlToText(html: string): string {
  return sanitizeHtml(
    html.replace(/<\/(?:p|div|h[1-6]|li|section)>/gi, '\n\n').replace(/<br\s*\/?\s*>/gi, '\n'),
    { allowedTags: [], allowedAttributes: {} },
  )
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => safeCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => safeCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}
function safeCodePoint(value: number): string {
  return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
}

export function sanitizeBookHtml(
  html: string,
  resolveImage?: (src: string) => string | undefined,
): string {
  return sanitizeHtml(html, {
    allowedTags: [
      'p',
      'br',
      'div',
      'span',
      'section',
      'article',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'em',
      'strong',
      'b',
      'i',
      'u',
      's',
      'del',
      'blockquote',
      'pre',
      'code',
      'ul',
      'ol',
      'li',
      'dl',
      'dt',
      'dd',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'sup',
      'sub',
      'ruby',
      'rt',
      'rp',
      'figure',
      'figcaption',
      'img',
      'a',
    ],
    allowedAttributes: {
      img: ['src', 'alt', 'width', 'height', 'loading'],
      a: ['href'],
      '*': ['lang', 'dir'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: [],
    allowProtocolRelative: false,
    nonTextTags: [
      'style',
      'script',
      'textarea',
      'option',
      'noscript',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
    ],
    transformTags: {
      img: (_tag, attrs): sanitizeHtml.Tag => {
        const src = resolveImage?.(attrs.src || '');
        return src
          ? {
              tagName: 'img',
              attribs: { src, alt: (attrs.alt || '').slice(0, 500), loading: 'lazy' },
            }
          : { tagName: 'span', attribs: {} };
      },
      a: (_tag, attrs): sanitizeHtml.Tag => ({
        tagName: 'a',
        attribs: attrs.href?.startsWith('#') ? { href: attrs.href } : {},
      }),
    },
  });
}

export interface ImageInfo {
  extension: string;
  width?: number;
  height?: number;
}
export function inspectImage(buffer: Buffer): ImageInfo | undefined {
  if (
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    buffer.toString('ascii', 12, 16) === 'IHDR'
  ) {
    const width = buffer.readUInt32BE(16),
      height = buffer.readUInt32BE(20);
    checkDimensions(width, height);
    return { extension: 'png', width, height };
  }
  if (buffer.length >= 10 && /^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6))) {
    const width = buffer.readUInt16LE(6),
      height = buffer.readUInt16LE(8);
    checkDimensions(width, height);
    return { extension: 'gif', width, height };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    if (buffer.length >= 30 && buffer.toString('ascii', 12, 16) === 'VP8X') {
      const width = buffer.readUIntLE(24, 3) + 1,
        height = buffer.readUIntLE(27, 3) + 1;
      checkDimensions(width, height);
      return { extension: 'webp', width, height };
    }
    return { extension: 'webp' };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 4, 8) === 'ftyp' &&
    ['avif', 'avis'].includes(buffer.toString('ascii', 8, 12))
  )
    return { extension: 'avif' };
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0xff || marker === 0x00) {
        offset++;
        continue;
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2 || offset + length + 2 > buffer.length) break;
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
          marker,
        )
      ) {
        const height = buffer.readUInt16BE(offset + 5),
          width = buffer.readUInt16BE(offset + 7);
        checkDimensions(width, height);
        return { extension: 'jpg', width, height };
      }
      offset += length + 2;
    }
    return { extension: 'jpg' };
  }
  return;
}
function checkDimensions(width: number, height: number): void {
  if (width < 1 || height < 1 || width > 65535 || height > 100000 || width * height > 100_000_000)
    throw new ImportError('An image is too large to decode safely.');
}

export function safeXml(text: string): string {
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text))
    throw new ImportError('XML entity declarations are not allowed in imported books.');
  // EPUB 2 commonly includes an external doctype. Strip it; never load a DTD.
  return text.replace(/<!DOCTYPE[^>]*>/gi, '');
}
