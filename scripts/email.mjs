// Sets the Gmail sign-in for emailing invoices from this computer.
// Run it with:  npm run email
// It asks for the sign-in, tries it once (nothing is sent), and saves it in backend/.env on this computer only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../backend/.env', import.meta.url));
const FROM = 'accounting@totalsitemanagement.com';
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
  console.log(`\n${message}\nNothing was saved. Run "npm run email" to try again.`);
  process.exit(1);
}

let nodemailer;
try {
  nodemailer = createRequire(fileURLToPath(new URL('../backend/package.json', import.meta.url)))('nodemailer');
} catch {
  stop('The email part of the app is not installed yet. Run "npm run setup" first.');
}

console.log('Gmail sign-in for emailing invoices. "Email" in README.md says how to get an app password.');
const user = (await ask('Google account that signs in, such as mario@totalsitemanagement.com: ')).trim();
if (!ADDRESS.test(user)) stop(`"${user}" is not an email address.`);
const password = (await ask('App password from Google, 16 letters (it stays hidden): ', true)).replace(/\s+/g, '');
if (!/^[A-Za-z0-9]{8,64}$/.test(password)) stop("That doesn't look like a Google app password (16 letters).");
const from = (await ask(`Send invoices from, or press Enter for ${FROM}: `)).trim() || FROM;
if (!ADDRESS.test(from)) stop(`"${from}" is not an email address.`);

console.log('Trying the sign-in with Gmail (nothing is sent)...');
try {
  await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: password }, connectionTimeout: 20_000 }).verify();
} catch (error) {
  stop(error.code === 'EAUTH'
    ? 'Google refused that sign-in. Check the account, and make a new app password if needed.'
    : `Couldn't reach Gmail: ${error.message}`);
}

const kept = existsSync(FILE)
  ? readFileSync(FILE, 'utf8').split(/\r?\n/).filter((line) => line.trim() && !/^\s*MAIL_(USER|PASSWORD|FROM)\s*=/.test(line))
  : ['# Settings for this computer. This file holds a password: never share it.'];
writeFileSync(FILE, [...kept, `MAIL_USER=${user}`, `MAIL_PASSWORD='${password}'`, `MAIL_FROM=${from}`, ''].join('\n'), { mode: 0o600 });
console.log(`\nGmail accepted it. Restart the app (Ctrl+C, then npm run dev) and invoices will be sent from ${from}.`);
