// Sekai server mode: running Sekai on an always-on server (e.g. a free Oracle Cloud VM) instead of a PC.
// Turned on with SEKAI_SERVER=1. Adds a password login in front of everything, and an "Import from PC"
// endpoint that takes the zip made by /api/sekai/export on the PC. The password lives (hashed) in
// data/sekai-server.json, set with `npm run password` on the server.
import type { Express, Request, Response, NextFunction } from 'express';
import express from 'express';
import multer from 'multer';
import cookieParser from 'cookie-parser';
import JSZip from 'jszip';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { execFile } from 'node:child_process';

export const serverMode = () => process.env.SEKAI_SERVER === '1';
/** Set for a friend's copy (see deploy/friend.sh). Copies share one host name, and cookies ignore the port,
 * so each copy keeps its sign-in under its own cookie name. */
export const sekaiInstance = () => /^[a-z][a-z0-9-]{0,19}$/.test(process.env.SEKAI_INSTANCE || '') ? process.env.SEKAI_INSTANCE! : '';
const COOKIE = sekaiInstance() ? `sekai_session_${sekaiInstance()}` : 'sekai_session';
const YEAR = 365 * 86400_000;

type Secrets = { salt: string; hash: string; secret: string };
const secretsFile = (dataDir: string) => join(dataDir, 'sekai-server.json');
const readSecrets = (dataDir: string): Secrets | null => { try { return JSON.parse(readFileSync(secretsFile(dataDir), 'utf8')); } catch { return null; } };

export function setPassword(dataDir: string, password: string) {
  if (password.length < 8) throw new Error('Use at least 8 characters.');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  // A new secret signs everyone out.
  const secret = randomBytes(32).toString('hex');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(secretsFile(dataDir) + '.tmp', JSON.stringify({ salt, hash, secret }), { mode: 0o600 });
  renameSync(secretsFile(dataDir) + '.tmp', secretsFile(dataDir));
}

const sign = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('base64url');
function validSession(req: Request, s: Secrets) {
  const raw = String(req.cookies?.[COOKIE] || '');
  const [expires, mac] = raw.split('.');
  if (!expires || !mac || Number(expires) < Date.now()) return false;
  const good = Buffer.from(sign(s.secret, expires)), given = Buffer.from(mac);
  return good.length === given.length && timingSafeEqual(good, given);
}

const page = (message = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#111214"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><title>Sekai — Sign in</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0e10;color:#eee;font:16px system-ui,-apple-system,sans-serif}
form{width:min(340px,88vw);padding:28px;border:1px solid #2a2c31;border-radius:16px;background:#15161a}
h1{margin:0 0 4px;font-size:26px}h1 span{color:#e8a25c}p{margin:0 0 20px;color:#9a9ca3;font-size:14px}
input{box-sizing:border-box;width:100%;padding:12px 14px;border-radius:10px;border:1px solid #33353b;background:#0d0e10;color:#eee;font:inherit}
button{margin-top:14px;width:100%;padding:12px;border:0;border-radius:10px;background:#e8a25c;color:#1a1208;font:inherit;font-weight:700;cursor:pointer}
.err{color:#ff7b7b;margin:12px 0 0;font-size:14px}</style></head>
<body><form method="post" action="/sekai-login"><h1>Sekai<span>.</span></h1><p>Enter your password to open your library.</p>
<input type="password" name="password" autocomplete="current-password" autofocus required aria-label="Password">
<button type="submit">Sign in</button>${message ? `<p class="err">${message}</p>` : ''}</form></body></html>`;

/** Password gate for server mode. Call before any other route is registered. */
export function installServerGate(app: Express, dataDir: string) {
  app.set('trust proxy', 'loopback');
  app.use(cookieParser());
  const attempts = new Map<string, { n: number; at: number }>();
  const open = (req: Request) =>
    req.path === '/sekai-login' || req.path === '/api/health' || req.path === '/api/yotei/summary' || req.path === '/api/discord/bridge' || req.path === '/api/lang/anki/pending' || req.path === '/api/lang/anki/delivered' || req.path === '/api/lang/anki/stats' || req.path === '/manifest.webmanifest' ||
    req.path === '/icon.svg' || req.path.startsWith('/icons/');
  app.post('/sekai-login', express.urlencoded({ extended: false, limit: '4kb' }), (req, res) => {
    const s = readSecrets(dataDir);
    if (!s) { res.status(503).type('html').send(page('No password is set yet. On the server, run: npm run password')); return; }
    const who = req.ip || 'x', now = Date.now();
    const a = attempts.get(who) && now - attempts.get(who)!.at < 15 * 60_000 ? attempts.get(who)! : { n: 0, at: now };
    if (a.n >= 10) { res.status(429).type('html').send(page('Too many tries. Wait 15 minutes.')); return; }
    const given = scryptSync(String(req.body?.password || ''), s.salt, 64), good = Buffer.from(s.hash, 'hex');
    if (given.length !== good.length || !timingSafeEqual(given, good)) {
      attempts.set(who, { n: a.n + 1, at: a.at });
      res.status(401).type('html').send(page('That password isn’t right.'));
      return;
    }
    attempts.delete(who);
    const expires = String(now + YEAR);
    res.cookie(COOKIE, `${expires}.${sign(s.secret, expires)}`, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: YEAR });
    res.redirect(303, '/');
  });
  app.get('/sekai-login', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.type('html').send(page()); });
  app.post('/sekai-logout', (_req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.redirect(303, '/sekai-login'); });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (open(req)) return next();
    const s = readSecrets(dataDir);
    if (s && validSession(req, s)) return next();
    res.setHeader('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) { res.status(401).setHeader('X-Sekai-Login', '1'); res.json({ error: { message: 'Sign in to Sekai first.', code: 'SIGN_IN' } }); return; }
    // The service worker and scripts must not be swapped for the login page.
    if (/\.(js|mjs|css|map|json|png|svg|ico|webp|woff2?)$/.test(req.path)) { res.sendStatus(401); return; }
    res.redirect(302, '/sekai-login');
  });
}

// Files and folders that make up "your Sekai" (no Windows runtimes, caches, logs or PC-only settings).
const ROOT_SKIP = /^(launcher-state\.json|launcher\.log|tray.*|phone-access\.json|setup\.lock|sekai-server\.json|import-pending\.zip|omnireader\.sqlite.*|backup-settings\.json|dictionary\.sqlite.*|anki-stats\.json)$/;
const DIRS = ['uploads', 'comic-sources/state/extensions', 'comic-sources/state/settings', 'comic-sources/state/android-compat'];
const FILES = ['comic-sources/state/database.mv.db', 'comic-sources/connection.json'];

/** Zip of everything a server needs, for "Move to server". The database is copied safely with VACUUM INTO. */
export async function buildExport(dataDir: string, vacuumInto: (file: string) => void) {
  const { readdirSync, statSync } = await import('node:fs');
  const zip = new JSZip();
  const skipped: string[] = [];
  // Windows keeps some files locked while Sekai runs (the comic engine's database, logs). Skip those rather than fail.
  const add = (name: string, full: string) => {
    try { zip.file(name, readFileSync(full)); }
    catch (error: any) {
      if (['EBUSY', 'EPERM', 'EACCES'].includes(error?.code)) skipped.push(name); else throw error;
    }
  };
  const tmp = join(dataDir, `export-${Date.now()}.sqlite`);
  try {
    vacuumInto(tmp);
    zip.file('omnireader.sqlite', readFileSync(tmp));
  } finally { rmSync(tmp, { force: true }); }
  for (const name of readdirSync(dataDir)) {
    const full = join(dataDir, name);
    if (ROOT_SKIP.test(name) || /^export-\d+\.sqlite$/.test(name) || !statSync(full).isFile()) continue;
    add(name, full);
  }
  const walk = (rel: string) => {
    const full = join(dataDir, rel);
    if (!existsSync(full)) return;
    for (const name of readdirSync(full)) {
      const r = `${rel}/${name}`, f = join(dataDir, r);
      if (statSync(f).isDirectory()) walk(r); else add(r, f);
    }
  };
  for (const d of DIRS) walk(d);
  for (const f of FILES) if (existsSync(join(dataDir, f))) add(f, join(dataDir, f));
  // Without its database the comic engine's saved state is half a set: leave it all out and set sources up again on the server.
  if (skipped.some(name => name.startsWith('comic-sources/'))) zip.remove('comic-sources');
  zip.file('sekai-export.json', JSON.stringify({ version: 1, at: new Date().toISOString(), skipped }));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

/** Server mode: accept an export zip, then restart (systemd starts Sekai again and applyPendingImport unpacks it). */
export function installImport(app: Express, dataDir: string) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 1024, files: 1 } });
  app.post('/api/sekai/import', upload.single('file'), async (req, res) => {
    if (req.get('X-OmniReader') !== '1' || !req.file) { res.status(400).json({ error: { message: 'Choose the file you saved from Sekai on your PC.' } }); return; }
    let zip: JSZip;
    try { zip = await JSZip.loadAsync(req.file.buffer); } catch { res.status(400).json({ error: { message: "That isn't a Sekai export file." } }); return; }
    if (!zip.file('sekai-export.json') || !zip.file('omnireader.sqlite')) { res.status(400).json({ error: { message: "That isn't a Sekai export file." } }); return; }
    writeFileSync(join(dataDir, 'import-pending.zip'), req.file.buffer, { mode: 0o600 });
    res.json({ ok: true, restarting: true });
    setTimeout(() => process.exit(0), 800);
  });
}

/** Run at start-up, before the database opens: unpack an uploaded export over the data folder. */
export async function applyPendingImport(dataDir: string) {
  const file = join(dataDir, 'import-pending.zip');
  if (!existsSync(file)) return;
  const zip = await JSZip.loadAsync(readFileSync(file));
  for (const ext of ['', '-wal', '-shm']) rmSync(join(dataDir, 'omnireader.sqlite' + ext), { force: true });
  rmSync(join(dataDir, 'comic-sources', 'state', 'database.mv.db'), { force: true });
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || name === 'sekai-export.json') continue;
    const target = normalize(join(dataDir, name));
    if (!target.startsWith(normalize(dataDir) + sep)) continue; // never write outside data/
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, await entry.async('nodebuffer'), { mode: 0o600 });
  }
  rmSync(file, { force: true });
  console.log('Sekai: imported your library from the PC.');
}

/** Server mode: Settings → This server → Check for updates / Update now. Pulls the latest Sekai from
 * GitHub as the service's own user (it owns the install), then exits so systemd starts the new version. */
export function installUpdater(app: Express) {
  const run = (cmd: string, args: string[], timeout = 120_000) => new Promise<string>((done, fail) =>
    execFile(cmd, args, { cwd: process.cwd(), timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? fail(new Error((stderr || error.message).trim().split('\n').pop() || 'Update failed.')) : done(stdout.trim())));
  const git = (...args: string[]) => run('git', args);
  let busy = false;
  const guard = (req: Request, res: Response) => {
    if (req.get('X-OmniReader') !== '1') { res.status(400).json({ error: { message: 'Bad request.' } }); return false; }
    if (busy) { res.status(409).json({ error: { message: 'An update is already running.' } }); return false; }
    return true;
  };
  const check = async () => {
    await git('fetch', '--depth', '50', 'origin', 'main');
    const [head, latest] = [await git('rev-parse', 'HEAD'), await git('rev-parse', 'FETCH_HEAD')];
    const changes = head === latest ? [] : (await git('log', '--format=%s', 'HEAD..FETCH_HEAD').catch(() => '')).split('\n').filter(Boolean);
    return { current: head.slice(0, 7), latest: latest.slice(0, 7), upToDate: head === latest, changes: changes.slice(0, 20), behind: changes.length };
  };
  app.get('/api/sekai/version', async (_req, res) => {
    try { res.json({ current: (await git('rev-parse', 'HEAD')).slice(0, 7), date: await git('log', '-1', '--format=%cI') }); }
    catch { res.json({ current: null }); }
  });
  app.post('/api/sekai/update/check', async (req, res) => {
    if (!guard(req, res)) return;
    busy = true;
    try { res.json(await check()); }
    catch (error: any) { res.status(502).json({ error: { message: `Couldn't reach GitHub: ${error.message}` } }); }
    finally { busy = false; }
  });
  app.post('/api/sekai/update', async (req, res) => {
    if (!guard(req, res)) return;
    busy = true;
    try {
      const state = await check();
      if (state.upToDate) { res.json({ ...state, restarting: false }); return; }
      const lock = () => { try { return readFileSync('package-lock.json', 'utf8'); } catch { return ''; } };
      const before = lock();
      await git('reset', '--hard', 'FETCH_HEAD');
      if (lock() !== before) await run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], 10 * 60_000);
      // Friends' copies run the same files: restart them onto the new version too (allowed by deploy/friend.sh).
      await run('sudo', ['-n', '/usr/bin/systemctl', 'restart', 'sekai-friend@*'], 60_000).catch(() => {});
      res.json({ ...state, restarting: true });
      setTimeout(() => process.exit(0), 800);
    } catch (error: any) {
      res.status(500).json({ error: { message: error.message || 'Update failed.' } });
    } finally { busy = false; }
  });
}
