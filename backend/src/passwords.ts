// Keeps passwords as a scrypt hash, so nobody can read them back from the database.
import { ScryptOptions, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const SHORTEST = 10;
const COST: ScryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password.normalize('NFKC'), salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key)));
});

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

// Checked when the email is unknown, so the answer takes as long as for a real one
const NOBODY = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

export async function checkPassword(password: string, saved: string | null): Promise<boolean> {
  const [salt, hash] = (saved ?? NOBODY).split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt), hash) && saved !== null;
}

/** Why a new password can't be used, or null. */
export function passwordProblem(password: string): string | null {
  if (password.length < SHORTEST) return `Use at least ${SHORTEST} characters.`;
  return password.length > 200 ? 'That password is too long.' : null;
}

export const cleanEmail = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase().slice(0, 200) : '');
