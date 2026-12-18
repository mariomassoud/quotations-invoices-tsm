// Copies the reader from the front end to the back end, so Gmail reads text the same way as the paste box.
// Run it with: npm run reading
import { copyFileSync } from 'node:fs';

for (const file of ['parseJob.ts', 'parseDetails.ts', 'address.ts']) {
  copyFileSync(new URL(`../frontend/lib/${file}`, import.meta.url), new URL(`../backend/src/reading/${file}`, import.meta.url));
}
console.log('Copied the reader to backend/src/reading.');
