// Sets the Gmail account that is read for quotations on this computer.
// Run it with:  npm run gmail
// It asks for the sign-in, tries it once (nothing is changed in Gmail), and saves it in backend/.env on this computer only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../backend/.env', import.meta.url));
const ADDRESS = /^[^\s@'"]+@[^\s@'"]+\.[A-Za-z]{2,}$/;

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
  console.log(`\n${message}\nNothing was saved. Run "npm run gmail" to try again.`);
  process.exit(1);
}

let ImapFlow;
try {
  ({ ImapFlow } = createRequire(fileURLToPath(new URL('../backend/package.json', import.meta.url)))('imapflow'));
} catch {
  stop('The Gmail part of the app is not installed yet. Run "npm --prefix backend install" first.');
}

console.log('The Gmail account where you write the reply drafts. It can be another account than the one sending invoices.');
console.log('It needs its own app password: "Email" in README.md says how to get one.');
const user = (await ask('Gmail account to read, such as mario@totalsitemanagement.com: ')).trim();
if (!ADDRESS.test(user)) stop(`"${user}" is not an email address.`);
const password = (await ask('App password for that account, 16 letters (it stays hidden): ', true)).replace(/\s+/g, '');
if (!/^[A-Za-z0-9]{8,64}$/.test(password)) stop("That doesn't look like a Google app password (16 letters).");

console.log('Trying the sign-in with Gmail (nothing is changed)...');
const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false, auth: { user, pass: password } });
try {
  await client.connect();
  await client.logout();
} catch (error) {
  stop(error.authenticationFailed
    ? 'Google refused that sign-in. Check the account and the app password, and that IMAP is on in that Gmail.'
    : `Couldn't reach Gmail: ${error.message}`);
}

const kept = existsSync(FILE)
  ? readFileSync(FILE, 'utf8').split(/\r?\n/).filter((line) => line.trim() && !/^\s*QUOTES_MAIL_(USER|PASSWORD)\s*=/.test(line))
  : ['# Settings for this computer. This file holds a password: never share it.'];
writeFileSync(FILE, [...kept, `QUOTES_MAIL_USER=${user}`, `QUOTES_MAIL_PASSWORD='${password}'`, ''].join('\n'), { mode: 0o600 });
console.log(`\nGmail accepted it. Restart the app (Ctrl+C, then npm run dev). Drafts in ${user} with a proposal will get a quotation.`);
