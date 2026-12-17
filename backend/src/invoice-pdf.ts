// Draws the invoice PDF, laid out like the Excel invoices. Change this file to change how invoices look.
import { PDFDocument, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { Client, Company, Invoice, calculate, locationRows } from './quote';
import { Sheet, Style } from './pdf';

const hex = (color: string) => rgb(...[1, 3, 5].map((n) => parseInt(color.slice(n, n + 2), 16) / 255) as [number, number, number]);
const TEAL = hex('#104861'); // the bars, the total and the thank you line
const NAVY = hex('#153D64'); // the word INVOICE
const DARK = hex('#0B3040'); // the company name
const LINK = hex('#467886');
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);

const MARGIN = 36;
const TOP = 42;
const BOTTOM = 44;
const BAR = 15; // height of the colored bars
const LINE = 0.9; // thickness of the table lines
const PAD = 4;
const CLOSING = 108; // height of the thank you line, the total and the contact

/** Widths of Date, Description, Qty and Unit price. Amount gets the rest. */
const COLUMNS = [62, 236, 40, 92];

/** 1234.5 becomes 1,234.50. Unit prices keep more decimals when they have them. */
function plain(value: string, places: number): string {
  const [whole, decimals = ''] = value.replace('-', '').split('.');
  const kept = decimals.replace(/0+$/, '').padEnd(places, '0');
  return (value.startsWith('-') ? '-' : '') + whole.replace(/\B(?=(\d{3})+$)/g, ',') + (kept ? `.${kept}` : '');
}

/** "2026-12-15" becomes "12/15/2026". */
const usDate = (value: string) => value && `${value.slice(5, 7)}/${value.slice(8)}/${value.slice(0, 4)}`;

export async function buildInvoicePdf(
  invoice: Invoice, client: Client, company: Company, logo: Buffer | null,
): Promise<Buffer> {
  const totals = calculate(invoice);
  const places = totals.total.split('.')[1]?.length ?? 0;
  const sign = ({ USD: '$', EUR: '€', GBP: '£' } as Record<string, string>)[invoice.currency] ?? invoice.currency;

  const doc = await PDFDocument.create();
  doc.setTitle(`Invoice ${invoice.number}`);
  doc.setAuthor(company.name);
  const times = await doc.embedFont(StandardFonts.TimesRoman);
  const timesBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const boldItalic = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = new Sheet(doc, times, timesBold, new Set(times.getCharacterSet()),
    company.paper === 'a4' ? [595.28, 841.89] : [612, 792]);
  const height = sheet.size[1];
  const right = sheet.size[0] - MARGIN;
  const width = right - MARGIN;

  const text: Style = { size: 10, leading: 12.6, color: BLACK };
  const bold: Style = { ...text, bold: true };
  const block: Style = { face: sans, size: 10, leading: 14, color: BLACK };
  const onBar: Style = { ...bold, color: WHITE };

  const bar = (x: number, y: number, w: number, label: string, align: 'left' | 'center' = 'left', border = false) => {
    sheet.page.drawRectangle({
      x, y: y - BAR, width: w, height: BAR, color: TEAL, borderColor: border ? BLACK : undefined, borderWidth: border ? LINE : 0,
    });
    sheet.draw(label, align === 'left' ? x + PAD + 2 : x + (w - sheet.measure(label, onBar)) / 2, y - 2.6, onBar);
  };
  const line = (page: PDFPage, x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: LINE, color: BLACK });

  // Company on the left, logo and INVOICE on the right
  let left = sheet.column(company.name, MARGIN + 6, height - TOP - 6, width - 200, { bold: true, size: 18, leading: 27, color: DARK });
  for (const details of [company.address, company.invoice_phone && `Phone: ${company.invoice_phone}`].filter(Boolean)) {
    left = sheet.column(details, MARGIN + 6, left, width - 200, { ...bold, leading: 14.5 });
  }
  if (company.invoice_email) {
    const email: Style = { face: sans, size: 10, leading: 16, color: LINK };
    sheet.draw(company.invoice_email, MARGIN + 6, left, email);
    sheet.page.drawLine({
      start: { x: MARGIN + 6, y: left - 11.6 }, end: { x: MARGIN + 6 + sheet.measure(company.invoice_email, email), y: left - 11.6 },
      thickness: 0.6, color: LINK,
    });
    left -= 16;
  }
  let rightY = height - TOP + 8;
  if (logo) {
    const image = await doc.embedPng(logo);
    const size = image.scaleToFit(120, 70);
    sheet.page.drawImage(image, { x: right - size.width, y: rightY - size.height, ...size });
    rightY -= size.height;
  } else {
    rightY -= 40;
  }
  const title: Style = { bold: true, size: 24, color: NAVY };
  let y = Math.min(left - 8, rightY - 32);
  sheet.drawRight('INVOICE', right - 3, y + 30, title);

  // Bill to and service location on the left, the numbers on the right
  const facts = MARGIN + COLUMNS[0] + COLUMNS[1] + COLUMNS[2] - 16;
  const half = facts - MARGIN - 36;
  const split = facts + (right - facts) * 0.48;
  const box = (x: number, top: number, w: number, label: string, value: string, align: 'left' | 'center') => {
    bar(x, top, w, label, align, true);
    sheet.page.drawRectangle({ x, y: top - 2 * BAR, width: w, height: BAR, borderColor: BLACK, borderWidth: LINE });
    let size = 10;
    while (size > 6 && sheet.measure(value, { ...bold, size }) > w - 2 * PAD - 4) size -= 0.5;
    sheet.draw(value, x + PAD + 4, top - BAR - 2.6, { ...bold, size });
  };
  const start = y;
  box(facts, start, split - facts, 'INVOICE #', invoice.number, 'left');
  box(split, start, right - split, 'DATE', usDate(invoice.date), 'center');
  box(facts, start - 46, split - facts, 'Workorder#', invoice.work_order, 'left');

  const address = (label: string, name: string, details: string) => {
    bar(MARGIN, y, half, label);
    y = sheet.column([name, details].filter(Boolean).join('\n'), MARGIN + 6, y - BAR - 3, half - 8, block) - 10;
  };
  address('BILL TO', client.name, client.address);
  address('SERVICE LOCATION', invoice.store_name, locationRows(invoice.store_address));
  y = Math.min(y, start - 46 - 2 * BAR - 12) - 4;

  // The table. Text has a frame of its own, every breakdown line is a row with borders.
  const edges = COLUMNS.reduce((all, w) => [...all, all[all.length - 1] + w], [MARGIN]);
  edges.push(right);
  let top = 0; // where the table starts on this page
  const header = () => {
    top = y;
    ['Date', 'DESCRIPTION', 'QTY', 'UNIT PRICE', 'AMOUNT'].forEach((label, n) =>
      bar(edges[n], y, edges[n + 1] - edges[n], label, n ? 'center' : 'left', true));
    y -= BAR;
  };
  const frame = () => {
    for (const x of [edges[0], edges[1], edges[2], right]) line(sheet.page, x, top, x, y);
    line(sheet.page, MARGIN, y, right, y);
  };
  /** Continues on a new page unless this much height is still free. True if it did. */
  const need = (space: number): boolean => {
    if (y - space >= BOTTOM) return false;
    frame();
    sheet.newPage();
    y = height - TOP;
    header();
    return true;
  };
  const descriptionWidth = COLUMNS[1] - 2 * PAD;
  const write = (raw: string, style: Style, after: number, keepWith = 0) => {
    const lines = sheet.wrap(raw, style, descriptionWidth);
    if (need(lines.length * style.leading! <= 40 ? lines.length * style.leading! + keepWith : 2 * style.leading!)) y -= 4;
    for (const one of lines) {
      if (need(style.leading!)) y -= 4;
      sheet.draw(one, edges[1] + PAD, y, style);
      y -= style.leading!;
    }
    y -= after;
  };
  type Row = [name: string, quantity: string, price: string, amount: string];
  const tallness = ([name]: Row) => Math.max(BAR, sheet.wrap(name, text, descriptionWidth).length * text.leading! + 4);
  const drawRow = ([name, quantity, price, amount]: Row, after = 0) => {
    const lines = sheet.wrap(name, text, descriptionWidth);
    const tall = tallness([name, quantity, price, amount]);
    need(tall + after);
    line(sheet.page, edges[1], y, right, y);
    lines.forEach((one, n) => sheet.draw(one, edges[1] + PAD, y - 2.4 - n * text.leading!, text));
    const middle = y - (tall - text.size!) / 2 + 0.8;
    sheet.draw(quantity, edges[2] + (COLUMNS[2] - sheet.measure(quantity, text)) / 2, middle, text);
    sheet.drawRight(price, edges[4] - PAD - 2, middle, text);
    sheet.drawRight(amount, right - PAD - 2, middle, text);
    for (const x of [edges[3], edges[4]]) line(sheet.page, x, y, x, y - tall);
    y -= tall;
  };

  const taxed = invoice.tax_rate !== '0';
  const notes = invoice.notes ? sheet.wrap(invoice.notes, text, width - 2 * PAD) : [];
  const notesHeight = notes.length ? notes.length * text.leading! + 32 : 0;
  const closing = CLOSING + (notesHeight < 220 ? notesHeight : 0); // longer notes may go over to the next page
  header();
  y -= 4;
  if (invoice.service_date) {
    sheet.draw(usDate(invoice.service_date), edges[0] + PAD, y, text);
  }
  invoice.parts.forEach((part, p) => {
    if (p) {
      line(sheet.page, edges[1], y, right, y);
      y -= 8;
    }
    if (part.title) write(`${part.title.toUpperCase()}:`, bold, 4, 40);
    if (part.findings) write(part.findings, text, 12);
    if (part.note) write(/^note\b/i.test(part.note) ? part.note : `NOTE: ${part.note}`, bold, 12);
    if (part.scope) {
      write('SCOPE OF WORK:', bold, 4, 40);
      write(part.scope, text, 12);
    }
    write('BREAKDOWN', bold, 4, 2 * BAR);
    const rows = part.items.map((item, n): Row => [item.description, plain(item.quantity || '1', 0),
      plain(item.price, places), plain(totals.parts[p].lines[n], places)]);
    if (p < invoice.parts.length - 1) {
      rows.forEach((row) => drawRow(row));
      return;
    }
    // Discounts, charges and tax close the table
    invoice.options.forEach((option, n) => {
      const amount = plain(totals.options[n], places);
      rows.push([option.kind === 'percent' ? `${option.label} (${option.value}%)` : option.label, '1', amount, amount]);
    });
    if (taxed) rows.push([`${invoice.tax_name} (${invoice.tax_rate}%)`, '', '', plain(totals.tax, places)]);
    // The last three rows stay with the total, so it is never alone on a page
    const together = Math.max(0, rows.length - 3);
    rows.forEach((row, n) => drawRow(row,
      n === together ? rows.slice(n + 1).reduce((sum, next) => sum + tallness(next), closing) : 0));
  });
  frame();

  // Thank you, total and who to contact, always together
  if (notes.length) {
    if (y - Math.min(notesHeight, 60) < BOTTOM) {
      sheet.newPage();
      y = height - TOP;
    }
    y -= 12;
    sheet.draw('NOTES', MARGIN + PAD, y, bold);
    y -= 15;
    for (const one of notes) {
      if (y - text.leading! < BOTTOM) {
        sheet.newPage();
        y = height - TOP;
      }
      sheet.draw(one, MARGIN + PAD, y, text);
      y -= text.leading!;
    }
  }
  if (y - CLOSING < BOTTOM) {
    sheet.newPage();
    y = height - TOP;
  }
  const centered = (words: string, from: number, to: number, at: number, style: Style) =>
    sheet.draw(words, from + (to - from - sheet.measure(words, style)) / 2, at, style);
  y -= 14;
  centered('Thank you for your business!', MARGIN, edges[2], y, { ...text, face: boldItalic, color: TEAL });
  y -= 15;
  const big: Style = { bold: true, size: 18, color: WHITE };
  sheet.page.drawRectangle({ x: edges[2], y: y - 25, width: right - edges[2], height: 25, color: TEAL });
  sheet.draw('TOTAL', edges[2] + 10, y - 1, big);
  sheet.drawRight(`${sign}${sign.length > 1 ? ' ' : ''}${plain(totals.total, places)}`, right - 8, y - 1, big);
  y -= 28;
  if (invoice.tax_included && !taxed) centered('Sales Taxes included', edges[2], right, y, { face: boldItalic, size: 8, color: BLACK });
  y -= 16;
  if (company.invoice_contact) {
    centered('If you have any questions about this invoice, please contact', MARGIN, right, y, text);
    const contact: Style = { ...bold };
    for (const one of sheet.wrap(company.invoice_contact, contact, width)) {
      y -= 15;
      centered(one, MARGIN, right, y, contact);
    }
  }

  const pages = doc.getPages();
  if (pages.length > 1) {
    pages.forEach((page, n) => {
      sheet.page = page;
      sheet.drawRight(`${invoice.number}, page ${n + 1} of ${pages.length}`, right, 30, { ...text, size: 8.5 });
    });
  }
  return Buffer.from(await doc.save());
}
