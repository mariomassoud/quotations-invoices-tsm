// Cleans up what the forms send and works out every total.
// Money is whole-number maths (BigInt), never floating point, so the screen
// and the PDF always show the same exact figures.
import { BadRequestException } from '@nestjs/common';

export interface Item {
  description: string;
  quantity: string; // '' means a flat amount, such as "Incurred: $150"
  price: string;
}

export interface Part {
  title: string;
  findings: string;
  note: string;
  scope: string;
  items: Item[];
}

export interface Option {
  label: string;
  sign: '+' | '-';
  kind: 'percent' | 'amount';
  value: string;
}

/** What the document is called: a first quotation, or an increase to an approved amount. */
export type Kind = 'quotation' | 'increase';

export interface Quote {
  kind: Kind;
  work_order: string;
  date: string;
  subject: string;
  store_name: string;
  store_address: string;
  currency: string;
  tax_name: string;
  tax_rate: string;
  parts: Part[];
  options: Option[];
}

export interface Totals {
  parts: { lines: string[]; total: string }[];
  subtotal: string;
  options: string[];
  tax: string;
  total: string;
}

export interface Client {
  id: number;
  name: string;
  contact: string;
  address: string;
  email: string;
  phone: string;
}

export interface Store {
  id: number;
  number: string;
  name: string;
  address: string;
  phone: string;
  contact: string;
  client_ids: number[];
  imported: boolean;
}

export interface Company {
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_id: string;
  color: string;
  paper: 'letter' | 'a4';
  currency: string;
  tax_name: string;
  tax_rate: string;
}

const NO_DECIMALS = ['CLP', 'ISK', 'JPY', 'KRW', 'PYG', 'UGX', 'VND', 'XAF', 'XOF'];
const THREE_DECIMALS = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' };
const MAX_ROWS = 300;
const PLACES = 4; // quantities, prices and rates are kept to 4 decimal places

type Row = Record<string, unknown>;

// Cleaning ------------------------------------------------------------------

export function fail(message: string): never {
  throw new BadRequestException(message);
}

export function asRow(value: unknown): Row {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('The form sent something unexpected. Reload the page and try again.');
  }
  return value as Row;
}

export function asRows(value: unknown, limit = MAX_ROWS): Row[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail('The form sent something unexpected. Reload the page and try again.');
  if (value.length > limit) fail(`That has too many rows. The most allowed is ${limit}.`);
  return value.map(asRow);
}

export function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\r\n/g, '\n').replace(/\0/g, '').trim().slice(0, limit);
}

/** Returns a plain number as text, such as "1250.5", or stops with a clear message. */
function amount(value: unknown, label: string, maximum = 1_000_000_000): string {
  const typed = text(value, 40).replace(/[$,\s]/g, '');
  if (!typed) return '0';
  if (/^-/.test(typed)) fail(`${label} can't be negative. To take money off, use an option.`);
  if (!/^(\d+\.?\d*|\.\d+)$/.test(typed)) fail(`${label} must be a number.`);
  const [whole, decimals = ''] = typed.split('.');
  const kept = decimals.replace(/0+$/, '');
  if (kept.length > PLACES) fail(`${label} can have at most ${PLACES} decimal places.`);
  if (Number(typed) > maximum) fail(`${label} is too large.`);
  return (whole.replace(/^0+(?=\d)/, '') || '0') + (kept ? `.${kept}` : '');
}

function cleanDate(value: unknown): string {
  const typed = text(value, 10);
  if (!typed) return '';
  const day = new Date(`${typed}T00:00:00Z`);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(typed) && !Number.isNaN(day.getTime())
    && day.toISOString().startsWith(typed);
  return valid ? typed : fail("The date isn't valid.");
}

function cleanCurrency(value: unknown): string {
  const code = text(value, 3).toUpperCase() || 'USD';
  return /^[A-Z]{3}$/.test(code) ? code : fail('Currency must be a 3-letter code such as USD.');
}

export function cleanClient(value: unknown): Omit<Client, 'id'> {
  const row = asRow(value);
  const client = {
    name: text(row.name, 200),
    contact: text(row.contact, 200),
    address: text(row.address, 600),
    email: text(row.email, 200),
    phone: text(row.phone, 60),
  };
  if (!client.name) fail("Enter the client's name.");
  return client;
}

export function cleanStore(value: unknown): Omit<Store, 'id' | 'imported'> {
  const row = asRow(value);
  const store = {
    number: text(row.number, 100),
    name: text(row.name, 200),
    address: text(row.address, 600),
    phone: text(row.phone, 60),
    contact: text(row.contact, 200),
    client_ids: Array.isArray(row.client_ids) ? row.client_ids.filter((id) => Number.isInteger(id)) : [],
  };
  if (!store.name) fail("Enter the store's name.");
  return store;
}

export function cleanCompany(value: unknown): Company {
  const row = asRow(value);
  const color = text(row.color, 7);
  if (!/^#[0-9a-f]{6}$/i.test(color)) fail('Pick a valid brand color.');
  return {
    name: text(row.name, 200),
    address: text(row.address, 600),
    phone: text(row.phone, 60),
    email: text(row.email, 200),
    website: text(row.website, 200),
    tax_id: text(row.tax_id, 60),
    color,
    paper: row.paper === 'a4' ? 'a4' : 'letter',
    currency: cleanCurrency(row.currency),
    tax_name: text(row.tax_name, 40) || 'Tax',
    tax_rate: amount(row.tax_rate, 'Tax rate', 100),
  };
}

function cleanPart(row: Row): Part {
  const title = text(row.title, 80);
  const where = title ? `${title}, line` : 'Line';
  const items = asRows(row.items).map((item, n) => ({
    description: text(item.description, 300),
    quantity: text(item.quantity, 40) ? amount(item.quantity, `${where} ${n + 1}: quantity`) : '',
    price: amount(item.price, `${where} ${n + 1}: price`),
  }));
  return {
    title,
    findings: text(row.findings, 8000),
    note: text(row.note, 8000),
    scope: text(row.scope, 8000),
    items: items.filter((item) => item.description || item.price !== '0'),
  };
}

export function cleanQuote(value: unknown): Quote {
  const row = asRow(value);
  const options = asRows(row.options).map((option, n): Option => {
    const kind = option.kind === 'percent' ? 'percent' : 'amount';
    return {
      label: text(option.label, 200),
      sign: option.sign === '+' ? '+' : '-',
      kind,
      value: amount(option.value, `Option ${n + 1}: value`, kind === 'percent' ? 100 : undefined),
    };
  });
  return {
    kind: row.kind === 'increase' ? 'increase' : 'quotation',
    work_order: text(row.work_order, 60),
    date: cleanDate(row.date),
    subject: text(row.subject, 200),
    store_name: text(row.store_name, 200),
    store_address: text(row.store_address, 600),
    currency: cleanCurrency(row.currency),
    tax_name: text(row.tax_name, 40) || 'Tax',
    tax_rate: amount(row.tax_rate, 'Tax rate', 100),
    parts: asRows(row.parts).map(cleanPart),
    options: options.filter((option) => option.label || option.value !== '0'),
  };
}

// Totals --------------------------------------------------------------------

function decimalsFor(currency: string): number {
  if (NO_DECIMALS.includes(currency)) return 0;
  return THREE_DECIMALS.includes(currency) ? 3 : 2;
}

/** "142.5" with 4 places becomes 1425000n. */
function toUnits(value: string, places: number): bigint {
  const [whole, decimals = ''] = value.split('.');
  return BigInt(whole + decimals.padEnd(places, '0'));
}

function fromUnits(units: bigint, places: number): string {
  const digits = (units < 0n ? -units : units).toString().padStart(places + 1, '0');
  const sign = units < 0n ? '-' : '';
  return places ? `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}` : sign + digits;
}

/** Divides and rounds halves up. Only used on amounts of zero or more. */
const divide = (value: bigint, by: bigint) => (value * 2n + by) / (by * 2n);
const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);

/** Each part's breakdown, then + and - options, then tax on what is left. */
export function calculate(quote: Quote): Totals {
  const places = decimalsFor(quote.currency);
  const scale = 10n ** BigInt(PLACES);
  const percent = (of: bigint, rate: string) => divide(of * toUnits(rate, PLACES), 100n * scale);
  const round = (units: bigint, from: number) => divide(units, 10n ** BigInt(from - places));

  const parts = quote.parts.map((part) => part.items.map((item) =>
    round(toUnits(item.quantity || '1', PLACES) * toUnits(item.price, PLACES), PLACES * 2)));
  const subtotal = sum(parts.map(sum));

  const options = quote.options.map((option) => {
    const value = option.kind === 'percent'
      ? percent(subtotal, option.value)
      : round(toUnits(option.value, PLACES), PLACES);
    return option.sign === '-' ? -value : value;
  });
  const net = subtotal + sum(options);
  if (net < 0n) fail('The − options take off more than the breakdown adds up to.');
  const tax = percent(net, quote.tax_rate);

  const show = (units: bigint) => fromUnits(units, places);
  return {
    parts: parts.map((lines) => ({ lines: lines.map(show), total: show(sum(lines)) })),
    subtotal: show(subtotal),
    options: options.map(show),
    tax: show(tax),
    total: show(net + tax),
  };
}

/**
 * Writes amounts as $240. If any amount has cents, they all show them.
 * Unit prices don't count, so 2 x $142.50 can still come to $285.
 */
export function moneyWriter(quote: Quote, totals: Totals): (value: string) => string {
  const hasCents = (value: string) => /\.\d*[1-9]/.test(value);
  const amounts = [...totals.parts.flatMap((part) => part.lines), ...totals.options, totals.tax, totals.total];
  const usual = decimalsFor(quote.currency);
  const places = amounts.some(hasCents) ? usual : 0;
  const symbol = SYMBOLS[quote.currency] ?? `${quote.currency} `;
  return (value) => {
    const [whole, decimals = ''] = value.replace('-', '').split('.');
    const kept = decimals.replace(/0+$/, '');
    const needed = kept ? Math.max(usual, kept.length) : places;
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
    return symbol + grouped + (needed ? `.${kept.padEnd(needed, '0')}` : '');
  };
}

/** What still has to be filled in before a PDF can be made, or null. */
export function missingForPdf(quote: Quote, client: Client | null, company: Company): string | null {
  if (!company.name) return 'Add your company name under Company details first.';
  if (!quote.work_order) return 'Add the work order number.';
  if (!client) return 'Choose a client.';
  if (!quote.date) return 'Add the date.';
  if (!quote.store_name) return 'Add the store name.';
  if (!quote.store_address) return 'Add the store address.';
  if (!quote.parts.length) return 'Add at least one line to the breakdown.';
  const several = quote.parts.length > 1;
  for (const [p, part] of quote.parts.entries()) {
    if (several && !part.title) return `Part ${p + 1} needs a title, such as Incurred or Additional.`;
    const where = several ? ` in ${part.title}` : '';
    if (!part.items.length) return `Add at least one line to the breakdown${where}.`;
    const blank = part.items.findIndex((item) => !item.description);
    if (blank >= 0) return `Breakdown line ${blank + 1}${where} needs a description.`;
  }
  const unnamed = quote.options.findIndex((option) => !option.label);
  return unnamed >= 0 ? `Option ${unnamed + 1} needs a name.` : null;
}

/** Reads { ids: [3, 8] }, the rows a person ticked. */
export function idList(body: unknown): number[] {
  const { ids } = asRow(body);
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(id))) fail('Nothing was chosen.');
  return ids as number[];
}
