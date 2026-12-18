// Tries the sign-in of the Gmail account that is read for quotations, without changing anything.
//   On the server: bash live.sh gmail (runs this by itself)
import { existsSync } from 'node:fs';
import { openGmail, readerSettings } from './gmail-quotes.service';

async function check() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const settings = readerSettings();
  if (!settings) {
    console.log('The Gmail account to read is not set up.');
    process.exit(1);
  }
  try {
    const client = await openGmail(settings);
    await client.logout();
    console.log(`Gmail accepted the sign-in. Drafts in ${settings.user} with a proposal get a quotation.`);
  } catch (error) {
    console.log((error as Error).message);
    process.exit(1);
  }
}

void check();
