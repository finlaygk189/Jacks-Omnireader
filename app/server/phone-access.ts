import { createServer, type Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Express, Request } from 'express';
import QRCode from 'qrcode';

export const loopback = (address = '') => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
// Sekai: Tailscale (100.64.0.0/10) addresses, so a phone on your tailnet can reach Sekai at home or away.
export const isTailscale = (address: string) => { const [a, b] = address.split('.').map(Number); return a === 100 && b >= 64 && b <= 127; };
export function lanAddresses() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/docker|veth|virtual|vmware|vbox|hyper-v|wsl|vpn|tun|tap/i.test(name))
    .sort(([a], [b]) => Number(!/ethernet|eth|wi-?fi|wlan|en\d/i.test(a)) - Number(!/ethernet|eth|wi-?fi|wlan|en\d/i.test(b)))
    .flatMap(([, entries]) => (entries || []).filter(e => !e.internal && e.family === 'IPv4' && (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.address) || isTailscale(e.address))).map(e => e.address))
    // Home network first, Tailscale after.
    .sort((a, b) => Number(isTailscale(a)) - Number(isTailscale(b)));
}
export class PhoneAccess {
  private saved = { local: false };
  private closed = false;
  private file: string;
  private lan = new Map<string, Server>();
  private localError = '';
  private settingsError = '';
  private busy = false;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private app: Express, private dataDir: string, private port: number) {
    this.file = join(dataDir, 'phone-access.json');
    if (existsSync(this.file)) {
      try {
        const value = JSON.parse(readFileSync(this.file, 'utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid settings');
        this.saved = { local: value.local === true };
        // Retain Local Access while discarding settings for removed access methods.
        if (Object.keys(value).some(key => key !== 'local')) this.persist();
      } catch {
        // Preserve unreadable settings and keep desktop reading available.
        this.saved = { local: false };
        this.settingsError = 'Phone Access settings could not be read. Local Access is off. Enable it again from this PC to save new settings.';
      }
    }
  }
  private persist() {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.saved), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }
  private async listen(server: Server, host: string) {
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(this.port, host, () => { server.removeListener('error', reject); resolve(); }); });
    server.requestTimeout = 120_000; server.headersTimeout = 30_000;
    server.on('error', () => {});
  }
  private stop(server: Server) { server.close(); server.closeAllConnections(); }
  private async syncLan() {
    const addresses = this.saved.local && !this.closed ? lanAddresses() : [];
    for (const [address, server] of this.lan) if (!addresses.includes(address)) { this.stop(server); this.lan.delete(address); }
    this.localError = '';
    for (const address of addresses) if (!this.lan.has(address)) {
      const server = createServer(this.app);
      try {
        await this.listen(server, address);
        if (this.closed) this.stop(server);
        else this.lan.set(address, server);
      } catch { this.localError = 'Could not open Local Access. Check that this port is available on your home network.'; }
    }
    if (this.saved.local && !this.closed && !this.lan.size && !this.localError) this.localError = 'No home network connection found. Connect this PC to Ethernet or Wi-Fi and try again.';
  }
  async start() {
    // Remove the obsolete, app-managed connector cache; keep all other runtime data.
    await rm(join(this.dataDir, 'runtime', 'cloudflared'), { recursive: true, force: true }).catch(() => {});
    await this.refresh();
    this.timer = setInterval(() => { void this.refresh(); }, 30_000); this.timer.unref();
  }
  private async refresh() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try { await this.syncLan(); }
    finally { this.busy = false; }
  }
  isLocalControl(req: Request) {
    return req.socket.localPort === this.port && loopback(req.socket.remoteAddress) && ['127.0.0.1', 'localhost', '[::1]'].some(host => req.get('host') === `${host}:${this.port}`);
  }
  accepts(req: Request) {
    if (this.isLocalControl(req)) return true;
    const host = req.get('host') || '';
    return !this.closed && this.saved.local && [...this.lan.keys()].some(ip => host === `${ip}:${this.port}` && req.socket.localAddress === ip);
  }
  async change(enabled: boolean) {
    if (this.busy || this.closed) throw Error('Phone Access is busy. Try again shortly.');
    this.busy = true;
    try {
      this.saved.local = enabled; this.persist(); this.settingsError = '';
      await this.syncLan();
      return await this.status();
    } finally { this.busy = false; }
  }
  async status() {
    const localUrls = [...this.lan.keys()].map(ip => `http://${ip}:${this.port}`);
    const url = localUrls[0] || null;
    const tailscale = await Promise.all(localUrls.filter(u => isTailscale(new URL(u).hostname)).map(async u => ({ url: u, qr: await QRCode.toDataURL(u, { width: 220, margin: 4 }) })));
    return { local: { enabled: this.saved.local, connected: !!url, url, error: this.localError || this.settingsError, qr: url ? await QRCode.toDataURL(url, { width: 220, margin: 4 }) : null }, localUrls, tailscale };
  }
  async close() {
    this.closed = true; clearInterval(this.timer);
    for (const server of this.lan.values()) this.stop(server);
    this.lan.clear();
  }
}
