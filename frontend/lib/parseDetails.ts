// Finds the invoice number, work order number, client and service location in pasted text.
// It takes an email, a work order, or a whole invoice copied from Excel or a PDF.
import { readAddress, writeAddress, STATES } from './address';
import type { Client } from './types';

interface KnownStore {
  name: string;
  number: string;
  address: string;
  client_ids: number[];
}

export interface Details {
  number: string;
  work_order: string;
  date: string;
  service_date: string;
  client_id: number | null;
  store_name: string;
  store_address: string;
  rest: string; // what is left for parseJob: findings, scope and breakdown
}

const STATE = `(?:${STATES.flat().join('|')})`;
const PLACE = new RegExp(String.raw`^(.*?)[,\s]+(${STATE})[,\s]+(\d{5}(?:-\d{4})?)(?:[,\s]+(?:US|USA|United States))?\.?$`, 'i');
const STREET_WORD = String.raw`(?:street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|highway|hwy|parkway|pkwy|way|court|ct|circle|cir|plaza|pike|trail|loop|freeway|fwy|place|pl|square|route|broadway|expressway)\b`;
const STREET = /^(?:#?\d+[a-z]?(?:-\d+)?\s+\S|p\.?\s?o\.?\s+box\b|one\s|[nsew]\d+)/i;
const SUITE = /^(?:suite|ste|apt|apartment|unit|bldg|building|floor|fl|room|space|spc|#)\b|^#/i;
const DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const INVOICE = /\binv[-_ ]?([a-z]{1,10})[-_ ]?(\d{1,7})\b/i;
const ORDER = /^(?:work\s*order|w\s?[./]?\s?o|purchase\s*order|p\.?o|order|job|ticket|reference|ref|tracking)\b\.?\s*(?:number|no|num|id)?\.?\s*[:#-]*\s*((?:[a-z]{1,5}[ -])?[\w-]*\d{3}[\w-]*)$/i;
const BARE_ORDER = /^(?:[a-z]{1,5}[ -]?)?\d{5,}(?:-\d{1,3})?$/i;
const JOB_STARTS = /^(?:notes?|scope(?:\s+of\s+(?:the\s+)?works?)?|(?:(?:price|cost)\s+)?breakdown|findings?|what the team found|incurred|(?:first|second|third)?\s*additional)\b\s*(?::|$)/i;
const LABELS: [RegExp, 'location' | 'bill' | 'address' | 'skip'][] = [
  [/^(?:service\s*(?:location|address)|location(?:\s*name)?|store(?:\s*name)?|site(?:\s*name)?|property)\s*(?::\s*(.*))?$/i, 'location'],
  [/^(?:bill\s*to|client|customer|prepared\s*for)\s*(?::\s*(.*))?$/i, 'bill'],
  [/^(?:address|street(?:\s*address)?)\s*(?::\s*(.*))?$/i, 'address'],
  [/^(?:invoice|invoice\s*(?:#|number|no\.?)|date|work\s*order\s*(?:#|number|no\.?)?|w\.?o\.?\s*#?)\s*:?$/i, 'skip'],
];
const FOOTER = /^(?:thank you for your business|sales tax(?:es)? included|if you have any questions about this|mario at \()/i;

const squash = (value: string) => value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const company = (value: string) => squash(value.replace(/[,\s]+(?:llc|l\.l\.c\.|inc|corp|ltd|co)\.?\s*$/i, ''));
const number = (value: string) => value.replace(/[$,\s]/g, '');
const isNumber = (value: string) => /^-?(?:\d+\.?\d*|\.\d+)$/.test(number(value)) && /\d/.test(value);
const isoDate = (value: string) => {
  const found = DATE.exec(value);
  return found ? `${found[3]}-${found[1].padStart(2, '0')}-${found[2].padStart(2, '0')}` : '';
};

/** Splits text copied from Excel into rows of cells. A cell in quotes may hold several lines. */
export function readCells(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const all = text.replace(/\r\n?/g, '\n');
  for (let n = 0; n < all.length; n += 1) {
    const c = all[n];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (all[n + 1] === '"') { cell += '"'; n += 1; } else quoted = false;
    } else if (c === '"' && !cell && /"(?=\t|\n|$)/.test(all.slice(n + 1))) quoted = true;
    else if (c === '\t' || c === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

/** "Wax rings | 1 | 20 | 20" becomes "Wax rings: 1 x $20", which parseJob understands. */
function chargeLine(cells: string[]): string {
  const [name, ...values] = cells;
  if (values.length >= 2 && values.every(isNumber)) return `${name}: ${number(values[0])} x $${number(values[1])}`;
  if (values.length === 1 && isNumber(values[0])) return `${name}: $${number(values[0])}`;
  const line = cells.join(' ');
  // The same row copied from a PDF has only spaces between the columns
  const row = /^(.*[^\s\d.,$].*?)\s+(\d+(?:\.\d+)?)\s+\$?([\d,]+(?:\.\d+)?)\s+\$?([\d,]+(?:\.\d+)?)$/.exec(line);
  return row && Math.abs(Number(row[2]) * Number(number(row[3])) - Number(number(row[4]))) < 0.011
    ? `${row[1]}: ${row[2]} x $${number(row[3])}` : line;
}

/** The store's name and address, from lines such as a name, a street and "Cleburne, TX 76031, US". */
function readLocation(lines: string[]): { name: string; address: string; used: number[] } | null {
  const at = lines.findIndex((line) => PLACE.test(line));
  if (at < 0) return null;
  const used = [at];
  const place = PLACE.exec(lines[at])!;
  const state = STATES.find((pair) => pair.some((one) => one.toLowerCase() === place[2].toLowerCase()))![0];
  const before = place[1].split(',').map((piece) => piece.trim()).filter(Boolean);
  const city = before.pop() ?? '';
  let name = '';
  let street: string[] = [];

  if (before.length) { // everything on one line
    const first = before.findIndex((piece) => STREET.test(piece));
    if (first >= 0) {
      name = before.slice(0, first).join(', ');
      street = before.slice(first);
    } else {
      // "Murphy USA - 7773 1614 West Henderson Street"
      const inside = new RegExp(String.raw`^(.*?\S)\s+(\d+[a-z]?\s+(?!\d).*${STREET_WORD}.*)$`, 'i').exec(before[0]);
      if (inside) [name, street] = [inside[1].replace(/[\s,-]+$/, ''), [inside[2], ...before.slice(1)]];
      else street = before;
    }
  }
  let next = at - 1;
  if (!street.length) {
    while (next >= 0 && SUITE.test(lines[next])) { street.unshift(lines[next]); used.push(next); next -= 1; }
    if (next >= 0) { street.unshift(lines[next]); used.push(next); next -= 1; }
  }
  if (!name && next >= 0 && lines[next].length <= 120 && !/[.!?]$/.test(lines[next])) {
    name = lines[next];
    used.push(next);
  }
  return { name, address: writeAddress(readAddress(`${street.join(', ')}\n${city}, ${state} ${place[3]}`)), used };
}

export function parseDetails(text: string, clients: Client[], stores: KnownStore[]): Details {
  const found: Details = {
    number: '', work_order: '', date: '', service_date: '', client_id: null, store_name: '', store_address: '', rest: '',
  };
  const clientByCode = (code: string) => clients.find((c) => c.invoice_code && c.invoice_code === code.toUpperCase())?.id ?? null;
  const clientByName = (name: string) => clients.find((c) => company(c.name) === company(name))?.id ?? null;

  const rows = readCells(text.replace(/[\u00a0]/g, ' ').replace(/[\u200b-\u200f\ufeff]/g, ''))
    .map((row) => row.map((cell) => cell.trim()).filter(Boolean));
  // The details come first. The job starts at its first heading or charge, or under the table's headings.
  const isTable = (row: string[]) => /^date\b.*\bdescription\b.*\bqty\b/i.test(row.join(' '));
  const table = rows.findIndex(isTable);
  const begins = rows.findIndex((row) => row.length && (JOB_STARTS.test(row[0]) || /:\s*\d[\d.]*\s*x\s*\$|:\s*\$\s*\d/i.test(row.join(' '))
    || /: \d[\d.]* x \$/.test(chargeLine(row))));
  const end = table >= 0 ? table : begins >= 0 ? begins : rows.length;
  const header: string[] = []; // '' is an empty row
  const order = (value: string) => {
    const prefix = /^([a-z]+)[ -]+(?=\d)(.*)$/i.exec(value); // "HM-6690913", as the job folders are named
    const owner = prefix && clientByCode(prefix[1]);
    if (owner) found.client_id ??= owner;
    found.work_order ||= owner && prefix ? prefix[2] : value;
  };
  for (const row of rows.slice(0, end)) {
    const kept = row.filter((cell) => {
      const invoice = INVOICE.exec(cell);
      if (invoice && cell.length < 40) {
        found.number ||= `INV-${invoice[1].toUpperCase()}-${invoice[2].padStart(3, '0')}`;
        found.client_id ??= clientByCode(invoice[1]);
        return false;
      }
      const day = isoDate(cell.replace(/^(?:invoice\s*)?date\s*:?\s*/i, ''));
      if (day) { found.date ||= day; return false; }
      const named = ORDER.exec(cell);
      if (named || BARE_ORDER.test(cell)) { order(named ? named[1] : cell); return false; }
      return true;
    });
    header.push(...(kept.length ? kept : row.length ? [] : ['']));
  }

  // Sort the lines by the label above them
  const blocks: Record<'loose' | 'location' | 'bill', string[]> = { loose: [], location: [], bill: [] };
  let into: keyof typeof blocks = 'loose';
  let labelled = false;
  for (const line of header) {
    const label = LABELS.map(([pattern, kind]) => ({ match: pattern.exec(line), kind })).find(({ match }) => match);
    if (label?.match) {
      if (label.kind === 'location' || label.kind === 'bill') {
        into = label.kind;
        labelled = true;
      } else if (label.kind === 'address' && into === 'bill') into = 'location';
      const value = label.match[1]?.trim();
      if (value) blocks[into].push(value);
    } else if (line) blocks[into].push(line);
    else if (into === 'bill' && blocks.bill.length) into = 'loose';
  }
  for (const line of blocks.bill) found.client_id = clientByName(line) ?? found.client_id;
  const source = blocks.location.length ? blocks.location : blocks.loose;
  const place = readLocation(source);
  if (place) {
    found.store_name = place.name;
    found.store_address = place.address;
  }
  let loose = source.filter((_, n) => !place?.used.includes(n));
  if (!place && blocks.location.length) [found.store_name = '', ...loose] = source;
  loose = loose.filter((line) => {
    const client = clientByName(line);
    found.client_id ??= client;
    return client === null;
  });

  // A saved store fills in what the text doesn't say
  const street = squash(readAddress(found.store_address).street);
  const zip = readAddress(found.store_address).zip.slice(0, 5);
  let saved = street ? stores.filter((s) => {
    const other = readAddress(s.address);
    return squash(other.street) === street && other.zip.slice(0, 5) === zip;
  }) : [];
  if (!found.store_address) {
    const match = (line: string) => stores.filter((s) => [s.name, s.number, `${s.name}${s.number}`].some((one) => one && squash(one) === squash(line)));
    for (const line of [found.store_name, ...loose].filter(Boolean)) {
      const same = match(line);
      if (new Set(same.map((s) => s.address)).size !== 1) continue;
      saved = same;
      found.store_name = line === same[0].number ? same[0].name : line;
      found.store_address = same[0].address;
      loose = loose.filter((one) => one !== line);
      break;
    }
  }
  if (saved.length) {
    found.store_name ||= saved[0].name;
    const owners = new Set(saved.flatMap((s) => s.client_ids));
    if (owners.size === 1) found.client_id ??= [...owners][0];
  }

  const job = rows.slice(table >= 0 ? table + 1 : end).map((row) => {
    if (!row.length) return '';
    const day = isoDate(row[0]);
    if (day) found.service_date ||= day;
    return FOOTER.test(row.join(' ')) || isTable(row) ? '' : chargeLine(day ? row.slice(1) : row);
  });
  // In an invoice, what stands above the first label is our own name and address
  found.rest = [...(labelled ? [] : loose), ...job].join('\n').trim();
  return found;
}
