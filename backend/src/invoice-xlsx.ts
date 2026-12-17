// Makes the invoice as an Excel file, laid out like invoice-pdf.ts. The amounts and the total are
// formulas, so the file still adds up after changing a quantity or a price in Excel.
import { Client, Company, Invoice, calculate, locationRows } from './quote';
import { CellStyle, Value, Workbook } from './xlsx';

const TEAL = '104861';
const WIDTHS = [12.7, 44, 7, 15.3, 21]; // columns A to E
const LOGO = { width: 148, height: 84 }; // the most it can take, in pixels

/** Days since 1900, the way Excel keeps dates. */
const excelDate = (value: string): Value => ({ number: String(Math.round(Date.parse(`${value}T00:00:00Z`) / 86_400_000) + 25_569) });

export function buildInvoiceXlsx(invoice: Invoice, client: Client, company: Company, logo: Buffer | null): Buffer {
  const totals = calculate(invoice);
  const places = totals.total.split('.')[1]?.length ?? 0;
  const digits = `#,##0${places ? `.${'0'.repeat(places)}` : ''}`;
  const sign = ({ USD: '$', EUR: '€', GBP: '£' } as Record<string, string>)[invoice.currency] ?? `${invoice.currency} `;
  const book = new Workbook(invoice.number, WIDTHS);

  const text: CellStyle = { size: 10 };
  const bold: CellStyle = { ...text, bold: true };
  const bar: CellStyle = { ...bold, color: 'FFFFFF', fill: TEAL };
  const sans: CellStyle = { font: 'Aptos Narrow', size: 11 };
  const lines = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean);

  // Company on the left, logo and INVOICE on the right
  book.set('A', 1, company.name, { bold: true, size: 18, color: '0B3040' });
  book.height(1, 33);
  let row = 2;
  for (const line of [...lines(company.address), company.invoice_phone && `Phone: ${company.invoice_phone}`].filter(Boolean)) {
    book.set('A', row, line, bold);
    book.height(row, 16);
    row += 1;
  }
  if (company.invoice_email) book.set('A', row, company.invoice_email, { ...sans, underline: true, color: '467886' });
  row = Math.max(row + 1, 6);
  book.set('E', row - 2, 'INVOICE', { bold: true, size: 24, color: '153D64', align: 'right' });
  book.set('E', row - 1, null, {});
  book.merge(`E${row - 2}:E${row - 1}`);
  if (logo) {
    const [w, h] = [logo.readUInt32BE(16), logo.readUInt32BE(20)];
    const scale = Math.min(LOGO.width / w, LOGO.height / h);
    const width = Math.round(w * scale);
    book.image(logo, 4, LOGO.width - width, width, Math.round(h * scale));
  }

  // Bill to and service location on the left, the numbers on the right
  const start = row;
  const block = (label: string, values: string[]) => {
    book.span('A', 'B', row, label, { ...bar, indent: 1 });
    row += 1;
    for (const value of values) {
      book.set('A', row, value, { ...sans, indent: 1 });
      row += 1;
    }
    row += 1;
  };
  block('BILL TO', [client.name, ...lines(client.address)]);
  block('SERVICE LOCATION', [invoice.store_name, ...lines(locationRows(invoice.store_address))]);
  const box: CellStyle = { ...bold, border: 'ltrb', indent: 1, align: 'left' };
  book.set('D', start, 'INVOICE #', { ...bar, border: 'ltrb' });
  book.set('E', start, 'DATE', { ...bar, border: 'ltrb', align: 'center' });
  book.set('D', start + 1, invoice.number, box);
  book.set('E', start + 1, excelDate(invoice.date), { ...box, format: 'mm/dd/yyyy' });
  book.set('D', start + 3, 'Workorder#', { ...bar, border: 'ltrb' });
  book.set('D', start + 4, invoice.work_order, box);
  row = Math.max(row, start + 6);

  // The table
  const header = row;
  ['Date', 'DESCRIPTION', 'QTY', 'UNIT PRICE', 'AMOUNT'].forEach((label, n) =>
    book.set('ABCDE'[n], row, label, { ...bar, border: 'ltrb', align: n ? 'center' : 'left' }));
  row += 1;
  const first = row;
  const describe = (value: string, style: CellStyle = {}, top = '') => {
    book.set('B', row, value, { ...text, wrap: true, vertical: 'top', border: `lr${top}`, ...style });
    book.set('C', row, null, { border: top });
    book.set('D', row, null, { border: top });
    book.set('E', row, null, { border: `r${top}` });
    row += 1;
  };
  const cell: CellStyle = { ...text, border: 'ltrb' };
  const money: CellStyle = { ...cell, format: digits, align: 'right', indent: 1 };
  const charge = (name: string, quantity: Value, price: Value, amount: Value) => {
    book.set('B', row, name, { ...cell, wrap: true });
    book.set('C', row, quantity, { ...cell, align: 'center' });
    book.set('D', row, price, { ...money, format: price && 'number' in (price as object) ? `${digits}${places ? '##' : ''}` : digits });
    book.set('E', row, amount, money);
    row += 1;
  };
  const product = (result: string): Value => ({ formula: `ROUND(C${row}*D${row},${places})`, result });

  invoice.parts.forEach((part, p) => {
    let top = p ? 't' : '';
    const add = (value: string, style: CellStyle = {}) => {
      describe(value, style, top);
      top = '';
    };
    if (part.title) add(`${part.title.toUpperCase()}:`, { bold: true });
    if (part.findings) { add(part.findings); add(''); }
    if (part.note) { add(/^note\b/i.test(part.note) ? part.note : `NOTE: ${part.note}`, { bold: true }); add(''); }
    if (part.scope) { add('SCOPE OF WORK:', { bold: true }); add(part.scope); add(''); }
    add('BREAKDOWN', { bold: true });
    part.items.forEach((item, n) => charge(item.description, { number: item.quantity || '1' }, { number: item.price },
      product(totals.parts[p].lines[n])));
  });
  const lastItem = row - 1;
  invoice.options.forEach((option, n) => {
    const result = totals.options[n];
    const price: Value = option.kind === 'percent'
      ? { formula: `${option.sign === '-' ? '-' : ''}ROUND(SUM(E${first}:E${lastItem})*${option.value}/100,${places})`, result }
      : { number: `${option.sign === '-' ? '-' : ''}${option.value}` };
    charge(option.kind === 'percent' ? `${option.label} (${option.value}%)` : option.label, { number: '1' }, price, product(result));
  });
  const taxed = invoice.tax_rate !== '0';
  if (taxed) {
    charge(`${invoice.tax_name} (${invoice.tax_rate}%)`, null, null,
      { formula: `ROUND(SUM(E${first}:E${row - 1})*${invoice.tax_rate}/100,${places})`, result: totals.tax });
  }
  const last = row - 1;
  for (let at = first; at <= last; at += 1) {
    book.set('A', at, at === first && invoice.service_date ? excelDate(invoice.service_date) : null,
      { ...text, vertical: 'top', align: 'left', border: `l${at === last ? 'b' : ''}`, format: 'mm/dd/yyyy' });
  }

  row += 1;
  if (invoice.notes) {
    book.set('A', row, 'NOTES', bold);
    row += 1;
    for (const note of invoice.notes.split('\n')) {
      book.span('A', 'E', row, note, { ...text, wrap: true, vertical: 'top' });
      // Excel doesn't make merged rows taller by itself. About 105 characters fit on a line.
      book.height(row, 14 * Math.max(1, Math.ceil(note.length / 105)));
      row += 1;
    }
    row += 1;
  }
  book.span('A', 'B', row, 'Thank you for your business!', { ...bold, italic: true, color: TEAL, align: 'center' });
  row += 1;
  const big: CellStyle = { ...bar, size: 18 };
  book.set('C', row, 'TOTAL', big);
  book.set('D', row, null, big);
  book.set('E', row, { formula: `SUM(E${first}:E${last})`, result: totals.total }, { ...big, align: 'right', format: `"${sign}"${digits}` });
  book.height(row, 25);
  row += 1;
  if (invoice.tax_included && !taxed) book.span('C', 'E', row, 'Sales Taxes included', { ...bold, italic: true, size: 8, align: 'center' });
  row += 1;
  if (company.invoice_contact) {
    book.span('A', 'E', row, 'If you have any questions about this invoice, please contact', { ...text, align: 'center' });
    book.span('A', 'E', row + 1, company.invoice_contact, { ...bold, align: 'center' });
    row += 2;
  }
  return book.build({ paper: company.paper, repeatRow: header, lastRow: row - 1 });
}
