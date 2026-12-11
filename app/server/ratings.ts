import { BoundedCache } from './providers/bounded-cache';
import type { ExternalRating, TitleRatings } from '../shared/types';
import { publicMalScore } from './mal-rating';
/** Only a verified MangaBaka tracker snapshot may replace a failed live tracker lookup. */
export function preferLiveRating(live: ExternalRating, cached?: ExternalRating): ExternalRating {
  return live.status === 'unavailable' && cached?.status === 'rated' && cached.via === 'mangabaka' &&
    cached.scale === live.scale ? cached : live;
}
type Ids = { anilist?: number; mal?: number };
const validId = (value?: number) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 99999999;
export function createRatingsService() {
  const cache = new BoundedCache<any>(4 * 1024 * 1024, 1000);
  const inflight = new Map<string, Promise<any>>();
  let nextMal = 0;
  let active = 0;
  async function json(url: string, body?: unknown, signal?: AbortSignal) {
    if (active >= 8) throw new Error('Rating request queue full');
    active++;
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]),
        redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Rating service HTTP ${response.status}`);
      }
      const reader = response.body!.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 2 * 1024 * 1024) {
          await reader.cancel();
          throw new Error('Rating response too large');
        }
        chunks.push(value);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (data.errors?.length) throw new Error('Rating service rejected query');
      return data;
    } finally {
      active--;
    }
  }
  async function cached(key: string, load: () => Promise<any>) {
    const prior = cache.get(key);
    if (prior) return prior;
    if (inflight.has(key)) return inflight.get(key);
    const pending = (async () => {
      try {
        const value = await load();
        value._checkedAt = new Date().toISOString();
        cache.set(key, value, 6 * 3600000, JSON.stringify(value).length);
        return value;
      } catch {
        const error = { unavailable: true };
        cache.set(key, error, 60000, 100);
        return error;
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, pending);
    return pending;
  }
  async function ratings(ids: Ids, source?: 'anilist' | 'mal'): Promise<TitleRatings> {
    const result: TitleRatings = {
      anilist: { status: 'unmatched', scale: 100 },
      mal: { status: 'unmatched', scale: 10 },
    };
    let malId = validId(ids.mal) ? ids.mal : undefined;
    const ani = async () => {
      if (!validId(ids.anilist)) return;
      const base: ExternalRating = {
        status: 'unavailable',
        scale: 100,
        url: `https://anilist.co/manga/${ids.anilist}`,
      };
      const data = await cached(`al:${ids.anilist}`, () =>
        json('https://graphql.anilist.co', {
          query: 'query($id:Int!){Media(id:$id,type:MANGA){id idMal averageScore}}',
          variables: { id: ids.anilist },
        }),
      );
      if (data.unavailable) {
        result.anilist = base;
        return;
      }
      const media = data.data?.Media;
      if (!media) {
        result.anilist = { ...base, status: media === null ? 'unmatched' : 'unavailable' };
        return;
      }
      if (media.id !== ids.anilist) {
        result.anilist = base;
        return;
      }
      if (!malId && validId(media.idMal)) malId = media.idMal;
      const score = media.averageScore;
      result.anilist = {
        ...base,
        status: typeof score === 'number' && score > 0 && score <= 100 ? 'rated' : 'unrated',
        ...(typeof score === 'number' && score > 0 && score <= 100 ? { score } : {}),
        checkedAt: String(data._checkedAt),
      };
    };
    const mal = async () => {
      if (!malId) return;
      const data = await cached(`mal:${malId}`, async () => {
        const controller = new AbortController();
        const primary = async () => {
          const wait = Math.max(0, nextMal - Date.now());
          if (wait > 2000) throw new Error('MAL API queue full.');
          nextMal = Math.max(nextMal, Date.now()) + 400;
          if (wait) await new Promise((r) => setTimeout(r, wait));
          if (controller.signal.aborted) throw new Error('Rating already loaded.');
          const response = await json(
            `https://api.jikan.moe/v4/manga/${malId}`,
            undefined,
            controller.signal,
          );
          if (response.data?.mal_id !== malId) throw new Error('MAL ID mismatch.');
          const score = response.data?.score;
          if (score !== null && !(typeof score === 'number' && score > 0 && score <= 10))
            throw new Error('Invalid MAL API score.');
          return response;
        };
        let timer: ReturnType<typeof setTimeout>;
        const alternate = new Promise((resolve, reject) => {
          timer = setTimeout(async () => {
            if (active >= 8) {
              reject(new Error('Rating request queue full.'));
              return;
            }
            active++;
            try {
              resolve({
                data: { mal_id: malId, score: await publicMalScore(malId!, controller.signal) },
              });
            } catch (error) {
              reject(error);
            } finally {
              active--;
            }
          }, 250);
        });
        try {
          return await Promise.any([primary(), alternate]);
        } finally {
          clearTimeout(timer!);
          controller.abort();
        }
      });
      const base: ExternalRating = {
        status: 'unavailable',
        scale: 10,
        url: `https://myanimelist.net/manga/${malId}`,
      };
      if (data.unavailable) {
        result.mal = base;
        return;
      }
      if (data.data?.mal_id !== malId) {
        result.mal = { ...base, status: 'unavailable' };
        return;
      }
      const score = data.data?.score;
      result.mal = {
        ...base,
        status: typeof score === 'number' && score > 0 && score <= 10 ? 'rated' : 'unrated',
        ...(typeof score === 'number' && score > 0 && score <= 10 ? { score } : {}),
        checkedAt: String(data._checkedAt),
      };
    };
    // Known MAL IDs can load independently; otherwise AniList's verified idMal supplies the mapping.
    if (source === 'anilist') await ani();
    else if (source === 'mal' && malId) await mal();
    else if (malId) await Promise.all([ani(), mal()]);
    else {
      await ani();
      await mal();
    }
    return result;
  }
  return { ratings };
}
