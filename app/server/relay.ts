// Sekai: use your PC's home internet for manga sources that block your server (Cloudflare bans many
// data-centre addresses outright, e.g. MangaFire).
//   On the PC (bridge link pasted in Settings → Discord): a small SOCKS5 proxy, only on the PC's Tailscale
//   address, only for web ports, with a password derived from the bridge key. The PC tells the server its
//   address each time it collects your Discord status.
//   On the server (Settings → This server → "Use my PC's internet for manga"): while the PC is reachable, the
//   comic engine connects through it; when the PC goes away, it goes back to connecting directly. Each
//   switch restarts the comic engine (about half a minute).
import net from 'node:net';
import os from 'node:os';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';

export const RELAY_PORT = Number(process.env.SEKAI_RELAY_PORT || 1081);
export const relayPassword = (token: string) => createHash('sha256').update(`${token}:sekai-relay`).digest('hex').slice(0, 32);
const tailscaleIp = () => Object.values(os.networkInterfaces()).flat().find(a => a && a.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address))?.address || null;

/** PC side: run the proxy while there's a bridge link and a Tailscale address. Returns "ip:port" to announce, or null. */
export function pcRelay(dataDir: string) {
  let server: net.Server | null = null, boundIp: string | null = null, boundToken = '';
  const bridgeToken = (): string => { try { return JSON.parse(readFileSync(join(dataDir, 'discord.json'), 'utf8')).bridgeToken || ''; } catch { return ''; } };
  const stop = () => { server?.close(); server = null; boundIp = null; };
  function start(ip: string, token: string) {
    const password = Buffer.from(relayPassword(token));
    server = net.createServer(socket => serve(socket, password));
    server.on('error', () => stop());
    server.listen(RELAY_PORT, ip);
    boundIp = ip; boundToken = token;
  }
  return {
    /** Called before each bridge poll. */
    address(): string | null {
      const token = bridgeToken(), ip = tailscaleIp();
      if (!token || !ip) { stop(); return null; }
      if (!server || boundIp !== ip || boundToken !== token) { stop(); start(ip, token); }
      return `${ip}:${RELAY_PORT}`;
    },
    close: stop,
  };
}

// A minimal SOCKS5 server: username/password only, CONNECT only, ports 80 and 443 only.
function serve(socket: net.Socket, password: Buffer) {
  let buf = Buffer.alloc(0), stage: 'hello' | 'auth' | 'request' = 'hello';
  socket.setTimeout(30_000, () => socket.destroy());
  socket.on('error', () => socket.destroy());
  const onData = (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > 1024) { socket.destroy(); return; }
    if (stage === 'hello') {
      if (buf.length < 2 || buf.length < 2 + buf[1]) return;
      const methods = buf.subarray(2, 2 + buf[1]);
      buf = buf.subarray(2 + buf[1]);
      if (!methods.includes(2)) { socket.end(Buffer.from([5, 0xff])); return; }
      socket.write(Buffer.from([5, 2])); stage = 'auth';
    }
    if (stage === 'auth') {
      if (buf.length < 2) return;
      const ul = buf[1]; if (buf.length < 3 + ul) return;
      const pl = buf[2 + ul]; if (buf.length < 3 + ul + pl) return;
      const user = buf.subarray(2, 2 + ul).toString(), pass = buf.subarray(3 + ul, 3 + ul + pl);
      buf = buf.subarray(3 + ul + pl);
      if (user !== 'sekai' || pass.length !== password.length || !timingSafeEqual(pass, password)) { socket.end(Buffer.from([1, 1])); return; }
      socket.write(Buffer.from([1, 0])); stage = 'request';
    }
    if (stage === 'request') {
      if (buf.length < 5) return;
      const type = buf[3];
      let host: string, end: number;
      if (type === 1) { if (buf.length < 10) return; host = [...buf.subarray(4, 8)].join('.'); end = 8; }
      else if (type === 3) { const n = buf[4]; if (buf.length < 7 + n) return; host = buf.subarray(5, 5 + n).toString(); end = 5 + n; }
      else if (type === 4) { if (buf.length < 22) return; host = buf.subarray(4, 20).toString('hex').match(/.{4}/g)!.join(':'); end = 20; }
      else { socket.end(Buffer.from([5, 8, 0, 1, 0, 0, 0, 0, 0, 0])); return; }
      const port = buf.readUInt16BE(end);
      const rest = buf.subarray(end + 2);
      socket.off('data', onData);
      // Web traffic to the internet only: no other ports, and nothing on this PC or its home network.
      const internal = /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.|::1$|f[cd]|fe80)/i.test(host);
      if (buf[1] !== 1 || (port !== 443 && port !== 80) || internal) { socket.end(Buffer.from([5, 2, 0, 1, 0, 0, 0, 0, 0, 0])); return; }
      const out = net.connect(port, host, () => {
        socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        if (rest.length) out.write(rest);
        socket.setTimeout(0);
        socket.pipe(out); out.pipe(socket);
      });
      out.on('error', () => { if (!socket.destroyed) socket.end(Buffer.from([5, 4, 0, 1, 0, 0, 0, 0, 0, 0])); });
      out.setTimeout(120_000, () => out.destroy());
      socket.on('close', () => out.destroy());
    }
  };
  socket.on('data', onData);
}

/** Server side: decides whether the comic engine goes through the PC, and restarts it when that changes. */
export function serverRelay(dataDir: string, apply: (proxy: { host: string; port: number; username: string; password: string } | null) => Promise<void>) {
  const file = join(dataDir, 'relay.json');
  const enabled = (): boolean => { try { return !!JSON.parse(readFileSync(file, 'utf8')).enabled; } catch { return false; } };
  const key = (): string => { try { return JSON.parse(readFileSync(join(dataDir, 'discord-bridge.json'), 'utf8')).token || ''; } catch { return ''; } };
  let pc: { address: string; at: number } | null = null, active: string | null = null, reachable = false, busy = false, lastError: string | null = null;
  const canReach = (address: string) => new Promise<boolean>(done => {
    const [host, port] = address.split(':');
    const s = net.connect(Number(port), host); s.setTimeout(4000);
    s.on('connect', () => { s.destroy(); done(true); }); s.on('error', () => done(false)); s.on('timeout', () => { s.destroy(); done(false); });
  });
  async function check() {
    if (busy) return;
    busy = true;
    try {
      // Want the PC if it's switched on in settings, announced itself in the last minute and answers.
      const fresh = pc && Date.now() - pc.at < 60_000 ? pc.address : null;
      reachable = !!fresh && await canReach(fresh);
      const want = enabled() && reachable && key() ? fresh : null;
      // Leave the PC only once it's been gone a couple of minutes, so a blip doesn't restart the engine.
      if (want === active || (!want && active && pc && Date.now() - pc.at < 150_000 && enabled())) return;
      const [host, port] = (want || ':').split(':');
      await apply(want ? { host, port: Number(port), username: 'sekai', password: relayPassword(key()) } : null);
      active = want; lastError = null;
    } catch (error: any) { lastError = error?.message || 'Couldn\'t switch.'; }
    finally { busy = false; }
  }
  const timer = setInterval(() => { void check(); }, 20_000); timer.unref();
  const router = Router();
  router.get('/', (_req, res) => res.json({ enabled: enabled(), pc: pc ? { address: pc.address, seen: Date.now() - pc.at, reachable } : null, active: !!active, error: lastError }));
  router.put('/', (req, res) => {
    const { enabled: on } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    writeFileSync(file, JSON.stringify({ enabled: on }));
    void check();
    res.json({ enabled: on });
  });
  return {
    router,
    /** From the bridge poll: the PC's relay address (checked to be a Tailscale address). */
    seen(address: string | undefined) {
      if (address && /^100\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d{2,5}$/.test(address)) { const first = !pc; pc = { address, at: Date.now() }; if (first) void check(); }
    },
    close: () => clearInterval(timer),
  };
}
