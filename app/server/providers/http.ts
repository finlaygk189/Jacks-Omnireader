import { BoundedCache } from './bounded-cache.js';
import { SharedAbortableFlights } from '../search-flight';

/** Outbound access is deliberately restricted to reviewed source hosts. */
const API_HOSTS = new Set([
  'novelfull.net',
  'ranobedb.org',
  'api.mangadex.org',
  'gutendex.com',
  'www.gutenberg.org',
  'gutenberg.org',
]);
const MEDIA_HOSTS = new Set(['s4.anilist.co', 'cdn.myanimelist.net', 'cdn.mangabaka.dev', 'images.mangabaka.dev', 'novelfull.net', 'images.ranobedb.org', 'uploads.mangadex.org', 'www.gutenberg.org', 'gutenberg.org']);
const IMAGE_CDNS = new Set(['s4.anilist.co','cdn.myanimelist.net','cdn.mangabaka.dev','images.mangabaka.dev','images.ranobedb.org','uploads.mangadex.org']);
const mediaCache = new BoundedCache<{body:Buffer;contentType:string}>(32*1024*1024,256);
const mediaFlights = new Map<string,Promise<{body:Buffer;contentType:string}>>();
const MAX_TEXT_BYTES = 12 * 1024 * 1024;
const CACHE_TTL = 5 * 60_000;
const cache = new BoundedCache<unknown>(64 * 1024 * 1024, 200);
const inflight = new SharedAbortableFlights<unknown>();
const nextRequest = new Map<string, number>();
let activeRequests = 0;
const waitingRequests: { start: () => void; cancel: () => void }[] = [];

/** Bound simultaneous buffered responses, including images, across all users. */
async function acquireRequest(signal: AbortSignal): Promise<() => void> {
  if (signal.aborted) throw new ProviderError('The source request timed out.');
  if (activeRequests >= 4) {
    if (waitingRequests.length >= 24)
      throw new ProviderError('The source request queue is full. Please retry shortly.', 429);
    await new Promise<void>((resolve, reject) => {
      const waiter = {
        start: () => {
          signal.removeEventListener('abort', waiter.cancel);
          resolve();
        },
        cancel: () => {
          const index = waitingRequests.indexOf(waiter);
          if (index >= 0) waitingRequests.splice(index, 1);
          reject(new ProviderError('The source request timed out.'));
        },
      };
      waitingRequests.push(waiter);
      signal.addEventListener('abort', waiter.cancel, { once: true });
    });
  } else activeRequests++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waitingRequests.shift();
    if (next) next.start();
    else activeRequests--;
  };
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function validateRemoteUrl(value: string, media = false): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderError('Invalid source URL.', 400);
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443')
  ) {
    throw new ProviderError('This source URL is not permitted.', 400);
  }
  const host = url.hostname.toLowerCase();
  const allowed = media
    ? MEDIA_HOSTS.has(host) || /^[a-z0-9-]+\.mangadex\.network$/.test(host)
    : API_HOSTS.has(host);
  if (!allowed) throw new ProviderError('This source host is not permitted.', 400);
  if (media && host.includes('mangadex') && !/^\/(covers|data|data-saver)\//.test(url.pathname)) {
    throw new ProviderError('This source image path is not permitted.', 400);
  }
  if (
    (host === 'www.gutenberg.org' || host === 'gutenberg.org') &&
    !/^\/(cache\/epub|files|ebooks)\//.test(url.pathname)
  ) {
    throw new ProviderError('This book path is not permitted.', 400);
  }
  return url;
}

export function isAllowedMediaUrl(value: string): boolean {
  try {
    validateRemoteUrl(value, true);
    return true;
  } catch {
    return false;
  }
}

/** Local proxy keeps provider hosts out of the browser and validates each request. */
export function mediaUrl(value: string): string {
  return `/api/media?url=${encodeURIComponent(validateRemoteUrl(value, true).href)}`;
}

async function waitForSlot(host: string) {
  const now = Date.now();
  const at = Math.max(now, nextRequest.get(host) ?? 0);
  if (at - now > 5_000)
    throw new ProviderError('Too many source requests are queued. Please retry in a moment.', 429);
  nextRequest.set(host, at + 300); // Under MangaDex's documented 5 requests/second limit.
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

async function remote(
  value: string,
  media: boolean,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ body: Buffer; contentType: string }> {
  signal?.throwIfAborted();
  let url = validateRemoteUrl(value, media);
  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const timeout = setTimeout(
    () => controller.abort(),
    url.hostname === 'gutendex.com' ? 6_000 : 25_000,
  );
  let release: (() => void) | undefined;
  try {
    release = await acquireRequest(requestSignal);
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (!media || !IMAGE_CDNS.has(url.hostname)) await waitForSlot(url.hostname);
      requestSignal.throwIfAborted();
      const response = await fetch(url, {
        redirect: 'manual',
        signal: requestSignal,
        headers: {
          'User-Agent': 'OmniReader/1.0 (personal reading application)',
          Accept: media
            ? 'image/avif,image/webp,image/png,image/jpeg,image/gif'
            : 'application/json,text/plain,text/html',
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location || redirects === 3)
          throw new ProviderError('The source returned too many redirects.');
        url = validateRemoteUrl(new URL(location, url).href, media);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429)
          throw new ProviderError('This source is busy. Please wait a moment and try again.', 429);
        if (response.status === 404)
          throw new ProviderError(
            'This title or chapter is no longer available at the source.',
            404,
          );
        if (response.status === 401 || response.status === 403)
          throw new ProviderError(
            'This source denied access. Check source availability and the server network policy.',
            502,
          );
        throw new ProviderError(
          `This source is temporarily unavailable (HTTP ${response.status}).`,
        );
      }
      if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
        await response.body?.cancel();
        throw new ProviderError('The source response is larger than the allowed size.', 413);
      }
      const reader = response.body?.getReader();
      if (!reader) throw new ProviderError('The source returned an empty response.');
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > maxBytes) {
          await reader.cancel();
          throw new ProviderError('The source response is larger than the allowed size.', 413);
        }
        chunks.push(part.value);
      }
      return {
        body: Buffer.concat(chunks),
        contentType: response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '',
      };
    }
    throw new ProviderError('The source returned an invalid redirect.');
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(
      controller.signal.aborted
        ? 'The source took too long to respond. Please retry.'
        : 'Unable to reach this source. Your library and other sources are still available.',
    );
  } finally {
    release?.();
    clearTimeout(timeout);
  }
}

export async function fetchProviderMedia(value: string) {
  const key=validateRemoteUrl(value,true).href;
  const cached=mediaCache.get(key);if(cached)return cached;
  const flight=mediaFlights.get(key);if(flight)return flight;
  if(mediaFlights.size>=64)throw new ProviderError('Too many images are loading. Please retry shortly.',429);
  const task=(async()=>{
    const result=await remote(key,true,20*1024*1024);
    if(!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(result.contentType))throw new ProviderError('The source did not return a supported image.',415);
    mediaCache.set(key,result,60*60_000,result.body.byteLength);
    return result;
  })().finally(()=>mediaFlights.delete(key));
  mediaFlights.set(key,task);return task;
}

export async function sourceText(value: string, signal?: AbortSignal): Promise<string> {
  const result = await remote(value, false, MAX_TEXT_BYTES, signal);
  if (!['text/plain', 'text/html', 'application/xhtml+xml'].includes(result.contentType))
    throw new ProviderError('The source did not return readable text.');
  return result.body.toString('utf8');
}

/** Machine-readable catalogues are explicitly published for automated consumers. */
export async function sourceCatalogue(value: string, signal?: AbortSignal): Promise<string> {
  const csv = value === 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv';
  if (
    !csv &&
    !/^https:\/\/www\.gutenberg\.org\/cache\/epub\/[1-9]\d{0,7}\/pg[1-9]\d{0,7}\.rdf$/.test(value)
  )
    throw new ProviderError('Invalid catalogue URL.', 400);
  const result = await remote(value, false, csv ? 64 * 1024 * 1024 : 1024 * 1024, signal);
  if (
    !(
      csv ? ['text/csv', 'text/plain'] : ['application/rdf+xml', 'application/xml', 'text/xml']
    ).includes(result.contentType)
  )
    throw new ProviderError('The source returned an unexpected catalogue format.');
  return result.body.toString('utf8');
}

export async function sourceJson<T>(value: string, ttl = CACHE_TTL, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  validateRemoteUrl(value);
  const existing = cache.get(value);
  if (existing !== undefined) return existing as T;
  if (inflight.size >= 28 && !inflight.has(value))
    throw new ProviderError('The source request queue is full. Please retry shortly.', 429);
  return inflight.run(value, signal, async sharedSignal => {
    const result = await remote(value, false, MAX_TEXT_BYTES, sharedSignal);
    sharedSignal.throwIfAborted();
    if (result.contentType !== 'application/json' && !result.contentType.endsWith('+json'))
      throw new ProviderError('The source returned an unexpected response.');
    let json: T;
    try {
      json = JSON.parse(result.body.toString('utf8')) as T;
    } catch {
      throw new ProviderError('The source returned invalid data.');
    }
    sharedSignal.throwIfAborted();
    // Account conservatively for parsed objects/UTF-16 strings, not only wire bytes.
    cache.set(value, json, ttl, result.body.byteLength * 3);
    return json;
  }) as Promise<T>;
}
export function clearProviderCache() {
  cache.clear();
  mediaCache.clear();
  inflight.clear();
  nextRequest.clear();
}
