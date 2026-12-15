// Sekai: Japanese learning. A JMdict dictionary (English meanings, from the jmdict-simplified project, CC BY-SA)
// for tap-a-word lookups while reading, and Anki cards from what you look up.
//   On iPhone the card opens in AnkiMobile (anki://x-callback-url/addnote).
//   Elsewhere it waits in a queue, and the Sekai on your PC adds it to Anki desktop through the AnkiConnect
//   add-on (http://127.0.0.1:8765), straight from its own queue, or from your server's through the bridge link
//   (Settings → Discord). AnkiWeb sync then puts it on every device.
import express, { Router, type Request } from 'express';
import { z } from 'zod';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import JSZip from 'jszip';
import type { DB } from './db';
import { deinflect, fits, toHiragana, isJapanese, type Candidate } from './lang-deinflect';

const RELEASES = 'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest';
const ANKI = 'http://127.0.0.1:8765';
// Text in manga pages: the sekai-ocr service (deploy/ocr.sh, manga-ocr) on the same machine.
const OCR = (process.env.SEKAI_OCR_URL || 'http://127.0.0.1:7331').replace(/\/$/, '');
const day = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
type AnkiSettings = { deck: string; model: string; front: string; back: string; tags: string; profile: string };
const DEFAULTS: AnkiSettings = { deck: 'Sekai', model: 'Basic', front: 'Front', back: 'Back', tags: 'sekai', profile: '' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Builds the dictionary database from jmdict-simplified's jmdict-eng JSON. */
export function buildDictionary(file: string, json: any) {
  rmSync(file, { force: true });
  const d = new DatabaseSync(file);
  d.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;
    CREATE TABLE entries(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE forms(form TEXT NOT NULL, entry INTEGER NOT NULL, common INTEGER NOT NULL);
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  const putEntry = d.prepare('INSERT INTO entries(id,data) VALUES(?,?)');
  const putForm = d.prepare('INSERT INTO forms(form,entry,common) VALUES(?,?,?)');
  d.exec('BEGIN');
  let count = 0;
  for (const w of json.words || []) {
    const id = Number(w.id);
    const common = (w.kanji || []).some((k: any) => k.common) || (w.kana || []).some((k: any) => k.common) ? 1 : 0;
    const data = {
      k: (w.kanji || []).map((k: any) => [k.text, k.common ? 1 : 0]),
      r: (w.kana || []).map((k: any) => [k.text, k.common ? 1 : 0, (k.appliesToKanji || ['*']).includes('*') ? null : k.appliesToKanji]),
      s: (w.sense || []).map((s: any) => ({ p: s.partOfSpeech || [], g: (s.gloss || []).map((g: any) => g.text), m: s.misc || [], i: (s.info || []).join('; ') || undefined })),
    };
    putEntry.run(id, JSON.stringify(data));
    const forms = new Set<string>();
    for (const k of w.kanji || []) forms.add(k.text);
    for (const k of w.kana || []) { forms.add(k.text); forms.add(toHiragana(k.text)); }
    for (const f of forms) putForm.run(f, id, common);
    count++;
  }
  d.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run('tags', JSON.stringify(json.tags || {}));
  d.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run('version', String(json.dictDate || json.version || ''));
  d.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run('count', String(count));
  d.exec('COMMIT; CREATE INDEX forms_form ON forms(form);');
  d.close();
  return count;
}

export function langRoutes(db: DB, dataDir: string, onServer: boolean) {
  const router = Router();
  db.exec(`CREATE TABLE IF NOT EXISTS jacks_anki_cards(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    word TEXT NOT NULL, fields TEXT NOT NULL, status TEXT NOT NULL, error TEXT, done_at INTEGER)`);
  db.exec('CREATE TABLE IF NOT EXISTS jacks_lang_days(user_id TEXT NOT NULL, day TEXT NOT NULL, lookups INTEGER NOT NULL DEFAULT 0, scans INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, day))');
  const count = (user: string, what: 'lookups' | 'scans') => db.prepare(`INSERT INTO jacks_lang_days(user_id,day,${what}) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET ${what}=${what}+1`).run(user, day());
  const statsFile = join(dataDir, 'anki-stats.json');
  const uid = (req: Request) => req.user!.id;
  const dictFile = join(dataDir, 'dictionary.sqlite');
  const settingsFile = join(dataDir, 'anki.json');
  const readSettings = (): AnkiSettings => { try { return { ...DEFAULTS, ...JSON.parse(readFileSync(settingsFile, 'utf8')) }; } catch { return { ...DEFAULTS }; } };

  // ---- Dictionary ----
  let dict: DatabaseSync | null = null, tags: Record<string, string> = {};
  let install: { state: 'idle' | 'downloading' | 'building' | 'error'; progress: number; error?: string } = { state: 'idle', progress: 0 };
  const openDict = () => {
    if (dict) return dict;
    if (!existsSync(dictFile)) return null;
    try {
      dict = new DatabaseSync(dictFile, { readOnly: true });
      tags = JSON.parse((dict.prepare("SELECT value FROM meta WHERE key='tags'").get() as any)?.value || '{}');
      return dict;
    } catch { dict = null; return null; }
  };
  const dictInfo = () => {
    const d = openDict();
    if (!d) return { state: install.state === 'idle' ? 'missing' : install.state, progress: install.progress, error: install.error || null };
    const meta = Object.fromEntries((d.prepare('SELECT key,value FROM meta').all() as any[]).filter(r => r.key !== 'tags').map(r => [r.key, r.value]));
    return { state: install.state === 'idle' || install.state === 'error' ? 'ready' : install.state, progress: install.progress, entries: Number(meta.count || 0), version: meta.version || null, error: install.error || null };
  };
  async function installDictionary() {
    install = { state: 'downloading', progress: 0 };
    try {
      const release = await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Sekai' }, signal: AbortSignal.timeout(20_000) }).then(r => r.ok ? r.json() : Promise.reject(new Error(`GitHub answered ${r.status}`)));
      const asset = (release.assets || []).find((a: any) => /^jmdict-eng-\d[^/]*\.json\.zip$/.test(a.name));
      if (!asset) throw new Error('No English JMdict file in the latest jmdict-simplified release.');
      const response = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Sekai' } });
      if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}).`);
      const total = Number(response.headers.get('content-length')) || asset.size || 0;
      const chunks: Uint8Array[] = []; let got = 0;
      for await (const chunk of response.body as any) { chunks.push(chunk); got += chunk.length; install.progress = total ? Math.min(99, Math.round(got / total * 100)) : 0; }
      install = { state: 'building', progress: 0 };
      const zip = await JSZip.loadAsync(Buffer.concat(chunks));
      const name = Object.keys(zip.files).find(n => n.endsWith('.json'));
      if (!name) throw new Error('The dictionary download had no JSON file in it.');
      const json = JSON.parse(await zip.file(name)!.async('string'));
      dict?.close(); dict = null;
      const tmp = dictFile + '.building';
      buildDictionary(tmp, json);
      renameSync(tmp, dictFile);
      install = { state: 'idle', progress: 100 };
    } catch (error: any) {
      install = { state: 'error', progress: 0, error: error?.message || 'Dictionary download failed.' };
    }
  }

  const label = (pos: string) => tags[pos] || pos;
  function lookup(text: string) {
    const d = openDict();
    if (!d) return null;
    const chars = [...text.replace(/^\s+/, '')].slice(0, 16);
    if (!chars.length || !isJapanese(chars[0])) return { matched: 0, results: [] };
    const getForms = d.prepare('SELECT entry, common FROM forms WHERE form=?');
    const getEntry = d.prepare('SELECT data FROM entries WHERE id=?');
    const found = new Map<number, any>();
    let matched = 0;
    for (let len = chars.length; len > 0; len--) {
      const surface = chars.slice(0, len).join('');
      const candidates: Candidate[] = [];
      for (const variant of new Set([surface, toHiragana(surface)])) candidates.push(...deinflect(variant));
      // "勉強しました" deinflects to "勉強する": する-nouns are listed without する.
      for (const c of [...candidates]) if (c.type === 'vs' && c.term.endsWith('する') && c.term.length > 2) candidates.push({ term: c.term.slice(0, -2), type: 'vs', reasons: c.reasons });
      for (const c of candidates) {
        for (const f of getForms.all(c.term) as any[]) {
          if (found.has(f.entry)) continue;
          const data = JSON.parse((getEntry.get(f.entry) as any).data);
          const pos = data.s.flatMap((s: any) => s.p);
          const isSuruNoun = c.type === 'vs' && !c.term.endsWith('する');
          if (!(isSuruNoun ? pos.includes('vs') : fits(c.type, pos))) continue;
          found.set(f.entry, { id: f.entry, len, term: c.term, reasons: c.reasons, common: !!f.common, data });
          if (!matched) matched = len;
        }
      }
      if (found.size >= 12) break;
    }
    const results = [...found.values()]
      .sort((a, b) => b.len - a.len || Number(b.common) - Number(a.common) || a.reasons.length - b.reasons.length)
      .slice(0, 8)
      .map(r => {
        const kanji = r.data.k.map(([t, c]: any) => ({ text: t, common: !!c }));
        const readings = r.data.r.map(([t, c, only]: any) => ({ text: t, common: !!c, only }));
        // Show the spelling that was actually read (kanji if it was in kanji, else the first reading).
        const word = kanji.find((k: any) => k.text === r.term)?.text || (readings.some((k: any) => toHiragana(k.text) === toHiragana(r.term)) ? null : kanji[0]?.text) || null;
        const reading = (word ? readings.find((k: any) => !k.only || k.only.includes(word)) : readings.find((k: any) => toHiragana(k.text) === toHiragana(r.term))) || readings[0];
        return {
          id: r.id, len: r.len, common: r.common, reasons: r.reasons,
          word: word || reading?.text, reading: word ? reading?.text : null,
          other: [...kanji.map((k: any) => k.text), ...readings.map((k: any) => k.text)].filter(t => t !== (word || reading?.text) && t !== reading?.text).slice(0, 4),
          senses: r.data.s.slice(0, 6).map((s: any) => ({ pos: s.p.map(label), gloss: s.g, misc: s.m.map(label), info: s.i || null })),
        };
      });
    return { matched, results };
  }

  // ---- Text in manga pages ----
  let ocrState = { at: 0, ready: false, loading: false, error: null as string | null, installed: false };
  async function ocrStatus() {
    if (Date.now() - ocrState.at < (ocrState.ready ? 60_000 : 8_000)) return ocrState;
    const r = await fetch(`${OCR}/health`, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    const j: any = r?.ok ? await r.json().catch(() => null) : null;
    ocrState = { at: Date.now(), installed: !!j, ready: !!j?.ready, loading: !!j && !j.ready && !j.error, error: j?.error || null };
    return ocrState;
  }

  // ---- Anki cards ----
  const fieldsFor = (s: AnkiSettings, c: { word: string; surface?: string; reading?: string | null; meanings: string[]; sentence?: string; source?: string }) => {
    const bold = esc(c.surface || c.word);
    const sentence = c.sentence ? esc(c.sentence).replace(bold, `<b>${bold}</b>`) : '';
    return {
      [s.front]: `<div style="font-size:2em">${esc(c.word)}</div>${sentence ? `<div style="font-size:1.15em;margin-top:.6em">${sentence}</div>` : ''}`,
      [s.back]: `${c.reading ? `<div style="font-size:1.4em">${esc(c.reading)}</div>` : ''}<ol style="text-align:left;display:inline-block;margin:.5em 0">${c.meanings.slice(0, 4).map(m => `<li>${esc(m)}</li>`).join('')}</ol>${c.source ? `<div style="color:#888;font-size:.8em">${esc(c.source)}</div>` : ''}`,
    };
  };
  const mobileUrl = (s: AnkiSettings, fields: Record<string, string>) => {
    const q = new URLSearchParams();
    if (s.profile) q.set('profile', s.profile);
    q.set('type', s.model); q.set('deck', s.deck);
    for (const [k, v] of Object.entries(fields)) q.set(`fld${k}`, v);
    if (s.tags) q.set('tags', s.tags);
    return `anki://x-callback-url/addnote?${q.toString().replace(/\+/g, '%20')}`;
  };

  // The bridge key from Settings → Discord also lets your PC collect cards.
  const bridgeOk = (req: Request) => {
    let key = ''; try { key = JSON.parse(readFileSync(join(dataDir, 'discord-bridge.json'), 'utf8')).token || ''; } catch { /* none */ }
    const given = String(req.get('authorization') || '').replace(/^Bearer /, '');
    return onServer && !!key && given.length === key.length && timingSafeEqual(Buffer.from(given), Buffer.from(key));
  };
  let pcSeen = 0, ankiState: { ok: boolean; error: string | null; at: number } = { ok: false, error: null, at: 0 };

  async function anki(action: string, params: object) {
    const r = await fetch(ANKI, { method: 'POST', body: JSON.stringify({ action, version: 6, params }), signal: AbortSignal.timeout(8_000) });
    const j: any = await r.json();
    if (j.error) throw new Error(String(j.error));
    return j.result;
  }
  /** Adds cards to Anki desktop. Returns one result per card. */
  async function toAnki(cards: { id: number; fields: Record<string, string>; settings: AnkiSettings }[]) {
    const results: { id: number; ok: boolean; error?: string }[] = [];
    const decks = new Set<string>();
    for (const c of cards) {
      try {
        if (!decks.has(c.settings.deck)) { await anki('createDeck', { deck: c.settings.deck }); decks.add(c.settings.deck); }
        await anki('addNote', { note: { deckName: c.settings.deck, modelName: c.settings.model, fields: c.fields, tags: c.settings.tags.split(/\s+/).filter(Boolean), options: { allowDuplicate: false, duplicateScope: 'deck' } } });
        results.push({ id: c.id, ok: true });
      } catch (error: any) {
        const msg = String(error?.message || error);
        if (/duplicate/i.test(msg)) results.push({ id: c.id, ok: true, error: 'Already in Anki' });
        else if (error?.cause || error?.name === 'TimeoutError' || /fetch failed/i.test(msg)) throw Object.assign(new Error('Anki isn\'t open, or the AnkiConnect add-on isn\'t installed.'), { offline: true });
        else results.push({ id: c.id, ok: false, error: msg });
      }
    }
    return results;
  }
  const mark = (results: { id: number; ok: boolean; error?: string }[]) => {
    const up = db.prepare("UPDATE jacks_anki_cards SET status=?, error=?, done_at=? WHERE id=? AND status='pending'");
    for (const r of results) up.run(r.ok ? 'added' : 'failed', r.error || null, Date.now(), r.id);
  };

  // On a PC: deliver this Sekai's own queue, and the server's through the bridge.
  async function deliver() {
    if (onServer) return;
    let contacted = false;
    try {
      const own = db.prepare("SELECT id, fields FROM jacks_anki_cards WHERE status='pending' ORDER BY id LIMIT 50").all() as any[];
      if (own.length) { contacted = true; mark(await toAnki(own.map(r => ({ id: r.id, ...JSON.parse(r.fields) })))); }
      let bridge: { bridgeUrl?: string; bridgeToken?: string } = {};
      try { bridge = JSON.parse(readFileSync(join(dataDir, 'discord.json'), 'utf8')); } catch { /* none */ }
      if (bridge.bridgeUrl && bridge.bridgeToken) {
        const headers = { Authorization: `Bearer ${bridge.bridgeToken}`, 'Content-Type': 'application/json', 'X-OmniReader': '1' };
        const r = await fetch(`${bridge.bridgeUrl}/api/lang/anki/pending`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
        const cards = r?.ok ? (await r.json()).cards || [] : [];
        if (cards.length) {
          contacted = true;
          const results = await toAnki(cards);
          await fetch(`${bridge.bridgeUrl}/api/lang/anki/delivered`, { method: 'POST', headers, body: JSON.stringify({ results }), signal: AbortSignal.timeout(10_000) }).catch(() => null);
        }
      }
      if (contacted) ankiState = { ok: true, error: null, at: Date.now() };
    } catch (error: any) {
      ankiState = { ok: false, error: error?.message || 'Couldn\'t reach Anki.', at: Date.now() };
    }
  }
  // Review numbers from Anki desktop for Stats, every half hour while Anki is open; sent on to the server too.
  let statsAt = 0;
  async function collectStats() {
    if (onServer || Date.now() - statsAt < 30 * 60_000) return;
    statsAt = Date.now();
    try {
      const s = readSettings();
      const byDay = (await anki('getNumCardsReviewedByDay', {}) as [string, number][]).sort((a, b) => a[0] < b[0] ? 1 : -1);
      const decks = await anki('getDeckStats', { decks: [s.deck] }).catch(() => ({})) as Record<string, any>;
      const deck: any = Object.values(decks || {})[0] || null;
      const mature = await anki('findCards', { query: `deck:"${s.deck}" prop:ivl>=21` }).catch(() => []) as number[];
      const stats = { at: Date.now(), deck: s.deck, days: byDay.slice(0, 120), deckCards: deck?.total_in_deck ?? null, newCards: deck?.new_count ?? null, due: (deck?.review_count ?? 0) + (deck?.learn_count ?? 0), mature: mature.length };
      writeFileSync(statsFile, JSON.stringify(stats));
      let bridge: { bridgeUrl?: string; bridgeToken?: string } = {};
      try { bridge = JSON.parse(readFileSync(join(dataDir, 'discord.json'), 'utf8')); } catch { /* none */ }
      if (bridge.bridgeUrl && bridge.bridgeToken) await fetch(`${bridge.bridgeUrl}/api/lang/anki/stats`, { method: 'POST', headers: { Authorization: `Bearer ${bridge.bridgeToken}`, 'Content-Type': 'application/json', 'X-OmniReader': '1' }, body: JSON.stringify(stats), signal: AbortSignal.timeout(10_000) }).catch(() => null);
    } catch { statsAt = Date.now() - 25 * 60_000; /* Anki closed: try again in 5 minutes */ }
  }
  const timer = setInterval(() => { void deliver(); void collectStats(); }, 20_000); timer.unref();
  // Only try Anki when there's something to add, or when asked (Check Anki).
  const hasWork = () => !!db.prepare("SELECT 1 FROM jacks_anki_cards WHERE status='pending' LIMIT 1").get();

  // ---- Routes ----
  router.get('/status', async (req, res) => {
    const s = readSettings();
    const recent = (db.prepare('SELECT id, word, status, error, created_at, done_at FROM jacks_anki_cards WHERE user_id=? ORDER BY id DESC LIMIT 20').all(uid(req)) as any[]);
    const pending = Number((db.prepare("SELECT COUNT(*) n FROM jacks_anki_cards WHERE user_id=? AND status='pending'").get(uid(req)) as any).n);
    const o = await ocrStatus();
    res.json({ dictionary: dictInfo(), ocr: { installed: o.installed, ready: o.ready, loading: o.loading, error: o.error }, anki: { settings: s, pending, recent, server: onServer, pc: onServer ? { seen: pcSeen ? Date.now() - pcSeen : null } : null, desktop: onServer ? null : ankiState } });
  });
  router.post('/dictionary/install', (_req, res) => {
    if (install.state === 'downloading' || install.state === 'building') { res.json({ dictionary: dictInfo() }); return; }
    void installDictionary();
    res.json({ dictionary: dictInfo() });
  });
  router.get('/lookup', (req, res) => {
    const text = String(req.query.text || '').slice(0, 40);
    const result = lookup(text);
    if (!result) { res.status(409).json({ error: { message: 'Download the Japanese dictionary first (Settings → Japanese & Anki).' } }); return; }
    if (req.query.count !== '0' && result.matched) count(uid(req), 'lookups');
    res.set('Cache-Control', 'private, max-age=3600').json(result);
  });
  router.put('/anki/settings', (req, res) => {
    const name = z.string().trim().min(1).max(100);
    const input = z.object({ deck: name, model: name, front: name, back: name, tags: z.string().trim().max(200), profile: z.string().trim().max(100) }).partial().strict().parse(req.body);
    const next = { ...readSettings(), ...input };
    writeFileSync(settingsFile + '.tmp', JSON.stringify(next)); renameSync(settingsFile + '.tmp', settingsFile);
    res.json({ settings: next });
  });
  router.post('/anki/add', (req, res) => {
    const input = z.object({ word: z.string().trim().min(1).max(60), reading: z.string().trim().max(60).nullable().optional(), meanings: z.array(z.string().max(300)).min(1).max(8), surface: z.string().trim().max(60).optional(),
      sentence: z.string().trim().max(400).optional(), source: z.string().trim().max(200).optional(), mobile: z.boolean().optional() }).strict().parse(req.body);
    const s = readSettings(), fields = fieldsFor(s, input);
    const status = input.mobile ? 'mobile' : 'pending';
    const id = Number(db.prepare('INSERT INTO jacks_anki_cards(user_id,created_at,word,fields,status) VALUES(?,?,?,?,?)').run(uid(req), Date.now(), input.word, JSON.stringify({ fields, settings: s }), status).lastInsertRowid);
    if (!input.mobile && !onServer) void deliver();
    res.json({ id, status, url: input.mobile ? mobileUrl(s, fields) : null });
  });
  router.post('/anki/check', async (_req, res) => {
    if (onServer) { res.json({ pc: { seen: pcSeen ? Date.now() - pcSeen : null } }); return; }
    try { await anki('version', {}); ankiState = { ok: true, error: null, at: Date.now() }; }
    catch { ankiState = { ok: false, error: 'Anki isn\'t open, or the AnkiConnect add-on isn\'t installed.', at: Date.now() }; }
    if (ankiState.ok && hasWork()) await deliver();
    res.json({ desktop: ankiState });
  });
  router.post('/anki/retry', (req, res) => {
    db.prepare("UPDATE jacks_anki_cards SET status='pending', error=NULL WHERE user_id=? AND status='failed'").run(uid(req));
    if (!onServer) void deliver();
    res.json({ ok: true });
  });
  router.post('/ocr', express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '6mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) { res.status(400).json({ error: { message: 'Send an image.' } }); return; }
    const r = await fetch(`${OCR}/ocr`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: req.body, signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (!r) { ocrState.at = 0; res.status(503).json({ error: { message: onServer ? 'Text reading isn\'t installed on the server yet (see Settings → Japanese & Anki).' : 'Text reading runs on your Sekai server, not on this PC.' } }); return; }
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) { res.status(r.status === 503 ? 503 : 502).json({ error: { message: j.error || 'Couldn\'t read that.' } }); return; }
    count(uid(req), 'scans');
    res.json({ text: String(j.text || '').trim() });
  });
  router.get('/stats', (req, res) => {
    const user = uid(req);
    let anki: any = null; try { anki = JSON.parse(readFileSync(statsFile, 'utf8')); } catch { /* none yet */ }
    const days = db.prepare('SELECT day, lookups, scans FROM jacks_lang_days WHERE user_id=? ORDER BY day DESC LIMIT 120').all(user);
    const added = db.prepare("SELECT strftime('%Y-%m-%d', created_at/1000, 'unixepoch', 'localtime') day, COUNT(*) n FROM jacks_anki_cards WHERE user_id=? AND status IN ('added','mobile','pending') GROUP BY day ORDER BY day DESC LIMIT 120").all(user);
    const totals: any = db.prepare("SELECT COUNT(*) cards FROM jacks_anki_cards WHERE user_id=? AND status IN ('added','mobile','pending')").get(user);
    const sums: any = db.prepare('SELECT COALESCE(SUM(lookups),0) lookups, COALESCE(SUM(scans),0) scans FROM jacks_lang_days WHERE user_id=?').get(user);
    res.json({ today: day(), anki, days, added, totals: { cards: Number(totals.cards), lookups: Number(sums.lookups), scans: Number(sums.scans) } });
  });
  // Server ⇄ PC (bridge key, open past the sign-in page).
  router.post('/anki/stats', (req, res) => {
    if (!bridgeOk(req)) { res.status(401).json({ error: { message: 'Bad key.' } }); return; }
    const body = z.object({ at: z.number(), deck: z.string().max(100), days: z.array(z.tuple([z.string().max(10), z.number()])).max(400), deckCards: z.number().nullable(), newCards: z.number().nullable(), due: z.number(), mature: z.number() }).parse(req.body);
    writeFileSync(statsFile, JSON.stringify(body));
    res.json({ ok: true });
  });
  router.get('/anki/pending', (req, res) => {
    if (!bridgeOk(req)) { res.status(401).json({ error: { message: 'Bad key.' } }); return; }
    pcSeen = Date.now();
    const cards = (db.prepare("SELECT id, fields FROM jacks_anki_cards WHERE status='pending' ORDER BY id LIMIT 50").all() as any[]).map(r => ({ id: r.id, ...JSON.parse(r.fields) }));
    res.set('Cache-Control', 'no-store').json({ cards });
  });
  router.post('/anki/delivered', (req, res) => {
    if (!bridgeOk(req)) { res.status(401).json({ error: { message: 'Bad key.' } }); return; }
    const { results } = z.object({ results: z.array(z.object({ id: z.number().int(), ok: z.boolean(), error: z.string().max(300).optional() })).max(100) }).parse(req.body);
    mark(results);
    res.json({ ok: true });
  });
  router.use((error: any, _req: Request, res: any, _next: any) => {
    if (error instanceof z.ZodError) { res.status(400).json({ error: { message: 'Check the values and try again.' } }); return; }
    res.status(500).json({ error: { message: 'Something went wrong.' } });
  });
  return { router, close: () => { clearInterval(timer); dict?.close(); } };
}
