/* Public app shell only. Private JSON is cached explicitly, per account, in IndexedDB. */
const SHELL = 'omnireader-shell-64f99da4d6b7b58b-pan22';
const DOWNLOAD_PREFIX = 'omnireader-downloads-';
const READER_ASSETS = ["/assets/AppUpdatePanel-jacks02.js","/assets/PdfReader-jacks02.js","/assets/index-jacks05.js","/assets/pdf.worker.min-CIqJB0yW.mjs"];
const SHELL_FILES = [...READER_ASSETS, '/', '/boot.js', '/dock.js', '/autoscroll.js', '/free-pan.js', '/panels.js', '/music.js', '/music-worker.js', '/jacks-nav.js', '/stats.js', '/anime.js', '/updates.js', '/library-sync.js', '/extras.js', '/calendar.js', '/offline.js', '/youtube-tab.js', '/library-all.js', '/games.js', '/discord.js', '/films.js', '/friends.js', '/wrapped.js', '/upnext.js', '/palette.js', '/lang.js', '/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/fonts/literata/Literata.woff2'];

async function isAppShell(response) {
  if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html')) return false;
  try { if (new URL(response.url).origin !== self.location.origin) return false; } catch { return false; }
  return (await response.clone().text()).includes('data-omnireader-shell="1"');
}

async function cacheShellFiles(cache, paths) {
  await Promise.all(paths.map(async path => {
    // Redirects must never replace a JS/CSS cache entry with an unrelated page.
    const response = await fetch(path, {credentials:'same-origin', redirect:'error', cache:'reload'});
    if (!response.ok || response.redirected) throw new Error('The reader asset could not be verified.');
    await cache.put(path, response);
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const response = await fetch('/', {credentials:'same-origin', cache:'no-store', redirect:'error'});
    if (!await isAppShell(response)) throw new Error('The reader shell could not be verified.');
    await cache.put('/', response.clone());
    const html = await response.text();
    // Vite emits hashed assets. Cache the generated entry and CSS before offline use.
    const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(match => match[1]);
    const paths = new Set([...SHELL_FILES, ...assets]);
    paths.delete('/');
    await cacheShellFiles(cache, [...paths]);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('omnireader-shell-') && name !== SHELL) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'GET_BUILD') event.ports?.[0]?.postMessage('64f99da4d6b7b58b');
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

function activeUser() {
  return new Promise(resolve => {
    const request = indexedDB.open('omnireader-offline', 1);
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('meta')) { db.close(); resolve(null); return; }
      const read = db.transaction('meta', 'readonly').objectStore('meta').get('active-user');
      read.onsuccess = () => { db.close(); resolve(read.result?.id || null); };
      read.onerror = () => { db.close(); resolve(null); };
    };
    // Do not create an incomplete schema if the app has not initialised offline storage yet.
    request.onupgradeneeded = () => { request.transaction.abort(); resolve(null); };
  });
}

async function offlineAsset(request) {
  const userId = await activeUser();
  if (!userId) return null;
  const cache = await caches.open(DOWNLOAD_PREFIX + userId);
  const response = await cache.match(request, { ignoreVary: true });
  if (!response) return null;
  const range = request.headers.get('range');
  if (!range) return response;
  const bytes = await response.blob();
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.size}` } });
  const start = Number(match[1]), end = Math.min(match[2] ? Number(match[2]) : bytes.size - 1, bytes.size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.size}` } });
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', `bytes ${start}-${end}/${bytes.size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (/^\/api\/(files\/|media$|books\/cover$|comics\/media\/|novels\/media\/)/.test(url.pathname)) {
    event.respondWith((async () => {
      try { return await fetch(request); }
      catch { return await offlineAsset(request) || new Response('This file is not saved offline.', { status: 503 }); }
    })());
    return;
  }
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const response = await fetch(request);
        if (await isAppShell(response)) await cache.put('/', response.clone());
        return response;
      } catch { return await cache.match('/') || new Response('Connect once to install the Sekai offline interface.', { status: 503 }); }
    })());
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdf-assets/') || SHELL_FILES.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && !response.redirected && new URL(response.url).origin === self.location.origin) await cache.put(request, response.clone());
      return response;
    })());
  }
});
