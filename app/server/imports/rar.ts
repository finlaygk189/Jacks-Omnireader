import { Worker } from 'node:worker_threads';
import type { ArchiveFile } from './archive.js';
import { IMPORT_LIMITS, ImportError } from './security.js';

export async function openRar(buffer: Buffer): Promise<ArchiveFile[]> {
  if (
    buffer.length < 7 ||
    !buffer.subarray(0, 6).equals(Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]))
  )
    throw new ImportError('This CBR is not a valid RAR archive.');
  const data = Uint8Array.from(buffer).buffer;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./rar-worker.js', import.meta.url), {
      workerData: { data, limits: IMPORT_LIMITS },
      transferList: [data],
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = () => {
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
    };
    const timer = setTimeout(() => {
      finish();
      reject(new ImportError('The RAR archive took too long to decode safely. Try a CBZ copy.'));
    }, 20000);
    worker.once(
      'message',
      (message: { error?: string; files?: { name: string; data: Uint8Array }[] }) => {
        finish();
        if (message.error || !message.files)
          reject(new ImportError(message.error || 'The RAR decoder did not return any files.'));
        else
          resolve(
            message.files.map((file) => {
              const data = Buffer.from(file.data);
              return { name: file.name, size: data.length, read: async () => data };
            }),
          );
      },
    );
    worker.once('error', () => {
      finish();
      reject(new ImportError('The RAR archive is corrupt or exceeds the decoder memory limit.'));
    });
    worker.once('exit', (code) => {
      if (!settled) {
        finish();
        reject(new ImportError(`The RAR decoder stopped before completing (exit ${code}).`));
      }
    });
  });
}
