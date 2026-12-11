import { request } from 'node:http';
import { Readable } from 'node:stream';

/** A real deadline, including operations that fail to honor their abort signal. */
export async function withComicDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  milliseconds: number,
  message: string,
  parent?: AbortSignal,
): Promise<T> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(parent!.reason);
  parent?.addEventListener('abort', forwardAbort, { once: true });
  let onAbort!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  const timer = setTimeout(() => controller.abort(new Error(message)), milliseconds);
  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(controller.signal)),
      aborted,
    ]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', forwardAbort);
    controller.signal.removeEventListener('abort', onAbort);
  }
}

/** The owned engine is local IPC. Never send its requests/credentials to an HTTP proxy. */
export function fetchComicLoopback(address: string, options: RequestInit): Promise<Response> {
  const url = new URL(address);
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    !url.pathname.startsWith('/api/') ||
    url.username ||
    url.password
  )
    return Promise.reject(new Error('Invalid private comic engine address.'));
  if (options.body != null && typeof options.body !== 'string')
    return Promise.reject(new Error('Invalid comic engine request body.'));
  const headers = Object.fromEntries(new Headers(options.headers).entries());
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port: url.port,
        path: url.pathname + url.search,
        method: options.method || 'GET',
        headers,
        signal: options.signal || undefined,
        agent: false,
      },
      (incoming) => {
        const status = incoming.statusCode || 502;
        if (status >= 300 && status < 400) {
          incoming.destroy();
          reject(new Error('The private comic engine returned an unexpected redirect.'));
          return;
        }
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (Array.isArray(value)) value.forEach((item) => responseHeaders.append(name, item));
          else if (value !== undefined) responseHeaders.set(name, value);
        }
        resolve(
          new Response(
            status === 204 || status === 304 || options.method === 'HEAD'
              ? null
              : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>),
            { status, headers: responseHeaders },
          ),
        );
      },
    );
    req.once('error', reject);
    req.end(options.body || undefined);
  });
}
