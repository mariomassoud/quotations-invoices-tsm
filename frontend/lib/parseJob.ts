// Reads a job written as plain text (findings, NOTE, SCOPE OF WORK, BREAKDOWN, totals)
// and turns it into the parts of a quotation.
import type { Item, Option, Part } from './types';

export interface ParsedJob {
  parts: Part[];
  options: Option[];
  problems: string[]; // things the person should check
}

type Section = 'findings' | 'note' | 'scope' | 'breakdown' | 'done';
interface Draft extends Part {
  stated: number | null; // the total written in the text
}

const NUMBER = String.raw`(?:\d[\d,]*(?:\.\d+)?|\.\d+)`;
const MONEY = String.raw`\$?\s*${NUMBER}`;
const UNIT = String.raw`(?:\s*(?:hours?|hrs?|h|lbs?|pounds?|units?|pcs?|pieces?|ea|each|days?|visits?|trips?|techs?|ft|sq\s?ft|gal|gallons?)\.?)?`;
const PRODUCT = new RegExp(
  String.raw`^(${MONEY})${UNIT}\s*[x×*@]\s*(${MONEY})(?:\s*(?:/|per)\s*[a-z]+)?${UNIT}(?:\s*=\s*(${MONEY}))?$`, 'i');
const FLAT = new RegExp(String.raw`^([-–−(]?)\s*(\$?)\s*[-–−]?\s*(${NUMBER})\)?$`);
const PART = /^((?:\d+(?:st|nd|rd|th)|first|second|third)\s+)?(incurred|additional)(\s*(?:#|no\.?|-)?\s*\d+)?\s*(?::\s*(.*)|)$/i;
const HEADINGS: [RegExp, Section][] = [
  [/^notes?\s*(?::\s*(.*))?$/i, 'note'],
  [/^scope(?:\s+of\s+(?:the\s+)?works?)?\s*(?::\s*(.*))?$/i, 'scope'],
  [/^(?:(?:price|cost)\s+)?breakdown\s*(?::\s*(.*))?$/i, 'breakdown'],
  [/^(?:findings?|what the team found)\s*(?::\s*(.*))?$/i, 'findings'],
];

const bare = (text: string) => text.replace(/[$,\s]/g, '');
const cents = (value: number) => Math.round(value * 100 + 1e-6);
const show = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

interface Charge extends Item {
  minus: boolean;
  stated: number | null;
}

/** "Tech 1 repair EMG: 2 x $120= $240" or "MISC: $50". Returns null if the line isn't a charge. */
function readCharge(line: string, inBreakdown: boolean): Charge | null {
  const readValue = (description: string, value: string, needsDollar: boolean): Charge | null => {
    const name = description.replace(/[\s:=–-]+$/, '');
    if (!name) return null;
    const product = PRODUCT.exec(value);
    if (product) {
      let [, quantity, price] = product;
      if (quantity.includes('$') && !price.includes('$')) [quantity, price] = [price, quantity]; // "$120 x 2"
      return {
        description: name, quantity: bare(quantity), price: bare(price), minus: false,
        stated: product[3] ? Number(bare(product[3])) : null,
      };
    }
    const flat = FLAT.exec(value);
    if (!flat || (needsDollar && !flat[2])) return null;
    return { description: name, quantity: '', price: bare(flat[3]), minus: /^\s*\$?\s*[-–−(]/.test(value), stated: null };
  };

  const colon = line.lastIndexOf(':');
  if (colon > 0) {
    const found = readValue(line.slice(0, colon), line.slice(colon + 1).trim(), !inBreakdown);
    if (found) return found;
  }
  // No colon: try each gap between words, longest value first
  const words = line.split(' ');
  for (let n = 1; n < words.length; n += 1) {
    const value = words.slice(n).join(' ').replace(/^[-–=] /, ''); // "Pipe - $35.50" isn't negative
    if (value.includes('$')) {
      const found = readValue(words.slice(0, n).join(' '), value, true);
      if (found) return found;
    }
  }
  return null;
}

/** The next free name: Additional, Additional 2, Additional 3 and so on. */
export function nextAdditional(taken: string[]): string {
  const used = taken.map((title) => title.trim().toLowerCase());
  let title = 'Additional';
  for (let n = 2; used.includes(title.toLowerCase()); n += 1) title = `Additional ${n}`;
  return title;
}

const blank = (title: string): Draft => ({ title, findings: '', note: '', scope: '', items: [], stated: null });

/** True for a plain list of charges with no headings, where "Wax ring: 20" must be a price. */
function isPlainList(lines: string[]): boolean {
  const charges = lines.filter((line) => readCharge(line, true)).length;
  return charges * 2 > lines.length && !lines.some((line) => HEADINGS.some(([pattern]) => pattern.test(line)));
}

export function parseJob(text: string): ParsedJob {
  const parts: Draft[] = [];
  const options: Option[] = [];
  const problems: string[] = [];
  let section: Section = 'findings';
  const plainList = isPlainList(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  let grand: number | null = null;
  let paragraph = false; // a blank line was seen

  const start = (title: string) => {
    parts.push(blank(title));
    section = 'findings';
  };
  const part = () => {
    if (!parts.length) parts.push(blank(''));
    return parts[parts.length - 1];
  };
  const write = (words: string) => {
    if (!words) return;
    if (section === 'done') start(''); // text after a total belongs to the next part
    if (section === 'breakdown') {
      problems.push(`This line wasn't added: "${words}"`);
      return;
    }
    const target = part();
    const name = section as 'findings' | 'note' | 'scope';
    target[name] += target[name] ? (paragraph ? '\n\n' : '\n') + words : words;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[\u00a0\t]/g, ' ').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/ +/g, ' ')
      .trim().replace(/^[*_•·▪]+\s*|^[-–]\s+|[*_]+$/g, '').trim();
    if (!line) {
      paragraph = true;
      continue;
    }
    const total = /^(grand\s+|sub\s*-?)?total\b(.*)$/i.exec(line);
    const figure = total && new RegExp(String.raw`(${MONEY})$`).exec(total[2]);
    const heading = PART.exec(line);
    const named = HEADINGS.map(([pattern, to]) => ({ match: pattern.exec(line), to })).find(({ match }) => match);
    const charge = readCharge(line, plainList || section === 'breakdown');

    if (total && figure) {
      const value = Number(bare(figure[1]));
      if (/^grand/i.test(total[1] ?? '')) grand = value;
      else if (!/^sub/i.test(total[1] ?? '')) part().stated = value;
      section = 'done';
    } else if (named?.match) {
      if (section === 'done' && named.to !== 'note') start('');
      section = named.to;
      paragraph = false;
      const rest = named.match[1]?.trim() ?? '';
      const first = rest && section === 'breakdown' ? readCharge(rest, true) : null;
      if (first) part().items.push(first);
      else write(rest);
    } else if (charge) {
      const tax = /\b(tax|vat)\b/i.test(charge.description);
      if (charge.minus || /^discount\b/i.test(charge.description)) {
        options.push({ label: charge.description, sign: '-', kind: 'amount', value: charge.price });
      } else if (tax) {
        problems.push(`Tax isn't filled in from the text. Set the tax rate in the Summary: "${line}"`);
      } else {
        if (section === 'done') start('');
        section = 'breakdown';
        const { description, quantity, price, stated } = charge;
        part().items.push({ description, quantity, price });
        const real = Number(quantity || 1) * Number(price);
        if (stated !== null && cents(stated) !== cents(real)) {
          problems.push(`${description}: your text says ${show(stated)}, but ${quantity} x ${show(Number(price))} is ${show(real)}.`);
        }
      }
    } else if (heading) {
      const title = `${heading[1] ?? ''}${heading[2]}${(heading[3] ?? '').replace(/\D+/g, ' ')}`.trim().toLowerCase();
      start(title[0].toUpperCase() + title.slice(1));
      paragraph = false;
      write(heading[4]?.trim() ?? '');
    } else {
      write(line);
    }
    paragraph = false;
  }

  // Jobs with several parts need a name for each
  if (parts.length > 1) {
    parts.forEach((one, n) => {
      const others = parts.filter((other) => other !== one).map((other) => other.title);
      const repeated = parts.slice(0, n).some((other) => other.title.toLowerCase() === one.title.toLowerCase());
      if (!one.title) one.title = n === 0 && !others.includes('Incurred') ? 'Incurred' : nextAdditional(others);
      else if (repeated) one.title = nextAdditional(parts.map((other) => other.title));
    });
  }

  const sums = parts.map((one) =>
    one.items.reduce((sum, item) => sum + cents(Number(item.quantity || 1) * Number(item.price)), 0) / 100);
  const off = options.reduce((sum, option) => sum + Number(option.value), 0);
  const compare = (name: string, stated: number | null, real: number) => {
    if (stated !== null && cents(stated) !== cents(real)) {
      problems.push(`${name}: your text says ${show(stated)}, but the lines add up to ${show(real)}.`);
    }
  };
  parts.forEach((one, n) => compare(
    one.title ? `${one.title} total` : 'Total', one.stated, sums[n] - (parts.length === 1 ? off : 0)));
  compare('Grand total', grand, sums.reduce((a, b) => a + b, 0) - off);

  return { parts: parts.map(({ stated, ...rest }) => rest), options, problems };
}
