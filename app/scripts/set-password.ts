// Sekai server mode: set or change the sign-in password. Run on the server with: npm run password
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { setPassword } from '../server/server-mode';

function ask(question: string): Promise<string> {
  return new Promise(done => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = (rl as any)._writeToOutput?.bind(rl);
    (rl as any)._writeToOutput = (s: string) => { if (s.startsWith(question)) write?.(s); else write?.(s.replace(/[^\r\n]/g, '*')); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); done(answer); });
  });
}
const dataDir = resolve(process.env.DATA_DIR || './data');
const first = process.env.SEKAI_PASSWORD || await ask('New Sekai password: ');
const again = process.env.SEKAI_PASSWORD || await ask('Type it again: ');
if (first !== again) { console.error('The passwords did not match. Nothing changed.'); process.exit(1); }
try { setPassword(dataDir, first); } catch (error) { console.error((error as Error).message); process.exit(1); }
console.log('Password saved. Sign in again on your devices.');
