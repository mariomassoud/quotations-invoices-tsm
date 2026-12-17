// Connects this app to the Total Site Management system for automatic store updates.
// Run it with:  npm run connect
// It asks for the sign-in, tries it once, and saves it in backend/.env on this computer only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../backend/.env', import.meta.url));
const ADDRESS = 'https://api.totalsitemanagement.com/api';

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    prompt.question(question, (answer) => {
      prompt.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    if (hidden) prompt._writeToOutput = () => {}; // don't show the password while typing
    prompt.on('SIGINT', () => process.exit(1));
  });
}

function stop(message) {
  console.log(`\n${message}\nNothing was saved. Run "npm run connect" to try again.`);
  process.exit(1);
}

const address = ((await ask(`API address, or press Enter for ${ADDRESS}\n> `)).trim() || ADDRESS).replace(/\/+$/, '');
let host;
try { host = new URL(address); } catch { stop('That address is not valid.'); }
if (host.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(host.hostname)) stop('The address has to start with https://');
const email = (await ask('Email for your system: ')).trim();
const password = await ask('Password (it stays hidden while you type): ', true);
if (!email || !password) stop('Both the email and the password are needed.');
const quote = ["'", '"', '`'].find((mark) => !password.includes(mark));
if (!quote) stop('That password has all three kinds of quotes in it, which the settings file cannot hold.');

console.log('Checking the sign-in...');
let reply;
try {
  reply = await fetch(`${address}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
} catch {
  stop(`Could not reach ${address}. The address may be wrong, or the internet is off.`);
}
if (reply.status === 404) stop(`${address} is not the right address for your system.`);
if ([400, 401, 403].includes(reply.status)) stop('Your system refused that email and password.');
if (!reply.ok) stop(`Your system answered with an error (${reply.status}).`);

// Sign out again, so this check doesn't leave a session open
const cookies = reply.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
if (!cookies) stop(`${address} is not the right address for your system.`);
await fetch(`${address}/auth/logout`, { method: 'POST', headers: { Cookie: cookies } }).catch(() => {});

const kept = existsSync(FILE)
  ? readFileSync(FILE, 'utf8').split(/\r?\n/).filter((line) => line.trim() && !/^\s*TSM_(API_URL|EMAIL|PASSWORD)\s*=/.test(line))
  : ['# Settings for this computer. This file holds a password: never share it.'];
writeFileSync(FILE, [...kept, `TSM_API_URL=${address}`, `TSM_EMAIL=${email}`, `TSM_PASSWORD=${quote}${password}${quote}`, ''].join('\n'), { mode: 0o600 });
console.log('\nConnected. Now start the app with: npm run dev\nYour stores will be copied within a minute.');
