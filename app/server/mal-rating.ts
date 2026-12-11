/** Read only public score microdata; never render upstream HTML. */
export function parseMalScore(html: string, id: number): number {
  const attribute = (tag: string, name: string) =>
    tag
      .match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
      ?.slice(1)
      .find((value) => value !== undefined);
  const canonical = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => match[0])
    .find((tag) => attribute(tag, 'rel')?.toLowerCase() === 'canonical');
  const url = new URL(canonical ? attribute(canonical, 'href') || '' : '');
  if (
    url.origin !== 'https://myanimelist.net' ||
    url.username ||
    url.password ||
    !new RegExp(`^/manga/${id}(?:/|$)`).test(url.pathname)
  ) {
    throw new Error('MAL returned a different edition.');
  }
  const values = [...html.matchAll(/<span\b([^>]*)>\s*(\d+(?:\.\d+)?)\s*<\/span>/gi)]
    .filter((match) => attribute(match[1], 'itemprop') === 'ratingValue')
    .map((match) => Number(match[2]));
  if (!values.length || new Set(values).size !== 1 || values[0] <= 0 || values[0] > 10)
    throw new Error('MAL published score could not be read.');
  return values[0];
}

export async function publicMalScore(id: number, signal: AbortSignal): Promise<number> {
  let url = `https://myanimelist.net/manga/${id}`;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      headers: { Accept: 'text/html', 'User-Agent': 'OmniReader/1.1 (public title ratings)' },
      signal: timeout,
      redirect: 'manual',
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const target = new URL(response.headers.get('location') || '', url);
      await response.body?.cancel();
      if (
        target.origin !== 'https://myanimelist.net' ||
        target.username ||
        target.password ||
        !new RegExp(`^/manga/${id}(?:/|$)`).test(target.pathname)
      )
        throw new Error('Unexpected MAL redirect.');
      url = target.href;
      continue;
    }
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      await response.body?.cancel();
      throw new Error(`MAL public page HTTP ${response.status}`);
    }
    const reader = response.body!.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 512 * 1024) {
        await reader.cancel();
        throw new Error('MAL page too large.');
      }
      chunks.push(value);
    }
    return parseMalScore(Buffer.concat(chunks).toString('utf8'), id);
  }
  throw new Error('Too many MAL redirects.');
}
