import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, rm, readFile } from 'node:fs/promises';
import { createWriteStream, existsSync, readFileSync, openSync, closeSync } from 'node:fs';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dirname, join, resolve } from 'node:path';

// Jacks-Omnireader is a personal build: upstream application updates would
// overwrite its local changes, so update checks and installs are disabled.
const updatesDisabled = true;
const releaseApi = 'https://api.github.com/repos/TheProPizza/OmniReader/releases/latest';
const archiveName = 'OmniReader-Windows.zip';
const maxArchiveBytes = 1024 * 1024 * 1024;
const currentVersion = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version as string;

type Asset = { name: string; browser_download_url: string; digest: string | null; size: number };
type GitHubRelease = {
  tag_name: string;
  name: string;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
  assets: Asset[];
};
type Release = { version: string; name: string; notes: string; url: string; asset: Asset };
export type AppUpdateStatus = {
  currentVersion: string;
  packaged: boolean;
  available: boolean;
  latestVersion: string | null;
  releaseNotes: string;
  releaseUrl: string | null;
  error: string | null;
  busy: boolean;
};

export function compareVersions(a: string, b: string): number {
  const parse = (version: string) => {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid OmniReader version.');
    return version.split('.').map(Number);
  };
  const left = parse(a), right = parse(b);
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return Math.sign(left[index] - right[index]);
  }
  return 0;
}

export class AppUpdater {
  private release: Release | null = null;
  private checkedAt = 0;
  private error: string | null = null;
  private busy = false;
  private readonly packaged = process.platform === 'win32' &&
    process.env.OMNIREADER_BUNDLED === '1' &&
    existsSync(resolve('packaged.json'));

  private async latest(force = false): Promise<Release | null> {
    // Personal build: never contact the upstream release feed.
    if (updatesDisabled) return null;
    if (!force && Date.now() - this.checkedAt < 24 * 60 * 60 * 1000) return this.release;
    const response = await fetch(releaseApi, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OmniReader-Updater' },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) {
      this.release = null;
      this.checkedAt = Date.now();
      this.error = null;
      return null;
    }
    if (!response.ok) throw Error('GitHub Releases could not be checked (' + response.status + ').');
    const payload = await response.json() as GitHubRelease;
    if (payload.draft || payload.prerelease || !/^v\d+\.\d+\.\d+$/.test(payload.tag_name))
      throw Error('The latest published release has an unsupported version.');
    const version = payload.tag_name.slice(1);
    const asset = payload.assets.find(item => item.name === archiveName);
    // GitHub supplies a SHA-256 digest for release assets uploaded through its API.
    // Never install a package without one, even if the download itself uses HTTPS.
    if (compareVersions(version, currentVersion) > 0 &&
        (!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest || '') ||
         !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > maxArchiveBytes ||
         !asset.browser_download_url.startsWith(
           'https://github.com/TheProPizza/OmniReader/releases/download/v' + version + '/'
         )))
      throw Error('The new release is missing a verified OmniReader Windows ZIP.');
    this.release = asset ? {
      version, name: payload.name, notes: payload.body || '',
      url: payload.html_url, asset,
    } : null;
    this.checkedAt = Date.now();
    this.error = null;
    return this.release;
  }

  async status(force = false): Promise<AppUpdateStatus> {
    if (!this.busy) {
      try { await this.latest(force); }
      catch (error) { this.error = (error as Error).message; }
    }
    const newer = this.release && compareVersions(this.release.version, currentVersion) > 0;
    return {
      currentVersion,
      packaged: this.packaged,
      available: !!newer,
      latestVersion: newer ? this.release!.version : null,
      releaseNotes: newer ? this.release!.notes.slice(0, 8000) : '',
      releaseUrl: newer ? this.release!.url : null,
      error: this.error,
      busy: this.busy,
    };
  }

  async install(): Promise<{ version: string }> {
    if (updatesDisabled) throw Error('Application updates are turned off in this personal build.');
    if (!this.packaged) throw Error('One-click installation is only available in the packaged Windows app.');
    if (this.busy) throw Error('An update is already being installed.');
    this.busy = true;
    const dataDir = resolve(process.env.DATA_DIR || '../data');
    const installRoot = dirname(process.cwd());
    const staging = join(dataDir, 'app-updates');
    let archive = '';
    try {
      const release = await this.latest(true);
      if (!release || compareVersions(release.version, currentVersion) <= 0)
        throw Error('OmniReader is already up to date.');
      await mkdir(staging, { recursive: true, mode: 0o700 });
      archive = join(staging, 'OmniReader-v' + release.version + '-Windows.zip');
      await rm(archive, { force: true });

      const response = await fetch(release.asset.browser_download_url, {
        headers: { 'User-Agent': 'OmniReader-Updater' },
        signal: AbortSignal.timeout(15 * 60_000),
      });
      if (!response.ok || !response.body) throw Error('The Windows update could not be downloaded.');
      const declared = Number(response.headers.get('content-length'));
      if (declared > maxArchiveBytes) throw Error('The update archive is unexpectedly large.');
      const hash = createHash('sha256');
      let bytes = 0;
      await pipeline(
        Readable.fromWeb(response.body as never),
        new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            bytes += chunk.length;
            if (bytes > maxArchiveBytes) { callback(Error('The update archive is too large.')); return; }
            hash.update(chunk);
            callback(null, chunk);
          },
        }),
        createWriteStream(archive, { flags: 'wx', mode: 0o600 }),
      );
      if (bytes !== release.asset.size || 'sha256:' + hash.digest('hex') !== release.asset.digest!.toLowerCase())
        throw Error('The update download failed its SHA-256 integrity check.');

      // An updater running from app/ would delete its own script during replacement.
      // Keep the standalone installer and the verified ZIP outside the application.
      const script = join(staging, 'apply-update.mjs');
      await copyFile(resolve('scripts/apply-update.mjs'), script);
      const ready=join(staging,'installer-ready-'+randomUUID());
      const output=openSync(join(staging,'installer-output.log'),'w',0o600);
      let command: ReturnType<typeof spawn>;
      try { command = spawn(process.execPath, [script,JSON.stringify({installRoot,archive,version:release.version,hash:release.asset.digest!.slice(7),ready,serverPid:process.pid,launcherPid:process.ppid})],
        {cwd:staging,detached:true,windowsHide:true,stdio:['ignore',output,output]});
      } finally { closeSync(output); }
      await new Promise<void>((resolve, reject) => {
        command.once('spawn', resolve);
        command.once('error', reject);
      });
      let started=false;
      try {
        // Readiness includes checksum validation and extraction, which can be
        // slow on Windows while antivirus scans the new application files.
        for(let attempt=0;attempt<1200;attempt++){
          if(existsSync(ready)){started=true;break;}
          if(command.exitCode!==null)break;
          await new Promise(resolve=>setTimeout(resolve,100));
        }
      } finally { await rm(ready,{force:true}); }
      if(!started){
        const reason=command.exitCode!==null ? `Installer exited with code ${command.exitCode}.` : command.signalCode ? `Installer stopped (${command.signalCode}).` : 'Installer did not finish preparing within two minutes.';
        command.kill();
        let details='';try{details=(await readFile(join(staging,'installer-output.log'),'utf8')).trim().slice(-2000);}catch{/* Exit code still explains a silent failure. */}
        throw Error(`The Windows installer did not start. ${reason} OmniReader is still running.${details?' Installer output: '+details:' No installer output was produced. Check data/app-updates/updater.log for startup details.'}`);
      }
      command.unref();
      return { version: release.version };
    } catch (error) {
      this.busy = false;
      if (archive) await rm(archive, { force: true }).catch(() => {});
      throw error;
    }
  }
}
