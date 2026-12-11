import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function comicFileChecksum(file: string) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}

/** Keep application JARs out of the JRE parent's system-library scan. */
export async function migrateComicEngineLayout(
  runtimeDir: string,
  expectedHash: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const legacy = join(runtimeDir, 'server.jar');
  const target = join(runtimeDir, 'bin/server.jar');
  if (
    existsSync(target) ||
    !existsSync(legacy) ||
    (await comicFileChecksum(legacy)) !== expectedHash
  )
    return false;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const staged = target + '.partial';
  try {
    await copyFile(legacy, staged);
    if ((await comicFileChecksum(staged)) !== expectedHash)
      throw new Error('Comic engine migration verification failed.');
    signal?.throwIfAborted();
    await rename(staged, target);
  } finally {
    await rm(staged, { force: true });
  }
  // A running old Windows JVM may hold the old file. Only bin/server.jar is
  // launched now, so deferred cleanup of that legacy file is harmless.
  await rm(legacy, { force: true }).catch(() => {});
  return true;
}
