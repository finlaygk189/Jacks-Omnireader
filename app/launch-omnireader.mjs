import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { windowsBrowser } from './scripts/launcher-utils.mjs';
const root = dirname(fileURLToPath(import.meta.url));
const packaged = existsSync(join(root, 'packaged.json'));
const home = packaged ? dirname(root) : root;
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
process.chdir(root);
try {
  process.loadEnvFile(join(home, '.env'));
} catch {
  /* optional */
}
const data = resolve(home, process.env.DATA_DIR || './data');
mkdirSync(data, { recursive: true, mode: 0o700 });
const stateFile = join(data, 'launcher-state.json');
const logFile = join(data, 'launcher.log');
const log = openSync(logFile, 'a', 0o600);
const instance = createHash('sha256').update(data).digest('hex');
const bindHost = '127.0.0.1';
const origin = (port) => `http://127.0.0.1:${port}`;
async function runningInstance(port) {
  try {
    const r = await fetch(`${origin(port)}/api/health`, { signal: AbortSignal.timeout(800) });
    const body = await r.json();
    return r.ok && body.status === 'ok' && body.instance === instance ? body : undefined;
  } catch {
    return undefined;
  }
}
function browser(url) {
  if (process.env.OMNIREADER_NO_BROWSER === '1') return;
  const spec =
    process.platform === 'win32'
      ? windowsBrowser(url)
      : { command: process.platform === 'darwin' ? 'open' : 'xdg-open', args: [url] };
  const child = spawn(spec.command, spec.args, {
    stdio: 'ignore',
    windowsHide: true,
    detached: true,
  });
  child.on('error', () => {});
  child.unref();
}
async function run(command, args) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error('Installation failed.')),
    );
  });
}
try {
  if (process.argv.includes('--stop')) {
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    if (
      !Number.isInteger(state.port) ||
      state.port < 3000 ||
      state.port > 3010 ||
      !/^[a-f0-9]{64}$/.test(state.token)
    )
      throw new Error('Invalid launcher state.');
    if (await runningInstance(state.port))
      await fetch(`${origin(state.port)}/local-launcher/stop`, {
        method: 'POST',
        headers: { 'X-OmniReader-Launch': state.token },
      });
  } else {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 24 || (major === 24 && minor < 10))
      throw new Error('Install Node.js 24.10 or newer.');
    let existing;
    for (let port = 3000; port <= 3010; port++) {
      const running = await runningInstance(port);
      if (running) {
        if (running.version !== version) {
          const state = JSON.parse(readFileSync(stateFile, 'utf8'));
          if (state.port !== port || !/^[a-f0-9]{64}$/.test(state.token))
            throw new Error('Stop the older OmniReader copy before updating.');
          const stopped = await fetch(`${origin(port)}/local-launcher/stop`, {
            method: 'POST',
            headers: { 'X-OmniReader-Launch': state.token },
          });
          if (!stopped.ok) throw new Error('Stop the older OmniReader copy before updating.');
          for (let i = 0; i < 40 && (await runningInstance(port)); i++)
            await new Promise((r) => setTimeout(r, 100));
          if (await runningInstance(port))
            throw new Error('The old app is still stopping. Try Start again shortly.');
        } else existing = port;
        break;
      }
    }
    if (existing) {
      browser(origin(existing));
    } else {
      const dependencyHash=createHash('sha256').update(readFileSync(join(root,'package-lock.json'))).update(packaged?'runtime':'development').digest('hex');
      const dependencyStamp=join(root,'node_modules','.omnireader-dependencies');
      let installedHash='';try{installedHash=readFileSync(dependencyStamp,'utf8');}catch{/* first install */}
      if (!existsSync(join(root, 'node_modules', 'tsx', 'package.json')) || installedHash!==dependencyHash) {
        if (process.platform === 'win32')
          await run(process.env.ComSpec || 'cmd.exe', [
            '/d',
            '/c',
            `npm ci ${packaged ? '--omit=dev ' : ''}--no-audit --no-fund`,
          ]);
        else
          await run('npm', ['ci', ...(packaged ? ['--omit=dev'] : []), '--no-audit', '--no-fund']);
      }
      writeFileSync(dependencyStamp,dependencyHash);
      let port;
      const preferred=Number(process.env.OMNIREADER_PREFERRED_PORT);
      const ports=Array.from({length:11},(_,index)=>3000+index);
      if(ports.includes(preferred))ports.sort((a,b)=>Number(b===preferred)-Number(a===preferred));
      for (const candidate of ports) {
        const free = await new Promise((resolve) => {
          const s = createServer();
          s.once('error', () => resolve(false));
          s.listen(candidate, bindHost, () => s.close(() => resolve(true)));
        });
        if (free) {
          port = candidate;
          break;
        }
      }
      if (!port) throw new Error('Ports 3000–3010 are busy.');
      const token = randomBytes(32).toString('hex');
      const child = spawn(
        process.execPath,
        [
          `--env-file-if-exists=${join(home, '.env')}`,
          '--use-env-proxy',
          '--import',
          'tsx',
          'server/index.ts',
        ],
        {
          cwd: root,
          stdio: ['ignore', log, log],
          windowsHide: true,
          env: {
            ...process.env,
            NODE_ENV: 'development',
            DATA_DIR: data,
            OMNIREADER_BUNDLED: packaged ? '1' : '0',
            HOST: bindHost,
            OMNIREADER_LAN: '0',
            PORT: String(port),
            APP_ORIGIN: origin(port),
            OMNIREADER_LAUNCH_TOKEN: token,
          },
        },
      );
      let stopped = false;
      child.on('error', () => {
        stopped = true;
      });
      child.on('exit', (code) => {
        stopped = true;
        try {
          const state = JSON.parse(readFileSync(stateFile, 'utf8'));
          if (state.token === token) unlinkSync(stateFile);
        } catch {
          /* already stopped */
        }
        process.exitCode = code || 0;
      });
      let ready = false;
      for (let attempt = 0; attempt < 120 && !stopped; attempt++) {
        if (await runningInstance(port)) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      if (!ready) {
        child.kill();
        throw new Error('OmniReader could not start.');
      }
      writeFileSync(stateFile, JSON.stringify({ port, token }), { mode: 0o600 });
      browser(origin(port));
      for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
    }
  }
} catch (error) {
  writeFileSync(
    logFile,
    `\n${new Date().toISOString()} ${error instanceof Error ? error.message : 'Launch failed'}\n`,
    { flag: 'a', mode: 0o600 },
  );
  if (process.platform === 'win32')
    spawn(
      'wscript.exe',
      [
        join(root, 'scripts', 'launcher-error.vbs'),
        `OmniReader could not start or stop. See ${logFile} for details.`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
  process.exitCode = 1;
}
