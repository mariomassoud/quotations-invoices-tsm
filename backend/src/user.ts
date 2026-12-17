// Adds people who can sign in, gives them a new password, or removes them.
// Run it with:  npm run user
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { DatabaseService } from './database.service';
import { cleanEmail, hashPassword, passwordProblem } from './passwords';

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    prompt.question(question, (answer) => {
      prompt.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    if (hidden) (prompt as unknown as { _writeToOutput: () => void })._writeToOutput = () => undefined;
    prompt.on('SIGINT', () => process.exit(1));
  });
}

async function newPassword(): Promise<string> {
  for (;;) {
    const password = await ask('Password, at least 10 characters (it stays hidden while you type): ', true);
    const problem = passwordProblem(password);
    if (problem) console.log(problem);
    else if (await ask('The same password again: ', true) === password) return password;
    else console.log('Those two are not the same. Try again.');
  }
}

async function run() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const db = new DatabaseService();
  await db.onModuleInit();
  const users = await db.query<{ id: number; name: string; email: string }>('SELECT id, name, email FROM users ORDER BY email');
  console.log(users.length
    ? `\nPeople who can sign in:\n${users.map((user) => `  ${user.email}  ${user.name}`).join('\n')}\n`
    : '\nNobody can sign in yet. Add the first person.\n');

  const email = cleanEmail(await ask('Email of the person to add or change: '));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.log('That is not an email address. Nothing was changed.');
  } else {
    const known = users.find((user) => user.email === email);
    const choice = known ? (await ask(`${known.name || email} can already sign in. Type 1 for a new password, 2 to remove: `)).trim() : '1';
    if (known && choice === '2') {
      await db.query('DELETE FROM users WHERE id = $1', [known.id]);
      console.log(`${email} can't sign in any more.`);
    } else if (choice === '1') {
      const name = known ? known.name : (await ask('Name: ')).trim().slice(0, 100);
      const password = await hashPassword(await newPassword());
      const [user] = await db.query<{ id: number }>(
        `INSERT INTO users (email, name, password) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET password = excluded.password RETURNING id`, [email, name, password]);
      await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]); // signs them out everywhere
      console.log(`Done. ${email} can sign in with that password.`);
    } else console.log('Nothing was changed.');
  }
  await db.onModuleDestroy();
}

run().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
