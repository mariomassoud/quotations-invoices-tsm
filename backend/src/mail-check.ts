// Tries the Gmail sign-in in the settings, without sending anything.
//   On the server: bash live.sh email (runs this by itself)
//   On your laptop: npm run email (runs this by itself)
import { existsSync } from 'node:fs';
import { gmailSender, mailProblem, mailSettings } from './email.service';

async function check() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const settings = mailSettings();
  if (!settings) {
    console.log('Email is not set up: the Gmail sign-in is missing.');
    process.exit(1);
  }
  try {
    await gmailSender(settings).verify();
    console.log(`Gmail accepted the sign-in. Invoices will be sent from ${settings.from}.`);
  } catch (error) {
    console.log(mailProblem(error));
    process.exit(1);
  }
}

void check();
