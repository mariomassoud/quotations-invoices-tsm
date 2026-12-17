// Draws the quotation PDF. Change this file to change how quotations look.
import { PDFDocument, PDFFont, PDFImage, PDFPage, RGB, StandardFonts, rgb } from 'pdf-lib';
import { Client, Company, Quote, calculate, fail, moneyWriter } from './quote';

const INK = rgb(0.11, 0.137, 0.129);
const MUTED = rgb(0.36, 0.4, 0.388);
const RULE = rgb(0.804, 0.827, 0.82);
const MARGIN = 51;
const TOP = 46;
const BOTTOM = 60;

export interface Style {
  bold?: boolean;
  size?: number;
  leading?: number;
  color?: RGB;
  face?: PDFFont; // used instead of the sheet's own fonts
}

interface AmountRow {
  name: string;
  rate?: string;
  amount: string;
  gap?: boolean;
}

const BODY: Style = { size: 10.5, leading: 14.5 };
const SMALL: Style = { size: 9, leading: 12.5, color: MUTED };
const BOLD: Style = { ...BODY, bold: true };

/** Swaps characters the PDF font lacks for ones that look the same. */
function tidy(text: string): string {
  return text.normalize('NFC')
    .replace(/\t/g, '    ')
    .replace(/[\u00a0\u2002-\u200a\u202f]/g, ' ')
    .replace(/[\u200b-\u200f\u2060\ufe0f\ufeff]/g, '')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\u2212/g, '\u2013')
    .replace(/[\u2028\u2029\v\f\r]/g, '\n');
}

/** Keeps track of where we are on the page and starts new pages as needed. */
export class Sheet {
  page!: PDFPage;
  y = 0;

  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly strong: PDFFont,
    readonly characters: Set<number>,
    readonly size: [number, number],
  ) {
    this.newPage();
  }

  get width() {
    return this.size[0] - 2 * MARGIN;
  }

  newPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - TOP;
  }

  /** Starts a new page unless this much height is still free. */
  need(height: number) {
    const full = this.size[1] - TOP - BOTTOM;
    if (this.y - height < BOTTOM && height <= full) this.newPage();
  }

  font(style: Style) {
    return style.face ?? (style.bold ? this.strong : this.regular);
  }

  measure(text: string, style: Style) {
    return this.font(style).widthOfTextAtSize(text, style.size!);
  }

  /** Splits text into lines that fit the width. */
  wrap(raw: string, style: Style, width: number): string[] {
    const text = tidy(raw);
    for (const character of text) {
      if (character !== '\n' && !this.characters.has(character.codePointAt(0)!)) {
        fail(`The PDF font can't show "${character}". Please replace it and try again.`);
      }
    }
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (let word of paragraph.split(' ')) {
        const longer = line ? `${line} ${word}` : word;
        if (this.measure(longer, style) <= width) {
          line = longer;
          continue;
        }
        if (line) lines.push(line);
        while (this.measure(word, style) > width) {
          let end = word.length - 1;
          while (end > 1 && this.measure(word.slice(0, end), style) > width) end -= 1;
          lines.push(word.slice(0, end));
          word = word.slice(end);
        }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }

  draw(text: string, x: number, y: number, style: Style) {
    this.page.drawText(text, {
      x, y: y - style.size!, size: style.size, font: this.font(style), color: style.color ?? INK,
    });
  }

  drawRight(text: string, right: number, y: number, style: Style) {
    this.draw(text, right - this.measure(text, style), y, style);
  }

  /** Text in a column, without page breaks. Returns the y below it. */
  column(raw: string, x: number, y: number, width: number, style: Style, right = false): number {
    for (const line of this.wrap(raw, style, width)) {
      if (right) this.drawRight(line, x + width, y, style);
      else this.draw(line, x, y, style);
      y -= style.leading!;
    }
    return y;
  }

  /** Full-width text that may run over to the next page. */
  flow(raw: string, style: Style) {
    for (const line of this.wrap(raw, style, this.width)) {
      this.need(style.leading!);
      this.draw(line, MARGIN, this.y, style);
      this.y -= style.leading!;
    }
  }

  rule(y: number, thickness: number, color: RGB) {
    this.page.drawLine({
      start: { x: MARGIN, y }, end: { x: MARGIN + this.width, y }, thickness, color,
    });
  }
}

export async function buildPdf(
  quote: Quote, client: Client, company: Company, logo: Buffer | null,
): Promise<Buffer> {
  const totals = calculate(quote);
  const money = moneyWriter(quote, totals);
  const channel = (from: number) => parseInt(company.color.slice(from, from + 2), 16) / 255;
  const accent = rgb(channel(1), channel(3), channel(5));

  const doc = await PDFDocument.create();
  const name = quote.kind === 'increase' ? 'INCREASE' : 'Quotation';
  doc.setTitle(`${name}, work order ${quote.work_order}`);
  doc.setAuthor(company.name);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const strong = await doc.embedFont(StandardFonts.HelveticaBold);
  const sheet = new Sheet(doc, regular, strong, new Set(regular.getCharacterSet()),
    company.paper === 'a4' ? [595.28, 841.89] : [612, 792]);
  const { width } = sheet;
  const right = MARGIN + width;
  const heading: Style = { bold: true, size: 11, leading: 17, color: accent };

  // Company on the left; title, work order and date on the right
  const top = sheet.y;
  let left = top;
  if (logo) {
    const image: PDFImage = await doc.embedPng(logo);
    const size = image.scaleToFit(170, 62);
    sheet.page.drawImage(image, { x: MARGIN, y: top - size.height, ...size });
    left -= size.height + 9;
  }
  const side = width - 236;
  left = sheet.column(company.name, MARGIN, left, side, { bold: true, size: 13, leading: 18 });
  const contact = [company.address, company.phone, company.email, company.website,
    company.tax_id && `Tax ID: ${company.tax_id}`].filter(Boolean).join('\n');
  if (contact) left = sheet.column(contact, MARGIN, left, side, SMALL);

  const facts = right - 220;
  sheet.drawRight(name, right, top, { bold: true, size: 24, color: accent });
  let rightY = top - 36;
  for (const [label, value] of [['Work order number', quote.work_order], ['Date', longDate(quote.date)]]) {
    sheet.draw(label, facts, rightY - 1, SMALL);
    rightY = sheet.column(value, facts + 90, rightY, 130, BOLD, true) - 2;
  }
  sheet.y = Math.min(left, rightY) - 22;

  // Client and store
  const half = width / 2;
  const pair = (x: number, label: string, name: string, details: string) => {
    let y = sheet.y;
    sheet.draw(label, x, y, SMALL);
    y = sheet.column(name, x, y - 14, half - 20, BOLD);
    return details ? sheet.column(details, x, y, half - 20, BODY) : y;
  };
  sheet.y = Math.min(
    pair(MARGIN, 'Prepared for', client.name,
      [client.contact, client.address, client.email, client.phone].filter(Boolean).join('\n')),
    pair(MARGIN + half, 'Service location', quote.store_name, quote.store_address),
  ) - 18;

  if (quote.subject) {
    sheet.draw('Subject', MARGIN, sheet.y, SMALL);
    sheet.y -= 14;
    sheet.flow(quote.subject, BOLD);
    sheet.y -= 12;
  }

  const section = (title: string, body: string) => {
    if (!body) return;
    if (title) {
      sheet.need(heading.leading! + 2 * BODY.leading!);
      sheet.draw(title, MARGIN, sheet.y, heading);
      sheet.y -= heading.leading!;
    }
    sheet.flow(body, BODY);
    sheet.y -= 13;
  };

  // Columns: description, "2 x $120", amount
  const nameWidth = width - 215;
  const rowHeight = (row: AmountRow) =>
    sheet.wrap(row.name, BODY, nameWidth).length * BODY.leading! + 5 + (row.gap ? 8 : 0);
  const drawRow = (row: AmountRow) => {
    if (row.gap) sheet.y -= 8;
    if (row.rate) sheet.drawRight(row.rate, right - 100, sheet.y, BODY);
    sheet.drawRight(row.amount, right, sheet.y, BODY);
    sheet.y = sheet.column(row.name, MARGIN, sheet.y, nameWidth, BODY) - 5;
  };
  const totalHeight = 34;
  const amounts = (title: string, rows: AmountRow[], total: [string, string] | null, size: number) => {
    const heights = rows.map(rowHeight);
    const all = heights.reduce((a, b) => a + b, 0) + (title ? heading.leading! : 0) + (total ? totalHeight : 0);
    sheet.need(all); // short breakdowns stay on one page
    if (title) {
      sheet.need(heading.leading! + (heights[0] ?? 0));
      sheet.draw(title, MARGIN, sheet.y, heading);
      sheet.y -= heading.leading!;
    }
    rows.forEach((row, n) => {
      sheet.need(heights[n] + (n === rows.length - 1 && total ? totalHeight : 0));
      drawRow(row);
    });
    if (total) {
      sheet.y -= 3;
      sheet.rule(sheet.y, 1.2, accent);
      sheet.y -= 8;
      sheet.drawRight(total[1], right, sheet.y, { bold: true, size });
      sheet.y = sheet.column(total[0], MARGIN, sheet.y, width - 130, { bold: true, size, leading: size + 5 });
    }
  };

  // Each part: what was found, notes, scope of work, breakdown
  const several = quote.parts.length > 1;
  const taxed = quote.tax_rate !== '0';
  const extras = taxed || quote.options.length > 0;
  quote.parts.forEach((part, p) => {
    if (part.title) {
      sheet.need(70);
      sheet.flow(part.title.toUpperCase(), { bold: true, size: 14, leading: 21 });
    }
    section('', part.findings);
    section('NOTE', part.note);
    section('SCOPE OF WORK', part.scope);
    const rows = part.items.map((item, n): AmountRow => ({
      name: item.description,
      rate: item.quantity && `${group(item.quantity)} x ${money(item.price)}`,
      amount: money(totals.parts[p].lines[n]),
      // A small gap separates "2 x $120" lines from flat amounts.
      gap: n > 0 && Boolean(item.quantity) !== Boolean(part.items[n - 1].quantity),
    }));
    const own: [string, string] = [`TOTAL ${part.title.toUpperCase()}`.trim(), money(totals.parts[p].total)];
    amounts('BREAKDOWN', rows, several || !extras ? own : null, several ? 11 : 13);
    sheet.y -= several ? 24 : 6;
  });

  // Discounts, extra charges and tax, then the final total
  if (several || extras) {
    const rows: AmountRow[] = extras ? [{ name: 'Subtotal', amount: money(totals.subtotal) }] : [];
    quote.options.forEach((option, n) => rows.push({
      name: option.kind === 'percent' ? `${option.label} (${option.value}%)` : option.label,
      amount: `${option.sign === '+' ? '+' : '–'} ${money(totals.options[n])}`,
    }));
    if (taxed) rows.push({ name: `${quote.tax_name} (${quote.tax_rate}%)`, amount: money(totals.tax) });
    amounts('', rows, [several ? 'GRAND TOTAL' : 'TOTAL', money(totals.total)], 13);
  }

  // Footer, once the number of pages is known
  const pages = doc.getPages();
  const footer = [company.name, `Work order ${quote.work_order}`, company.phone, company.email]
    .filter(Boolean).join('  |  ');
  const small: Style = { ...SMALL, size: 8.5 };
  let shown = tidy(footer).replace(/\n/g, ' ');
  while (sheet.measure(shown, small) > width - 80) shown = `${shown.replace(/…$/, '').slice(0, -1)}…`;
  pages.forEach((page, n) => {
    sheet.page = page;
    sheet.rule(42, 0.6, RULE);
    sheet.draw(shown, MARGIN, 36, small);
    sheet.drawRight(`Page ${n + 1} of ${pages.length}`, right, 36, small);
  });
  return Buffer.from(await doc.save());
}

function group(value: string): string {
  const [whole, decimals] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (decimals ? `.${decimals}` : '');
}

function longDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
}
