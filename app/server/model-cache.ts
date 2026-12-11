import type { Request, Response } from 'express';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Jacks-Omnireader: same-origin cache for the browser mood-detection model.
 *  The reader's AI runs in the browser, which may only fetch from this server, so
 *  model files are downloaded from Hugging Face once and kept in data/models. */
const allowedRepos = new Set(['Xenova/clip-vit-base-patch32']);
const segment = /^[A-Za-z0-9._-]+$/;
const maxBytes = 1024 * 1024 * 1024;

export function modelCache(dataDir: string) {
  const root = resolve(dataDir, 'models');
  const inFlight = new Map<string, Promise<number>>();

  const download = async (path: string, file: string): Promise<number> => {
    const upstream = await fetch('https://huggingface.co/' + path, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Jacks-Omnireader' },
      signal: AbortSignal.timeout(30 * 60_000),
    });
    if (!upstream.ok || !upstream.body) return upstream.status || 502;
    const declared = Number(upstream.headers.get('content-length'));
    if (declared > maxBytes) return 413;
    await mkdir(dirname(file), { recursive: true });
    const partial = file + '.part';
    await pipeline(Readable.fromWeb(upstream.body as never), createWriteStream(partial));
    await rename(partial, file);
    return 200;
  };

  return async (req: Request, res: Response) => {
    const raw = (req.params as { path?: string | string[] }).path;
    const parts = Array.isArray(raw) ? raw : String(raw || '').split('/');
    const path = parts.join('/');
    const repo = parts.slice(0, 2).join('/');
    if (parts.length < 5 || parts[2] !== 'resolve' || !allowedRepos.has(repo) || !parts.every(p => segment.test(p) && p !== '..' && p !== '.')) {
      res.sendStatus(404);
      return;
    }
    const file = join(root, ...parts);
    if (!file.startsWith(root + sep)) { res.sendStatus(404); return; }
    try {
      await stat(file);
    } catch {
      let job = inFlight.get(path);
      if (!job) {
        job = download(path, file).finally(() => inFlight.delete(path));
        inFlight.set(path, job);
      }
      let status: number;
      try { status = await job; } catch { await rm(file + '.part', { force: true }); status = 502; }
      if (status !== 200) { res.sendStatus(status === 404 ? 404 : 502); return; }
    }
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(file, { dotfiles: 'deny' });
  };
}
