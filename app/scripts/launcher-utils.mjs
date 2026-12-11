import { existsSync } from 'node:fs';
import { join } from 'node:path';
export function windowsBrowser(url, env = process.env, exists = existsSync) {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    !/^[0-9]+$/.test(parsed.port)
  )
    throw new Error('Invalid local reader address.');
  const paths = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
    .filter(Boolean)
    .map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  const chrome = paths.find(exists);
  return chrome
    ? { command: chrome, args: [url] }
    : { command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] };
}
