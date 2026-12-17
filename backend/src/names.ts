// Compares company names without being strict about how they are written.

const LEGAL = new Set(['llc', 'inc', 'incorporated', 'corp', 'corporation', 'ltd', 'limited', 'lp', 'llp', 'pllc']);

function words(name: string): string[] {
  const all = name.normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '') // accents
    .replace(/&/g, ' and ')
    .replace(/['.]/g, '') // "L.L.C." is "LLC"
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const kept = all.filter((word) => !LEGAL.has(word) && word !== 'the');
  return kept.length ? kept : all;
}

/** Equal for names that differ only in capitals, spaces, punctuation or "LLC": "Corner Stone, LLC" and "cornerstone". */
export function nameKey(name: string): string {
  return words(name).join('') || name.trim().toLowerCase();
}

/** How many letters have to change to get from one name to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, n) => n);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length];
}

/** True for names that could be the same company, such as "Master Maintenance" and "Master Maintenance National". */
export function looksAlike(a: string, b: string): boolean {
  const [keyA, keyB] = [nameKey(a), nameKey(b)];
  if (keyA === keyB) return true;
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  if (short.length >= 2 && short.every((word, n) => word === long[n])) return true;
  const length = Math.min(keyA.length, keyB.length);
  const allowed = length >= 10 ? 2 : length >= 5 ? 1 : 0; // typing mistakes
  return allowed > 0 && Math.abs(keyA.length - keyB.length) <= allowed && distance(keyA, keyB) <= allowed;
}
