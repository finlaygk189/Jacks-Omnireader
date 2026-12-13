import { PhoneAccess } from './phone-access';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import {timingSafeEqual} from 'node:crypto';
import { createApp } from './app';
import { serverMode, applyPendingImport } from './server-mode';

if (serverMode()) await applyPendingImport(resolve(process.env.DATA_DIR || './data'));

const production = process.env.NODE_ENV === 'production';
process.umask(0o077);
const { app, db, comics, novels, updates, tracking } = createApp();
if(process.env.OMNIREADER_LAUNCH_TOKEN){
  const token=process.env.OMNIREADER_LAUNCH_TOKEN;
  app.post('/local-launcher/stop',async(req,res)=>{
    const supplied=req.get('X-OmniReader-Launch')||'';
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'')||!/^[a-f0-9]{64}$/.test(supplied)||supplied.length!==token.length||!timingSafeEqual(Buffer.from(supplied),Buffer.from(token))){res.sendStatus(403);return;}
    await phone?.close();
    updates.close();
    tracking.close();
    await novels.close();
    await comics.close();
    res.json({ok:true});setImmediate(()=>{server.close(()=>{db.close();process.exit(0);});setTimeout(()=>process.exit(0),1000).unref();});
  });
}
if (production || process.env.OMNIREADER_BUNDLED==='1') {
  const dist = resolve('dist');
  if (!existsSync(resolve(dist, 'index.html')))
    throw new Error('Run npm run build before starting production.');
  app.use(
    express.static(dist, {
      maxAge: '1h',
      setHeaders: (res, path) => {
        if (
          path.endsWith('sw.js') ||
          path.endsWith('index.html') ||
          path.endsWith('manifest.webmanifest')
        )
          res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT) || 3000;
const host = '127.0.0.1';
// No Phone Access on a server: it sits behind Tailscale and a password instead.
const phone = serverMode() ? undefined : new PhoneAccess(app, resolve(process.env.DATA_DIR || './data'), port);
app.locals.phoneAccess = phone;
const server = app.listen(port, host, () =>
  console.log(
    `Sekai listening on port ${port} (${production ? 'production' : 'development'})`,
  ),
);
await phone?.start();
server.requestTimeout = 120_000;
server.headersTimeout = 30_000;
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(async () => {
      await phone?.close();
      updates.close();
    tracking.close();
      await novels.close();
      await comics.close();
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 15_000).unref();
  });
