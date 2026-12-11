import { parentPort, workerData } from 'node:worker_threads';
import { createExtractorFromData } from 'node-unrar-js';

// A separate worker provides a deadline for CPU-heavy/untrusted RAR decoding.
// No archive filename is ever passed to a filesystem API.
try {
  const { data, limits } = workerData;
  const extractor = await createExtractorFromData({ data });
  const listing = extractor.getFileList();
  if (listing.arcHeader.flags.headerEncrypted || listing.arcHeader.flags.volume)
    throw new Error('Encrypted and multi-volume RAR archives are unsupported.');
  const headers = [...listing.fileHeaders];
  if (headers.length > limits.entries) throw new Error('The RAR contains too many files.');
  let total = 0;
  const seen = new Set();
  for (const header of headers) {
    const name = header.name.replace(/\\/g, '/');
    if (
      !name ||
      name.includes('\0') ||
      name.startsWith('/') ||
      /^[A-Za-z]:/.test(name) ||
      name.split('/').includes('..') ||
      seen.has(name)
    )
      throw new Error('The RAR contains an unsafe or duplicate path.');
    seen.add(name);
    if (header.flags.encrypted) throw new Error('Encrypted RAR entries cannot be imported.');
    total += header.unpSize;
    if (
      header.unpSize > limits.entryBytes ||
      total > limits.expandedBytes ||
      (header.unpSize > 1024 * 1024 && header.unpSize / Math.max(1, header.packSize) > limits.ratio)
    )
      throw new Error('The RAR exceeds safe extraction limits.');
  }
  // Enforce actual writes as well as header claims, before allocations in the
  // node-unrar-js in-memory output sink. Fail closed if its interface changes.
  if (typeof extractor.write !== 'function')
    throw new Error('The RAR decoder has an unsupported output interface.');
  const write = extractor.write.bind(extractor);
  const written = new Map();
  let outputBytes = 0;
  extractor.write = (fd, pointer, size) => {
    const bytes = (written.get(fd) || 0) + size;
    outputBytes += size;
    if (size < 0 || bytes > limits.entryBytes || outputBytes > limits.expandedBytes) return false;
    written.set(fd, bytes);
    return write(fd, pointer, size);
  };
  const result = extractor.extract({
    files: (header) => !header.flags.directory && /\.(jpe?g|png|gif|webp|avif)$/i.test(header.name),
  });
  const files = [];
  for (const item of result.files) {
    if (!item.extraction) continue;
    if (item.extraction.length !== item.fileHeader.unpSize)
      throw new Error('The RAR entry has inconsistent size metadata.');
    files.push({ name: item.fileHeader.name.replace(/\\/g, '/'), data: item.extraction });
  }
  parentPort.postMessage({ files });
} catch (error) {
  parentPort.postMessage({
    error: error instanceof Error ? error.message : 'The RAR archive could not be imported.',
  });
}
