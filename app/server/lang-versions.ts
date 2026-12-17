// Sekai: English ⇄ 日本語. Finds the same series on a Japanese source (or back on an English one), remembers
// the pair, and shares the AniList link so progress still counts as one series. Japanese sources are the
// Keiyoushi extensions whose language is "ja" (Sources → search a Japanese one and install it).
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from './db';
import { titleRelevance } from '../shared/search-policy';

type Deps = { getProvider: (id: string) => any; readProviders: (uid: string) => any[] };
const parse = (v: string | null | undefined) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

export function langVersionRoutes(db: DB, deps: Deps) {
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_lang_links(user_id TEXT NOT NULL, en_id TEXT NOT NULL, ja_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, en_id))`);
  db.exec('CREATE INDEX IF NOT EXISTS jacks_lang_links_ja ON jacks_lang_links(user_id, ja_id)');
  // Other versions you've read a series on (an earlier pick, or one the reader fell back to for a chapter),
  // so the library can list the series once.
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_lang_also(user_id TEXT NOT NULL, en_id TEXT NOT NULL, ja_id TEXT NOT NULL, PRIMARY KEY(user_id, en_id, ja_id))`);
  const also = (user: string, en: string, ja: string) => { if (en && ja && en !== ja) db.prepare('INSERT OR IGNORE INTO jacks_lang_also(user_id,en_id,ja_id) VALUES(?,?,?)').run(user, en, ja); };
  const router = Router();
  const uid = (req: Request) => req.user!.id;
  const native = new Map<number, { at: number; names: string[] }>();

  async function names(user: string, titleId: string) {
    const row: any = db.prepare('SELECT title_json FROM library WHERE user_id=? AND title_id=?').get(user, titleId);
    let title = parse(row?.title_json);
    if (!title) {
      const { providerId, sourceId } = splitId(titleId);
      title = deps.getProvider(providerId)?.preview?.(sourceId) || null;
    }
    const list = [title?.title, ...(title?.altTitles || [])].filter(Boolean) as string[];
    // AniList knows the Japanese title, which is what Japanese sources call it.
    const link: any = db.prepare('SELECT media_id FROM anilist_links WHERE user_id=? AND title_id=?').get(user, titleId);
    const media = Number(link?.media_id || title?.trackingIds?.anilist || 0);
    if (media) {
      let hit = native.get(media);
      if (!hit || Date.now() - hit.at > 7 * 86400_000) {
        const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: 'query($id:Int){Media(id:$id){title{native romaji english} synonyms}}', variables: { id: media } }), signal: AbortSignal.timeout(10_000) }).catch(() => null);
        const m = r?.ok ? (await r.json()).data?.Media : null;
        hit = { at: Date.now(), names: m ? [m.title.native, m.title.romaji, m.title.english, ...(m.synonyms || [])].filter(Boolean) : [] };
        native.set(media, hit);
      }
      list.unshift(...hit.names);
    }
    return { names: [...new Set(list)], media, title };
  }
  const splitId = (id: string) => { const i = id.indexOf(':'); return { providerId: id.slice(0, i), sourceId: id.slice(i + 1) }; };
  const japanese = (s: string) => /[぀-ヿ㐀-鿿]/.test(s);

  async function search(user: string, lang: 'ja' | 'en', queries: string[]) {
    const providers = deps.readProviders(user).filter((p: any) => p.formats?.some((f: string) => f !== 'novel') &&
      p.enabled !== false && (lang === 'ja' ? (p.language === 'ja' || (p.enabled && (p.languages || []).includes('ja'))) : p.enabled && p.language === 'en'));
    if (!providers.length) return { providers: 0, results: [] as any[] };
    const found = new Map<string, any>();
    // Japanese sources: search the Japanese title first; English: the English and romaji ones.
    const ordered = lang === 'ja' ? [...queries.filter(japanese), ...queries.filter(q => !japanese(q))] : queries.filter(q => !japanese(q));
    for (const query of ordered.slice(0, 3)) {
      const settled = await Promise.allSettled(providers.map((p: any) => deps.getProvider(p.id)?.search({ query, language: lang, sort: 'relevance', page: 1, signal: AbortSignal.timeout(20_000) })));
      settled.forEach((s, i) => {
        if (s.status !== 'fulfilled' || !s.value) return;
        for (const t of s.value.titles.slice(0, 8)) {
          const score = Math.min(...queries.map(q => titleRelevance(t, q)));
          const prev = found.get(t.id);
          if (!prev || score < prev.score) found.set(t.id, { id: t.id, title: t.title, coverUrl: t.coverUrl || null, provider: providers[i].name, score, own: providers[i].language === lang ? 0 : 1 });
        }
      });
      if ([...found.values()].some(r => r.score <= 1)) break;
    }
    // Same score: prefer sources in that language only (Shonen Jump+, Rawkuma) over many-language ones.
    return { providers: providers.length, results: [...found.values()].sort((a, b) => a.score - b.score || a.own - b.own).slice(0, 12).map(({ own, ...r }) => r) };
  }

  const pairOf = (user: string, id: string) => db.prepare('SELECT en_id, ja_id FROM jacks_lang_links WHERE user_id=? AND (en_id=? OR ja_id=?)').get(user, id, id) as any;
  const save = (user: string, en: string, ja: string) => {
    const before: any = db.prepare('SELECT ja_id FROM jacks_lang_links WHERE user_id=? AND en_id=?').get(user, en);
    if (before && before.ja_id !== ja) also(user, en, before.ja_id);
    db.prepare('DELETE FROM jacks_lang_links WHERE user_id=? AND (en_id=? OR ja_id=?)').run(user, en, ja);
    db.prepare('INSERT INTO jacks_lang_links(user_id,en_id,ja_id,at) VALUES(?,?,?,?)').run(user, en, ja, Date.now());
    // One AniList entry for both versions, so reading either updates it.
    const a: any = db.prepare('SELECT title_id, media_id FROM anilist_links WHERE user_id=? AND title_id IN (?,?)').all(user, en, ja);
    const media = (a as any[]).find(r => r.title_id === en)?.media_id || (a as any[])[0]?.media_id;
    if (media) for (const id of [en, ja]) db.prepare('INSERT OR IGNORE INTO anilist_links(user_id,title_id,media_id) VALUES(?,?,?)').run(user, id, media);
  };

  // Which version this is, and its partner if known. With find=1, searches for the partner.
  router.get('/', async (req, res) => {
    const id = z.string().min(3).max(500).parse(req.query.titleId);
    const user = uid(req);
    const pair = pairOf(user, id);
    // again=1: list the Japanese versions to pick a different one, whatever is linked now.
    if (pair && req.query.again === '1') {
      const { names: queries } = await names(user, pair.en_id);
      const { providers, results } = await search(user, 'ja', queries);
      res.json({ lang: pair.ja_id === id ? 'ja' : 'en', enId: pair.en_id, jaId: pair.ja_id, linked: true, want: 'ja', providers, candidates: results.filter(r => r.id !== pair.ja_id) });
      return;
    }
    if (pair) { res.json({ lang: pair.ja_id === id ? 'ja' : 'en', other: pair.ja_id === id ? pair.en_id : pair.ja_id, linked: true }); return; }
    const provider = deps.readProviders(user).find((p: any) => p.id === splitId(id).providerId);
    const lang = provider?.language === 'ja' ? 'ja' : 'en';
    if (req.query.find !== '1') { res.json({ lang, other: null, linked: false }); return; }
    const want = lang === 'ja' ? 'en' : 'ja';
    const { names: queries } = await names(user, id);
    const { providers, results } = await search(user, want, queries);
    // Confident: an exact title match, or one clear result.
    const best = results[0];
    const sure = best && (best.score <= 1 || (best.score <= 3 && results.filter(r => r.score <= 3).length === 1));
    if (sure) { if (want === 'ja') save(user, id, best.id); else save(user, best.id, id); }
    res.json({ lang, other: sure ? best.id : null, linked: !!sure, want, providers, candidates: results });
  });
  router.post('/', (req, res) => {
    const { titleId, otherId } = z.object({ titleId: z.string().min(3).max(500), otherId: z.string().min(3).max(500) }).parse(req.body);
    const user = uid(req);
    const lang = deps.readProviders(user).find((p: any) => p.id === splitId(titleId).providerId)?.language === 'ja' ? 'ja' : 'en';
    if (lang === 'ja') save(user, otherId, titleId); else save(user, titleId, otherId);
    res.json({ ok: true });
  });
  router.post('/also', (req, res) => {
    const { enId, jaId } = z.object({ enId: z.string().min(3).max(500), jaId: z.string().min(3).max(500) }).parse(req.body);
    also(uid(req), enId, jaId);
    res.json({ ok: true });
  });
  router.delete('/', (req, res) => {
    const id = z.string().min(3).max(500).parse(req.query.titleId);
    db.prepare('DELETE FROM jacks_lang_links WHERE user_id=? AND (en_id=? OR ja_id=?)').run(uid(req), id, id);
    db.prepare('DELETE FROM jacks_lang_also WHERE user_id=? AND (en_id=? OR ja_id=?)').run(uid(req), id, id);
    res.json({ ok: true });
  });
  return router;
}
