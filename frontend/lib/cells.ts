// What makes the breakdown work like a spreadsheet: pasting rows from Excel, and sums such as =2*120
import { readCells } from './parseDetails';
import type { Item } from './types';

const COLUMNS = ['description', 'quantity', 'price'] as const;

/**
 * Puts rows copied from Excel into the breakdown, starting at one cell. Extra columns, such as
 * the amount, are left out. Returns null when only a single value was copied.
 */
export function pasteCells(text: string, items: Item[], row: number, column: number): Item[] | null {
  if (!/[\t\n]/.test(text.replace(/\s+$/, ''))) return null;
  const rows = readCells(text).filter((cells) => cells.some((cell) => cell.trim()));
  const next = [...items];
  rows.forEach((cells, n) => {
    const item: Item = { ...(next[row + n] ?? { description: '', quantity: '', price: '' }) };
    COLUMNS.slice(column).forEach((name, at) => {
      const value = cells[at]?.trim();
      if (value !== undefined) item[name] = name === 'description' ? value.replace(/\s+/g, ' ').slice(0, 300) : value.replace(/[$,\s]/g, '');
    });
    next[row + n] = item;
  });
  return next;
}

/** "=2*120+35" becomes "275". Returns null if it isn't a sum, and leaves mistakes as they were typed. */
export function calculateCell(typed: string): string | null {
  if (!typed.trim().startsWith('=')) return null;
  const tokens = typed.replace(/[$,\s=]/g, '').match(/\d+\.?\d*|\.\d+|[-+*/()]|./g) ?? [];
  let at = 0;
  const value = (): number => {
    const token = tokens[at];
    at += 1;
    if (token === '-') return -value();
    if (token === '(') {
      const inside = sum();
      at += 1;
      return tokens[at - 1] === ')' ? inside : NaN;
    }
    return token === undefined ? NaN : Number(token);
  };
  const product = (): number => {
    let total = value();
    while (tokens[at] === '*' || tokens[at] === '/') {
      at += 1;
      total = tokens[at - 1] === '*' ? total * value() : total / value();
    }
    return total;
  };
  function sum(): number {
    let total = product();
    while (tokens[at] === '+' || tokens[at] === '-') {
      at += 1;
      total = tokens[at - 1] === '+' ? total + product() : total - product();
    }
    return total;
  }
  const result = sum();
  return at === tokens.length && Number.isFinite(result) ? String(Math.round(result * 10000) / 10000) : null;
}
