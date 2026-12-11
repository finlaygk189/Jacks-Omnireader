import JSZip from 'jszip';
import type { JSZipObject } from 'jszip';
import { IMPORT_LIMITS, ImportError, validateArchivePath } from './security.js';

export interface ArchiveFile {
  name: string;
  size: number;
  read(): Promise<Buffer>;
}
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

export async function openZip(buffer: Buffer): Promise<ArchiveFile[]> {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50)
    throw new ImportError('This file is not a valid ZIP-based EPUB or CBZ archive.');
  inspectCentralDirectory(buffer);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer, { createFolders: false });
  } catch {
    throw new ImportError('The ZIP archive is corrupt, encrypted, or unsupported.');
  }
  let extractedTotal = 0;
  const files: ArchiveFile[] = [];
  for (const item of Object.values(zip.files)) {
    const unsafeName =
      (item as JSZipObject & { unsafeOriginalName?: string }).unsafeOriginalName || item.name;
    const name = validateArchivePath(unsafeName);
    if (item.dir) continue;
    const metadata = (
      item as JSZipObject & { _data?: { uncompressedSize?: number; crc32?: number } }
    )._data;
    const size = metadata?.uncompressedSize || 0;
    let cached: Buffer | undefined;
    files.push({
      name,
      size,
      read: async () => {
        if (cached) return cached;
        const chunks: Buffer[] = [];
        let bytes = 0;
        let crc = 0xffffffff;
        const stream = item.nodeStream('nodebuffer');
        try {
          await new Promise<void>((resolve, reject) => {
            stream.on('data', (chunk: Buffer) => {
              const data = Buffer.from(chunk);
              bytes += data.length;
              extractedTotal += data.length;
              if (
                bytes > IMPORT_LIMITS.entryBytes ||
                extractedTotal > IMPORT_LIMITS.expandedBytes
              ) {
                stream.pause();
                reject(new ImportError('The archive expands beyond the safe import limit.'));
                return;
              }
              for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
              chunks.push(data);
            });
            stream.once('end', resolve);
            stream.once('error', reject);
          });
          if (bytes !== size)
            throw new ImportError('The archive contains inconsistent file sizes.');
          if (metadata?.crc32 === undefined || (crc ^ 0xffffffff) >>> 0 !== metadata.crc32 >>> 0)
            throw new ImportError('An archive entry failed its integrity check.');
          cached = Buffer.concat(chunks, bytes);
          return cached;
        } catch (error) {
          if (error instanceof ImportError) throw error;
          throw new ImportError('An archive entry could not be decompressed safely.');
        }
      },
    });
  }
  return files;
}

/** Read the ZIP central directory first, before the decompressor allocates buffers. */
function inspectCentralDirectory(buffer: Buffer): void {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (
      buffer.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + buffer.readUInt16LE(i + 20) === buffer.length
    ) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ImportError('The archive has no valid ZIP directory.');
  const count = buffer.readUInt16LE(end + 10),
    directorySize = buffer.readUInt32LE(end + 12),
    directoryOffset = buffer.readUInt32LE(end + 16);
  if (
    buffer.readUInt16LE(end + 4) !== 0 ||
    buffer.readUInt16LE(end + 6) !== 0 ||
    count !== buffer.readUInt16LE(end + 8)
  )
    throw new ImportError('Multi-volume archives are not supported.');
  if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff)
    throw new ImportError('ZIP64 archives are not supported.');
  if (count > IMPORT_LIMITS.entries || directoryOffset + directorySize > end)
    throw new ImportError('The archive contains too many files or invalid metadata.');
  let offset = directoryOffset,
    expandedTotal = 0;
  const seen = new Set<string>();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50)
      throw new ImportError('The ZIP directory is corrupt.');
    const flags = buffer.readUInt16LE(offset + 8),
      method = buffer.readUInt16LE(offset + 10);
    const compressed = buffer.readUInt32LE(offset + 20),
      expanded = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28),
      extraLength = buffer.readUInt16LE(offset + 30),
      commentLength = buffer.readUInt16LE(offset + 32);
    const attrs = buffer.readUInt32LE(offset + 38),
      localOffset = buffer.readUInt32LE(offset + 42);
    if (
      offset + 46 + nameLength + extraLength + commentLength > end ||
      localOffset + 30 > directoryOffset
    )
      throw new ImportError('The ZIP directory is corrupt.');
    const name = validateArchivePath(
      buffer.toString('utf8', offset + 46, offset + 46 + nameLength),
    );
    if (seen.has(name)) throw new ImportError('The archive contains duplicate filenames.');
    seen.add(name);
    if ((flags & 1) !== 0) throw new ImportError('Encrypted archives cannot be imported.');
    if (![0, 8].includes(method))
      throw new ImportError('This archive compression method is unsupported.');
    if (((attrs >>> 16) & 0xf000) === 0xa000)
      throw new ImportError('Symbolic links are not allowed in book archives.');
    expandedTotal += expanded;
    if (
      expanded > IMPORT_LIMITS.entryBytes ||
      expandedTotal > IMPORT_LIMITS.expandedBytes ||
      (expanded > 1024 * 1024 && expanded / Math.max(compressed, 1) > IMPORT_LIMITS.ratio)
    )
      throw new ImportError(
        'The archive exceeds safe extraction limits (size or compression ratio).',
      );
    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (offset !== directoryOffset + directorySize)
    throw new ImportError('The ZIP directory has inconsistent metadata.');
}
