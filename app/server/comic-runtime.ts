import { awaitOrAbort } from './search-flight';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, rename, rm, copyFile } from 'node:fs/promises';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { fetchComicLoopback, withComicDeadline } from './comic-runtime-control';
import { comicFileChecksum, migrateComicEngineLayout } from './comic-runtime-layout';

export const COMIC_RUNTIME_VERSION = 'v2.4.2366';
// ClassGraph treats JARs beside a directory named jre as system libraries and
// excludes them from scanning. Keep application JARs in bin, as upstream does.
export const COMIC_ENGINE_JAR = 'runtime/bin/server.jar';
/** Sekai: SOCKS proxy for the comic engine (the PC relay), applied at its next start. */
let comicRelay: { host: string; port: number; username: string; password: string } | null = null;
export const setComicRelay = (proxy: typeof comicRelay) => { comicRelay = proxy; };
export const KEIYOUSHI_INDEX =
  'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb';
const RELEASE = `https://github.com/Suwayomi/Suwayomi-Server/releases/download/${COMIC_RUNTIME_VERSION}/`;
const JAR_HASH = 'af9feb20af9d7ebe9e30769e6c6ebc7fc7ab1c447388d42e0280b1da5fe07bfd';
export const COMIC_WEBVIEW_COMPAT_HASH =
  'cab24e1d141d3c667ad5963cb34903bcbcbf467bbb0bb940f320bbc953ddd623';
const WINDOWS_HASH = 'b955f374a8d94b8d1c2750ae28fa7eb2066b479957561b5ba9cf8ac993c8fc13';
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Only recognized causes are exposed to the browser; raw logs can contain site/account data.
export function comicStartupProblem(log: string): string | undefined {
  if (log.includes('InvalidPackagesException') && log.includes('suwayomi.tachidesk.graphql'))
    return 'The comic engine could not find its GraphQL classes. Update OmniReader to repair the engine folder layout, then restart comic sources. Your books and account are kept.';
  if (
    /UnsupportedClassVersionError|class file version|requires Java|Could not create the Java Virtual Machine/i.test(
      log,
    )
  )
    return 'The comic engine needs Java 21 or newer. On Windows, retry to repair the included runtime.';
  if (
    /OutOfMemoryError|Could not reserve enough space|insufficient memory|paging file is too small/i.test(
      log,
    )
  )
    return 'The comic engine ran out of memory. Close other applications and retry.';
  if (
    /Database may be already in use|file is locked|OverlappingFileLockException|database.*locked/i.test(
      log,
    )
  )
    return 'Another comic engine is using this data folder. Stop the older OmniReader copy, then retry.';
  if (/BindException|Address already in use|Failed to bind/i.test(log))
    return 'The comic engine could not open its local port. Stop the older copy and retry; allow Java on the local/private network if Windows asks.';
  if (/AccessDeniedException|Access is denied|Permission denied/i.test(log))
    return 'The comic engine could not access its files. Extract OmniReader into a writable folder and check Windows Security quarantine.';
  if (/VCRUNTIME|MSVCP\d+|Can't find dependent libraries/i.test(log))
    return 'A Windows Java dependency is missing. Install the Microsoft Visual C++ 2015–2022 x64 runtime, then retry.';
  return undefined;
}

export type ComicRuntimeStatus = {
  phase:
    | 'not-installed'
    | 'stopped'
    | 'downloading'
    | 'extracting'
    | 'starting'
    | 'ready'
    | 'error';
  message: string;
  progress?: number;
  managed: boolean;
  version: string;
  startedAt?: string;
  elapsedSeconds?: number;
};
export type ComicConnection = {
  url?: string;
  username?: string;
  password?: string;
};

/** Owns one private extension process per OmniReader data directory. */
export class ComicRuntime {
  readonly directory: string;
  private child?: ChildProcess;
  private starting?: Promise<void>;
  private connection: { url: string; username: string; password: string; pid?: number } | undefined;
  private statusValue: ComicRuntimeStatus;
  private closing = false;
  private launchFailure = '';
  private logStart = 0;
  private controller?: AbortController;
  private stopping?: Promise<void>;
  private phaseStarted = Date.now();
  private lastProbe = 'Not checked yet';
  constructor(
    dataDir: string,
    private external: ComicConnection = {},
    private timing: {
      startupTimeoutMs?: number;
      probeTimeoutMs?: number;
      commandTimeoutMs?: number;
    } = {},
  ) {
    this.directory = join(dataDir, 'comic-sources');
    if (external.url) {
      const url = new URL(external.url);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error('Invalid SUWAYOMI_URL. Configure credentials separately.');
      this.connection = {
        url: url.href.replace(/\/$/, ''),
        username: external.username || '',
        password: external.password || '',
      };
    }
    this.statusValue = {
      phase: external.url ? 'stopped' : this.hasServerFile() ? 'stopped' : 'not-installed',
      message: external.url
        ? 'Ready to connect to your configured comic server.'
        : 'Comic sources will prepare automatically when OmniReader starts.',
      managed: !external.url,
      version: COMIC_RUNTIME_VERSION,
    };
  }
  status() {
    return {
      ...this.statusValue,
      startedAt: new Date(this.phaseStarted).toISOString(),
      elapsedSeconds: Math.floor((Date.now() - this.phaseStarted) / 1000),
    };
  }
  get configured() {
    return !!this.connection || this.hasServerFile();
  }
  private hasServerFile() {
    return (
      existsSync(join(this.directory, COMIC_ENGINE_JAR)) ||
      existsSync(join(this.directory, 'runtime/server.jar'))
    );
  }
  private state(phase: ComicRuntimeStatus['phase'], message: string, progress?: number) {
    if (phase !== this.statusValue.phase) this.phaseStarted = Date.now();
    this.statusValue = {
      ...this.statusValue,
      phase,
      message,
      ...(progress === undefined ? { progress: undefined } : { progress }),
    };
  }
  private async download(url: string, target: string, checksum: string) {
    const expectedBytes = url.endsWith('-windows-x64.zip') ? 343828201 : 182952426;
    const controller = AbortSignal.any([
      AbortSignal.timeout(10 * 60_000),
      ...(this.controller ? [this.controller.signal] : []),
    ]);
    let response: Response | undefined;
    for (let i = 0; i < 5; i++) {
      const parsed = new URL(url);
      if (
        parsed.protocol !== 'https:' ||
        ![
          'github.com',
          'release-assets.githubusercontent.com',
          'objects.githubusercontent.com',
        ].includes(parsed.hostname)
      )
        throw new Error('Unexpected runtime download destination.');
      response = await fetch(url, { signal: controller, redirect: 'manual' });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('Runtime download redirect is missing.');
        url = new URL(location, url).href;
      } else break;
    }
    if (!response?.ok || !response.body)
      throw new Error('Could not download the official comic runtime. Try setup again.');
    const { open } = await import('node:fs/promises');
    const file = await open(target, 'w', 0o600);
    let bytes = 0;
    const total = Number(response.headers.get('content-length')) || expectedBytes;
    try {
      for await (const chunk of response.body as any) {
        bytes += chunk.length;
        if (bytes > 400 * 1024 * 1024) throw new Error('Runtime download exceeds the size limit.');
        await file.writeFile(chunk);
        this.state(
          'downloading',
          'Downloading the comic engine. This is only needed once.',
          total ? Math.min(99, Math.floor((bytes / total) * 100)) : undefined,
        );
      }
    } finally {
      await file.close();
    }
    if ((await comicFileChecksum(target)) !== checksum)
      throw new Error('Comic runtime checksum verification failed. Try setup again.');
  }
  private async install() {
    if (this.external.url) return;
    const runtime = join(this.directory, 'runtime');
    const server = join(this.directory, COMIC_ENGINE_JAR);
    // Migrate only a verified publisher binary. Existing Java, CEF and state stay
    // in place, so upgrading does not require another runtime/browser download.
    await migrateComicEngineLayout(runtime, JAR_HASH, this.controller?.signal);
    if (
      existsSync(server) &&
      (process.platform !== 'win32' || existsSync(join(runtime, 'jre/bin/java.exe'))) &&
      (await comicFileChecksum(server)) === JAR_HASH
    )
      return;
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const staged = join(this.directory, 'runtime-install');
    await rm(staged, { recursive: true, force: true });
    await mkdir(staged, { mode: 0o700 });
    const archive = join(this.directory, 'runtime-download.partial');
    try {
      this.state('downloading', 'Downloading the comic engine. Keep OmniReader running.', 0);
      if (process.platform === 'win32') {
        if (process.arch !== 'x64')
          throw new Error(
            'Managed Windows setup requires 64-bit Windows. Configure SUWAYOMI_URL for another platform.',
          );
        await this.download(
          `${RELEASE}Suwayomi-Server-${COMIC_RUNTIME_VERSION}-windows-x64.zip`,
          archive,
          WINDOWS_HASH,
        );
        this.state('extracting', 'Installing the comic engine and its included Java runtime.');
        const zip = await JSZip.loadAsync(await readFile(archive));
        const prefix = `Suwayomi-Server-${COMIC_RUNTIME_VERSION}-windows-x64/`;
        let expanded = 0;
        for (const [name, entry] of Object.entries(zip.files)) {
          if (entry.dir || !name.startsWith(prefix)) continue;
          const relative = name.slice(prefix.length);
          if (relative !== 'bin/Suwayomi-Server.jar' && !relative.startsWith('jre/')) continue;
          if (
            relative.includes('\\') ||
            relative.split('/').includes('..') ||
            (Number(entry.unixPermissions) & 0o170000) === 0o120000
          )
            throw new Error('Unsafe comic runtime archive.');
          const target =
            relative === 'bin/Suwayomi-Server.jar'
              ? join(staged, 'bin/server.jar')
              : resolve(staged, relative);
          if (!target.startsWith(staged + sep)) throw new Error('Unsafe runtime file path.');
          const data = await entry.async('nodebuffer');
          expanded += data.length;
          if (data.length > 256 * 1024 * 1024 || expanded > 900 * 1024 * 1024)
            throw new Error('Comic runtime archive is too large.');
          await mkdir(dirname(target), { recursive: true, mode: 0o700 });
          await writeFile(target, data, { mode: 0o600 });
        }
        if (!existsSync(join(staged, 'jre/bin/java.exe')))
          throw new Error('Java was missing from the official runtime bundle.');
      } else {
        await this.download(
          `${RELEASE}Suwayomi-Server-${COMIC_RUNTIME_VERSION}.jar`,
          archive,
          JAR_HASH,
        );
        await mkdir(join(staged, 'bin'), { recursive: true, mode: 0o700 });
        await copyFile(archive, join(staged, 'bin/server.jar'));
      }
      if ((await comicFileChecksum(join(staged, 'bin/server.jar'))) !== JAR_HASH)
        throw new Error('Comic engine verification failed.');
      // Replace engine binaries only. The native database/extensions/settings stay untouched.
      this.controller?.signal.throwIfAborted();
      await rm(runtime, { recursive: true, force: true });
      await rename(staged, runtime);
    } finally {
      await rm(archive, { force: true });
      await rm(staged, { recursive: true, force: true });
    }
  }
  private async run(command: string, args: string[]) {
    await withComicDeadline(
      (signal) =>
        new Promise<void>((done, reject) => {
          const child = spawn(command, args, {
            windowsHide: true,
            stdio: 'ignore',
          });
          const abort = () => {
            child.kill('SIGKILL');
            reject(signal.reason);
          };
          signal.addEventListener('abort', abort, { once: true });
          child.once('close', () => signal.removeEventListener('abort', abort));
          child.once('error', reject);
          child.once('exit', (code) =>
            code === 0
              ? done()
              : reject(new Error('Java setup failed. Check Java 21 or newer is installed.')),
          );
        }),
      this.timing.commandTimeoutMs ?? 30000,
      'Java preparation took too long. Restart comic sources and check your proxy/security software.',
      this.controller?.signal,
    );
  }
  private async javaArguments(java: string): Promise<string[]> {
    const args = [
      '-Xmx768m',
      // Windows CEF uses AWT internally even for its off-screen browser. No window is opened.
      `-Djava.awt.headless=${process.platform === 'win32' || process.env.OMNIREADER_COMIC_WEBVIEW === '1' ? 'false' : 'true'}`,
      `-Djava.util.prefs.userRoot=${join(this.directory, 'state/prefs')}`,
    ];
    const proxyValue = process.env.HTTPS_PROXY || process.env.https_proxy;
    if (proxyValue) {
      const proxy = new URL(proxyValue);
      for (const scheme of ['http', 'https'])
        args.push(
          `-D${scheme}.proxyHost=${proxy.hostname}`,
          `-D${scheme}.proxyPort=${proxy.port || '80'}`,
        );
      args.push('-Dhttp.nonProxyHosts=localhost|127.*|[::1]');
      const ca = process.env.CODEX_PROXY_CERT || process.env.NODE_EXTRA_CA_CERTS;
      if (ca && existsSync(ca)) {
        const trust = join(this.directory, 'proxy-truststore');
        await rm(trust, { force: true });
        const system =
          process.platform === 'win32'
            ? join(dirname(java), '../lib/security/cacerts')
            : process.env.JAVA_HOME
              ? join(process.env.JAVA_HOME, 'lib/security/cacerts')
              : '/etc/ssl/certs/java/cacerts';
        if (existsSync(system)) await copyFile(system, trust);
        const tool =
          java === 'java'
            ? 'keytool'
            : join(dirname(java), process.platform === 'win32' ? 'keytool.exe' : 'keytool');
        await this.run(tool, [
          '-importcert',
          '-noprompt',
          '-trustcacerts',
          '-alias',
          'omnireader-proxy',
          '-file',
          ca,
          '-keystore',
          trust,
          '-storepass',
          'changeit',
        ]);
        args.push(
          `-Djavax.net.ssl.trustStore=${trust}`,
          '-Djavax.net.ssl.trustStorePassword=changeit',
        );
      }
    }
    return args;
  }
  async setup() {
    return this.start(true);
  }
  async start(install = false): Promise<void> {
    if (this.closing)
      throw new Error('Comic sources are stopping. Try again after restarting OmniReader.');
    if (this.statusValue.phase === 'ready') return;
    if (this.starting) return this.starting;
    if (!install && !this.configured)
      throw new Error('Open Sources and set up comic extensions first.');
    this.controller = new AbortController();
    this.starting = this.startInternal(install, this.controller.signal)
      .catch(async (error) => {
        this.controller?.abort(error);
        this.state(
          this.closing ? 'stopped' : 'error',
          error instanceof Error ? error.message : 'Comic engine could not start.',
        );
        await this.stopOwnedProcess();
        throw error;
      })
      .finally(() => {
        this.starting = undefined;
      });
    return this.starting;
  }
  private async startInternal(install: boolean, signal: AbortSignal) {
    if (install) await this.install();
    signal.throwIfAborted();
    return withComicDeadline(
      (startupSignal) => this.launch(startupSignal),
      this.timing.startupTimeoutMs ?? 120000,
      'Comic sources did not start within two minutes. Use Restart comic sources; your books and account are kept. Copy the startup report if it fails again.',
      signal,
    );
  }
  private async launch(signal: AbortSignal) {
    if (this.closing) throw new Error('Comic setup was stopped. Open Sources to retry.');
    this.state('starting', 'Starting comic sources…');
    this.launchFailure = '';
    if (!this.external.url) {
      const credentialsFile = join(this.directory, 'connection.json');
      try {
        this.connection = JSON.parse(readFileSync(credentialsFile, 'utf8'));
      } catch {
        /* first start */
      }
      if (this.connection && (await this.probe(false, signal))) {
        signal.throwIfAborted();
        this.state('ready', 'Comic sources are ready.');
        return;
      }
      mkdirSync(join(this.directory, 'state'), {
        recursive: true,
        mode: 0o700,
      });
      const port = await new Promise<number>((done, reject) => {
        const socket = createServer();
        socket.once('error', reject);
        socket.listen(0, '127.0.0.1', () => {
          const port = (socket.address() as any).port;
          socket.close(() => done(port));
        });
      });
      signal.throwIfAborted();
      this.connection = {
        url: `http://127.0.0.1:${port}`,
        username: 'omnireader',
        password: randomBytes(32).toString('hex'),
      };
      writeFileSync(credentialsFile, JSON.stringify(this.connection), {
        mode: 0o600,
      });
      const settings = {
        ip: '127.0.0.1',
        port,
        authMode: 'BASIC_AUTH',
        authUsername: this.connection.username,
        authPassword: this.connection.password,
        initialOpenInBrowserEnabled: false,
        systemTrayEnabled: false,
        webUIEnabled: false,
        kcefEnabled: process.platform === 'win32' || process.env.OMNIREADER_COMIC_WEBVIEW === '1',
        extensionStores: [KEIYOUSHI_INDEX],
        // Sekai: on a server there's no browser to get past Cloudflare checks, so use FlareSolverr when it's
        // running (deploy/flaresolverr.sh puts it on 127.0.0.1:8191).
        // Sekai: through the PC's home internet when the relay is on (server/relay.ts); FlareSolverr otherwise.
        ...(comicRelay ? { socksProxyEnabled: true, socksProxyVersion: 5, socksProxyHost: comicRelay.host, socksProxyPort: String(comicRelay.port), socksProxyUsername: comicRelay.username, socksProxyPassword: comicRelay.password } : await flareSolverr()),
      };
      writeFileSync(
        join(this.directory, 'state/server.conf'),
        Object.entries(settings)
          .map(([key, value]) => `server.${key} = ${JSON.stringify(value)}`)
          .join('\n') + '\n',
        { mode: 0o600 },
      );
      const java =
        process.platform === 'win32'
          ? join(this.directory, 'runtime/jre/bin/java.exe')
          : process.env.OMNIREADER_JAVA ||
            (process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : 'java');
      const args = await this.javaArguments(java);
      const browserCompat = fileURLToPath(new URL('../compat/comic-webview.jar', import.meta.url));
      if (
        !existsSync(browserCompat) ||
        (await comicFileChecksum(browserCompat)) !== COMIC_WEBVIEW_COMPAT_HASH
      )
        throw new Error(
          'The comic browser compatibility file is missing or damaged. Restore the app folder from the latest OmniReader ZIP. Your data folder should be kept.',
        );
      signal.throwIfAborted();
      if (this.closing) throw new Error('Comic setup was stopped.');
      args.push(
        `-Dsuwayomi.tachidesk.config.server.rootDir=${join(this.directory, 'state')}`,
        '-cp',
        [browserCompat, join(this.directory, COMIC_ENGINE_JAR)].join(delimiter),
        'suwayomi.tachidesk.MainKt',
      );
      const log = openSync(join(this.directory, 'runtime.log'), 'a', 0o600);
      this.logStart = (await import('node:fs')).fstatSync(log).size;
      this.child = spawn(java, args, {
        windowsHide: true,
        stdio: ['ignore', log, log],
        cwd: this.directory,
      });
      closeSync(log);
      this.connection.pid = this.child.pid;
      writeFileSync(credentialsFile, JSON.stringify(this.connection), {
        mode: 0o600,
      });
      this.child.once('error', () => {
        this.launchFailure =
          process.platform === 'win32'
            ? 'Windows could not start the included Java runtime. Check Windows Security quarantine, extract the whole ZIP into a writable folder, then retry.'
            : 'Comic engine could not start. Install Java 21 or newer, then retry.';
      });
      this.child.once('exit', (code, signal) => {
        this.child = undefined;
        this.launchFailure ||= `Comic engine exited (${signal || `code ${code}`}). Check data/comic-sources/runtime.log.`;
        // Preserve the useful cause when cleanup deliberately terminates Java.
        if (!this.closing && !this.controller?.signal.aborted)
          this.state('error', this.launchFailure);
      });
    }
    while (!signal.aborted) {
      if (this.closing) throw new Error('Comic engine was stopped.');
      if (this.launchFailure) throw new Error(await this.startupFailure(this.launchFailure));
      const currentLog = await this.recentLog();
      if (
        currentLog.includes('InvalidPackagesException') &&
        currentLog.includes('suwayomi.tachidesk.graphql')
      )
        throw new Error(comicStartupProblem(currentLog)!);
      if (!this.external.url && !this.child)
        throw new Error(
          await this.startupFailure('Comic engine exited. Check data/comic-sources/runtime.log.'),
        );
      if (await this.probe(false, signal)) {
        signal.throwIfAborted();
        this.state('ready', 'Comic sources are ready.');
        return;
      }
      await pause(500);
    }
    signal.throwIfAborted();
  }
  private async recentLog() {
    if (this.external.url) return '';
    const { open } = await import('node:fs/promises');
    const file = await open(join(this.directory, 'runtime.log'), 'r').catch(() => undefined);
    if (!file) return '';
    try {
      const size = (await file.stat()).size;
      const start = Math.max(this.logStart, size - 32768);
      const buffer = Buffer.alloc(Math.max(0, size - start));
      await file.read(buffer, 0, buffer.length, start);
      return buffer.toString('utf8');
    } finally {
      await file.close();
    }
  }
  private async startupFailure(fallback: string) {
    return comicStartupProblem(await this.recentLog()) || fallback;
  }
  private async probe(ignoreCancellation = false, parent?: AbortSignal) {
    try {
      return await withComicDeadline(
        async (signal) => {
          const response = await this.request(
            '/api/v1/settings/about',
            { signal },
            ignoreCancellation,
          );
          this.lastProbe = `HTTP ${response.status}`;
          const data = JSON.parse((await boundedBytes(response, 16384)).toString('utf8'));
          const ready = response.ok && data.name === 'Suwayomi-Server';
          this.lastProbe = ready
            ? 'Authenticated comic engine is ready'
            : `Unexpected engine response (HTTP ${response.status})`;
          return ready;
        },
        this.timing.probeTimeoutMs ?? 5000,
        'Comic engine readiness check timed out',
        parent,
      );
    } catch (error) {
      parent?.throwIfAborted();
      this.lastProbe =
        error instanceof Error && /timed out/i.test(error.message)
          ? 'Local engine readiness check timed out'
          : 'Cannot reach the authenticated comic engine';
      return false;
    }
  }
  async raw(path: string, options: RequestInit = {}) {
    return this.request(path, options);
  }
  private async request(path: string, options: RequestInit = {}, ignoreCancellation = false) {
    if (
      !this.connection ||
      !path.startsWith('/api/') ||
      /(?:^|\/)\.\.?($|\/)/.test(path.split('?')[0])
    )
      throw new Error('Invalid comic server request.');
    const headers = new Headers(options.headers);
    if (this.connection.username || this.connection.password)
      headers.set(
        'Authorization',
        'Basic ' +
          Buffer.from(`${this.connection.username}:${this.connection.password}`).toString('base64'),
      );
    const requestOptions: RequestInit = {
      ...options,
      headers,
      redirect: 'error',
      signal: AbortSignal.any([
        ...(ignoreCancellation || !this.controller ? [] : [this.controller.signal]),
        ...(options.signal ? [options.signal] : []),
        AbortSignal.timeout(
          /^\/api\/v1\/(?:manga\/|source\/[^/]+\/(?:search|popular|latest))/.test(path)
            ? 150000
            : 40000,
        ),
      ]),
    };
    return this.external.url
      ? fetch(`${this.connection.url}${path}`, requestOptions)
      : fetchComicLoopback(`${this.connection.url}${path}`, requestOptions);
  }
  async json(path: string, options: RequestInit = {}) {
    options.signal?.throwIfAborted();
    await awaitOrAbort(this.start(), options.signal || undefined);
    options.signal?.throwIfAborted();
    const response = await this.raw(path, options);
    if (!response.ok) {
      const body = await boundedBytes(response, 65536).catch(() => Buffer.alloc(0));
      const error = body.toString('utf8');
      if (
        /CEF is disabled|HeadlessException|No X11 DISPLAY|no jawt|libawt_xawt|Failed to (?:initialize|initialise).*CEF/i.test(
          error,
        )
      )
        throw new Error(
          'This source needs the comic engine’s embedded browser. Restart OmniReader after updating; on Linux/macOS enable OMNIREADER_COMIC_WEBVIEW with a desktop/display.',
        );
      if (/HTTP error 403|Cloudflare|captcha_required/i.test(error))
        throw new Error(
          'This website refused access or requires a browser verification. Try its other mirror or another source.',
        );
      throw new Error(
        `Comic source request failed (HTTP ${response.status}). Check the source or try another extension.`,
      );
    }
    if (response.status === 204) return null;
    const bytes = await boundedBytes(response, 16 * 1024 * 1024);
    return bytes.length ? parseComicJson(bytes.toString('utf8')) : null;
  }
  private async stopOwnedProcess() {
    if (this.stopping) return this.stopping;
    this.stopping = this.stopProcess().finally(() => {
      this.stopping = undefined;
    });
    return this.stopping;
  }
  private async stopProcess() {
    if (!this.child) {
      // Adopted processes must still match the private connection before stopping.
      const pid = this.connection?.pid;
      if (
        !this.external.url &&
        pid &&
        Number.isInteger(pid) &&
        pid > 1 &&
        (await this.probe(true))
      ) {
        process.kill(pid, 'SIGTERM');
        for (let attempt = 0; attempt < 16 && (await this.probe(true)); attempt++) await pause(200);
        if (await this.probe(true)) process.kill(pid, 'SIGKILL');
      }
      return;
    }
    const child = this.child;
    const exited = new Promise((done) => child.once('exit', done));
    child.kill('SIGTERM');
    await Promise.race([exited, pause(8000)]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  async close() {
    this.closing = true;
    this.controller?.abort(new Error('Comic sources were stopped.'));
    await this.stopOwnedProcess();
    await this.starting?.catch(() => {});
    this.state('stopped', 'Comic sources are stopped.');
  }
  async diagnostics() {
    const log = await this.recentLog();
    return {
      engine: COMIC_RUNTIME_VERSION,
      platform: process.platform,
      architecture: process.arch,
      mode: this.external.url ? 'configured server' : 'private local engine',
      ...this.status(),
      lastProbe: this.lastProbe,
      serverFilePresent: this.hasServerFile(),
      serverLocation: existsSync(join(this.directory, COMIC_ENGINE_JAR))
        ? COMIC_ENGINE_JAR
        : 'runtime/server.jar (legacy)',
      includedJavaPresent: existsSync(join(this.directory, 'runtime/jre/bin/java.exe')),
      ownedProcessPresent: !!this.child,
      browserCompatibility: this.external.url ? 'managed by configured server' : 'webview-v1',
      milestones: {
        javaStarted: /Running Suwayomi-Server/.test(log),
        databaseReady: /Migrations finished successfully/.test(log),
        apiListening: /Listening on http/.test(log),
        browser: /Failed to set up CEF/.test(log)
          ? 'failed'
          : /Downloaded CEF successfully/.test(log)
            ? 'downloaded'
            : /Downloading CEF|Downloading \d+%/.test(log)
              ? 'downloading'
              : 'not reported',
      },
      startupIssue: comicStartupProblem(log) || 'No recognized startup error in the current log.',
    };
  }
}

// GraphQL serialises source IDs as 64-bit JSON integers. Keep their original
// digits; converting them through Number silently associates the wrong source.
export function parseComicJson(text: string): any {
  return JSON.parse(text, (key: string, value: unknown, context?: { source?: string }) =>
    key === 'sourceId' && typeof value === 'number' && context?.source ? context.source : value,
  );
}

export async function boundedBytes(response: Response, maximum: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!response.body) return Buffer.alloc(0);
  for await (const chunk of response.body as any) {
    size += chunk.length;
    if (size > maximum) throw new Error('Comic source response is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Sekai: FlareSolverr settings for the comic engine, if FlareSolverr answers. */
async function flareSolverr(): Promise<Record<string, unknown>> {
  const url = (process.env.SEKAI_FLARESOLVERR_URL || 'http://127.0.0.1:8191').replace(/\/$/, '');
  const ok = await fetch(url, { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);
  return ok ? { flareSolverrEnabled: true, flareSolverrUrl: url, flareSolverrTimeout: 60, flareSolverrSessionName: 'sekai', flareSolverrSessionTtl: 15 } : {};
}
