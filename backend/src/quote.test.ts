// Automatic checks on the totals and the PDF. Run them with:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksAlike, nameKey } from './names';
import { buildInvoicePdf } from './invoice-pdf';
import { buildInvoiceXlsx } from './invoice-xlsx';
import { checkPassword, hashPassword, passwordProblem } from './passwords';
import { draftText, noteHtml, pdfLines, withoutNote } from './mail-reading';
import { clientInText, parseDetails } from './reading/parseDetails';
import { parseJob } from './reading/parseJob';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOOK, checkFiles, cleanDraft, cleanFileName, cleanLook, defaultMessage, defaultSubject, emailHtml, emailText, readAddresses } from './mail';
import { buildPdf } from './pdf';
import { Client, Company, calculate, cleanInvoice, cleanQuote, locationRows, missingForInvoice, missingForPdf, moneyWriter, nextNumber } from './quote';
import { phone } from './tsm';

const lines = (...rows: [string, string, string][]) =>
  rows.map(([description, quantity, price]) => ({ description, quantity, price }));

const job = (changes: object = {}) => cleanQuote({
  work_order: 'WO-1', date: '2026-12-16', store_name: 'Store', store_address: '1 Road',
  currency: 'USD', tax_rate: '0', options: [],
  parts: [{
    items: lines(['Incurred', '', '150'], ['Tech 1 repair EMG', '2', '$120'], ['Tech 2 repair EMG', '2', '120'],
      ['Snake fee COOWNED', '', '250'], ['Cleaning materials', '', '50'], ['Wax ring', '', '20'], ['Sealant', '', '25']),
  }],
  ...changes,
});

const rtu = () => job({
  parts: [
    { title: 'Incurred', note: 'Leak test only.', items: lines(['Incurred', '', '365'], ['Tech 1 repair EMG', '2', '142.5'],
      ['Tech 2 repair EMG', '2', '142.5'], ['Leak Test Fee COOWNED', '', '350'], ['MISC', '', '50']) },
    { title: 'Additional', items: lines(['Trip repair', '', '80'], ['Tech 1 repair EMG/OT', '4', '142.5'],
      ['Tech 2 repair EMG/OT', '4', '142.5'], ['R-410 A Refrigeration', '15', '120'],
      ['Soldering / Torch fee COOWNED', '', '250'], ['MISC', '', '50']) },
  ],
});

const client: Client = {
  id: 1, name: 'Client', contact: '', address: '', email: '', phone: '', invoice_code: 'TH', invoice_last: 78, other_names: [], domains: [],
};
const company: Company = {
  name: 'Company', address: '', phone: '', email: '', website: '', tax_id: '', color: '#1f5c4d',
  paper: 'letter', currency: 'USD', tax_name: 'Tax', tax_rate: '0',
  invoice_phone: '', invoice_email: 'a@b.c', invoice_contact: 'Me',
};

test('toilet repair comes to $975', () => {
  const totals = calculate(job());
  assert.equal(totals.parts[0].lines[1], '240.00');
  assert.equal(moneyWriter(job(), totals)(totals.total), '$975');
});

test('RTU job comes to $1,335 + $3,320 = $4,655', () => {
  const totals = calculate(rtu());
  const money = moneyWriter(rtu(), totals);
  assert.deepEqual(totals.parts.map((part) => money(part.total)), ['$1,335', '$3,320']);
  assert.equal(money(totals.total), '$4,655');
  assert.equal(money('142.5'), '$142.50');
});

test('a job is a quotation unless it is marked as an increase', () => {
  assert.equal(job().kind, 'quotation');
  assert.equal(job({ kind: 'increase' }).kind, 'increase');
  assert.equal(job({ kind: 'something else' }).kind, 'quotation');
});

test('company names match however they are written', () => {
  for (const [a, b] of [['Corner Stone', 'CORNERSTONE, LLC'], ['A&B Services Inc.', 'a and b services'], ['The HMCB', 'hmcb'],
    ['Café Uno L.L.C.', 'CAFE UNO']]) assert.equal(nameKey(a), nameKey(b), a);
  for (const [a, b] of [['Master Maintenance', 'Master Maintenance National'], ['Barron Facility Services', 'Baron Facility Service'],
    ['Freshco', 'Fresco']]) assert.ok(looksAlike(a, b) && nameKey(a) !== nameKey(b), a);
  for (const [a, b] of [['ABCO', 'HMCB'], ['Advanced Facility Solutions', 'Barron Facility Services'], ['RKB', 'RKC'],
    ['Laser Facility Management', 'Liberty Home Repairs'], ['National Dispatch Group', 'Broadway National']]) assert.ok(!looksAlike(a, b), a);
});

test('options come before tax', () => {
  const totals = calculate(job({
    tax_rate: '8.25',
    options: [{ label: 'Discount', sign: '-', kind: 'percent', value: '10' },
      { label: 'Call-out', sign: '+', kind: 'amount', value: '75' }],
  }));
  assert.deepEqual(totals.options, ['-97.50', '75.00']);
  assert.equal(totals.tax, '78.58'); // 952.50 x 8.25% = 78.58125
  assert.equal(totals.total, '1031.08');
});

test('half cents round up and currencies keep their own decimals', () => {
  const total = (currency: string, price: string) =>
    calculate(job({ currency, parts: [{ items: lines(['x', '1', price]) }] })).total;
  assert.equal(total('USD', '1.005'), '1.01');
  assert.equal(total('JPY', '1.2345'), '1');
  assert.equal(total('KWD', '1.2345'), '1.235');
});

test('bad numbers are refused', () => {
  for (const price of ['abc', '-5', 'NaN', 'Infinity', '1e9', '1.23456', '99999999999', '.']) {
    assert.throws(() => job({ parts: [{ items: lines(['x', '', price]) }] }), Error, price);
  }
  assert.throws(() => job({ date: '2026-02-31' }));
  assert.throws(() => calculate(job({ options: [{ label: 'x', sign: '-', kind: 'amount', value: '9999' }] })));
});

test('the PDF needs the essentials', () => {
  assert.equal(missingForPdf(rtu(), client, company), null);
  assert.ok(missingForPdf(rtu(), null, company));
  for (const change of [{ work_order: '' }, { store_name: '' }, { store_address: '' }, { parts: [] }]) {
    assert.ok(missingForPdf(job(change), client, company));
  }
});

test('the PDF copes with long and unusual text', async () => {
  const part = {
    title: 'Añadido “A” & <b>', findings: 'Line <b>& more\n'.repeat(130), note: 'x'.repeat(900),
    scope: 'word '.repeat(1500), items: Array(120).fill({ description: 'café\t-', price: '1' }),
  };
  const pdf = await buildPdf(job({ parts: [part, part] }), client, company, null);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  await assert.rejects(buildPdf(job({ subject: '漢字' }), client, company, null), /can't show/);
});

test('phone numbers from the other system read the American way', () => {
  assert.equal(phone('+18775550123'), '(877) 555-0123');
  assert.equal(phone('(402) 555-0132'), '(402) 555-0132');
  assert.equal(phone('+442071234567'), '+442071234567');
  assert.equal(phone(null), '');
});

test('invoice numbers continue from the highest one, for each client code', () => {
  assert.equal(nextNumber('TH', 78, []), 'INV-TH-079');
  assert.equal(nextNumber('TH', 78, ['INV-TH-080', 'INV-TCG-200', 'INV-TH-99A', '']), 'INV-TH-081');
  assert.equal(nextNumber('MM', 999, []), 'INV-MM-1000');
});

test('an invoice needs its number, and a discount comes off the total', async () => {
  const invoice = (changes: object = {}) => cleanInvoice({
    ...job(), number: 'inv-hm-009', options: [{ label: 'Discount', sign: '-', kind: 'amount', value: '27.50' }], ...changes,
  });
  assert.equal(invoice().number, 'INV-HM-009');
  assert.equal(calculate(invoice()).total, '947.50');
  assert.equal(missingForInvoice(invoice(), client, company), null);
  assert.equal(missingForInvoice(invoice({ number: '' }), client, company), 'Add the invoice number.');
  assert.throws(() => invoice({ number: 'INV/1"' }));
  const long = { title: 'More', findings: 'Line\n'.repeat(200), note: 'x'.repeat(900), scope: 'word '.repeat(900),
    items: Array(90).fill({ description: 'Long name '.repeat(12), price: '1' }) };
  assert.equal(invoice({ options: [{ label: 'Discount', sign: '-', kind: 'amount', value: '' }] }).options.length, 0);
  const pdf = await buildInvoicePdf(invoice({ parts: [long, long], tax_rate: '8.25', notes: 'Note\n'.repeat(120) }), client, company, null);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const excel = buildInvoiceXlsx(invoice({ parts: [long, long], tax_rate: '8.25', notes: '<b>\u0001&' }), client, company, null);
  assert.equal(excel.subarray(0, 2).toString(), 'PK');
});

test('the service location prints as street, then city, state, ZIP and US', () => {
  const wanted = '1614 West Henderson Street\nCleburne, TX 76031, US';
  for (const typed of ['1614 West Henderson Street\nCleburne, TX 76031', '1614 West Henderson Street, Cleburne, TX 76031, US',
    '1614 West Henderson Street\nCleburne TX 76031 USA']) assert.equal(locationRows(typed), wanted, typed);
  assert.equal(locationRows('12 Main St\nSuite 4\nEl Paso, TX 79912'), '12 Main St, Suite 4\nEl Paso, TX 79912, US');
  assert.equal(locationRows('9415 Wallisville Road\nHouston, TX'), '9415 Wallisville Road\nHouston, TX, US');
  assert.equal(locationRows('123 Test St\nTestville'), '123 Test St\nTestville');
});

test('passwords are checked against their hash', async () => {
  const saved = await hashPassword('correct horse battery');
  assert.ok(!saved.includes('correct'));
  assert.notEqual(saved, await hashPassword('correct horse battery'));
  assert.equal(await checkPassword('correct horse battery', saved), true);
  assert.equal(await checkPassword('Correct horse battery', saved), false);
  assert.equal(await checkPassword('', null), false);
  assert.ok(passwordProblem('short') && !passwordProblem('long enough password'));
});

test('the invoice email starts with the usual subject and message', () => {
  assert.equal(defaultSubject('INV-MM-232', '364715027'), 'Invoice INV-MM-232 - Work Order 364715027');
  assert.equal(defaultSubject('INV-MM-232', ' '), 'Invoice INV-MM-232');
  assert.equal(defaultMessage('INV-MM-232', '364715027'), [
    'Greetings,',
    'Please find attached Invoice INV-MM-232 for the work completed under Work Order 364715027.',
    'Let me know if you need anything further from our side.',
    'Best regards,',
  ].join('\n\n'));
});

test('email addresses are read from lists and typed text', () => {
  assert.deepEqual(readAddresses('a@x.com, b@y.com; <c@z.com>  A@X.com'), ['a@x.com', 'b@y.com', 'c@z.com']);
  assert.deepEqual(readAddresses(['a@x.com', 'b@y.com, a@x.com']), ['a@x.com', 'b@y.com']);
  assert.deepEqual(readAddresses(undefined), []);
});

test('an email needs good addresses, a subject and a message', () => {
  const good = { to: ['ap@client.com'], cc: 'ap@client.com, boss@client.com', subject: ' Invoice\n1 ', message: 'Hi\r\n', excel: true };
  assert.deepEqual(cleanDraft(good),
    { to: ['ap@client.com'], cc: ['boss@client.com'], subject: 'Invoice 1', message: 'Hi', excel: true, look: LOOK, keep: false });
  assert.throws(() => cleanDraft({ ...good, to: [] }), /at least one address/);
  assert.throws(() => cleanDraft({ ...good, to: ['not an address'] }), /not an email address/);
  assert.throws(() => cleanDraft({ ...good, cc: 'ap@client' }), /in CC is not an email address/);
  assert.throws(() => cleanDraft({ ...good, subject: '' }), /subject/);
  assert.throws(() => cleanDraft({ ...good, message: ' ' }), /message/);
});

test('the email has the message, then the signature', () => {
  const html = emailHtml('Greetings,\n\nLine one\nline two <b>', { ...LOOK, logo: 'picture' }, 'cid:tsm-logo');
  assert.match(html, /<p style="margin:0 0 14px">Greetings,<\/p>/);
  assert.match(html, /Line one<br>line two &lt;b&gt;/);
  assert.match(html, /src="cid:tsm-logo"/);
  assert.match(html, /Accounting Team[\s\S]*tel:\+12813015262[\s\S]*https:\/\/www\.totalsitemanagement\.com/);
  assert.match(emailHtml('Hi', LOOK, null), />TSM</);
  assert.equal(emailText('Hi', LOOK), 'Hi\n\nAccounting Team\n(281) 301-5262\nhttps://www.totalsitemanagement.com\n');
});

test('the sender name and signature can be changed', () => {
  const look = cleanLook({ name: ' TSM  Accounting ', title: 'Billing', phone: '', website: 'https://tsm.com/pay', email: 'ap@tsm.com', logo: false });
  assert.deepEqual(look, { name: 'TSM Accounting', title: 'Billing', phone: '', website: 'https://tsm.com/pay', email: 'ap@tsm.com', logo: 'none' });
  const html = emailHtml('Hi', look, 'cid:tsm-logo');
  assert.doesNotMatch(html, /<img|tel:|>TSM</);
  assert.match(html, /href="https:\/\/tsm\.com\/pay"[\s\S]*mailto:ap@tsm\.com/);
  assert.equal(emailText('Hi', look), 'Hi\n\nBilling\nhttps://tsm.com/pay\nap@tsm.com\n');
  assert.equal(emailText('Hi', { ...look, title: '', website: '', email: '' }), 'Hi\n');
  assert.equal(cleanLook({ ...look, name: 'A "B" <c>' }).name, 'A B c');
  assert.equal(cleanLook({ ...look, logo: true }).logo, 'picture');
  const text = emailHtml('Hi', { ...look, logo: 'text' }, 'cid:tsm-logo');
  assert.match(text, />TSM</);
  assert.doesNotMatch(text, /<img/);
  assert.match(emailHtml('Hi', { ...look, logo: 'picture' }, null), />TSM</); // no picture yet: the letters instead
  assert.throws(() => cleanLook({ ...look, name: ' ' }), /name people see/);
  assert.throws(() => cleanLook({ ...look, email: 'nope' }), /not an email address/);
  assert.throws(() => cleanLook({ ...look, website: 'not a site' }), /not a web address/);
});

test('extra files are checked before sending', () => {
  assert.equal(cleanFileName('C:\\Users\\me\\Photo 1.jpg'), 'Photo 1.jpg');
  assert.equal(cleanFileName('../a/b?.png'), 'b.png');
  assert.equal(cleanFileName('   '), 'file');
  assert.doesNotThrow(() => checkFiles([{ name: 'after.jpg', size: 1 }, { name: 'report.pdf', size: 1 }]));
  assert.throws(() => checkFiles([{ name: 'setup.exe', size: 1 }]), /doesn't allow files like setup\.exe/);
});

test('the back end reads text with the same reader as the paste box', () => {
  const front = join(__dirname, '..', '..', 'frontend', 'lib');
  if (!existsSync(front)) return; // only the back end is here, as when the server builds it
  for (const file of ['parseJob.ts', 'parseDetails.ts', 'address.ts']) {
    const copy = readFileSync(join(__dirname, '..', 'src', 'reading', file), 'utf8').replace(/\r/g, '');
    assert.equal(copy, readFileSync(join(front, file), 'utf8').replace(/\r/g, ''), `${file} differs from the front end's. Run: npm run reading`);
  }
});

const clients = [
  { id: 6, name: 'Cornerstone Facility Solutions', invoice_code: 'CF' },
  { id: 15, name: 'Siteworks FM LLC', invoice_code: 'SW', other_names: ['Siteworks Consulting'], domains: ['siteworksconsulting.com'] },
];

test('clients are recognized by other names, email domains and names in sentences', () => {
  assert.equal(clientInText('From: Nicole@siteworksconsulting.com <emailer@facilit.fm>', clients), 15);
  assert.equal(clientInText('Prepared for Siteworks Consulting', clients), 15);
  assert.equal(clientInText('This work order is being managed by Cornerstone Facility Solutions.', clients), 6);
  assert.equal(clientInText('Nothing here', clients), null);
  assert.equal(parseDetails('Bill to\nSiteworks Consulting', clients, []).client_id, 15);
});

test('a work order and a store number are found in an email subject', () => {
  const stores = [{ name: "Cavender's Boot City - Tucson", number: 'CBC111', address: '4220 North Oracle Road\nTucson, AZ 85705', client_ids: [15] }];
  const found = parseDetails("Woman's bathroom drain @ Cavender's Boot City 4220 North Oracle Rd Tucson AZ 85705// PO # 149673-02 - Tucson # CBC111", clients, stores);
  assert.equal(found.work_order, '149673-02');
  assert.equal(found.store_name, "Cavender's Boot City - Tucson");
  assert.equal(found.client_id, 15);
});

test('PROPOSAL: and INCREASE: start the job and leave out the greeting', () => {
  const job = parseJob('Please find our increase request.\n\n*INCREASE:*\nFound 13 damaged tiles.\n\nBREAKDOWN:\nTiles: 13 x $20 = $260\n*TOTAL: $260*');
  assert.equal(job.kind, 'increase');
  assert.equal(job.parts[0].findings, 'Found 13 damaged tiles.');
  assert.deepEqual(job.parts[0].items, [{ description: 'Tiles', quantity: '13', price: '20' }]);
  assert.deepEqual(job.problems, []);
  assert.equal(parseJob('PROPOSAL:\nText').kind, 'quotation');
  assert.equal(parseJob('Text only').kind, undefined);
});

test('a draft gives only its own words', () => {
  const html = '<div dir="ltr">Hi<div><b>PROPOSAL:</b></div><div>Line one<br>Misc: $5 &amp; more</div></div><br>'
    + '<div class="gmail_quote"><div class="gmail_attr">On Thu, Nicole wrote:</div><blockquote>old $900</blockquote></div>';
  assert.equal(draftText(html, ''), 'Hi\nPROPOSAL:\nLine one\nMisc: $5 & more');
  assert.equal(draftText(null, 'Hi\nTotal: $5\n\nOn Thu, Dec 17, 2026 at 11:41 AM Nicole <n@x.com>\nwrote:\n> old'), 'Hi\nTotal: $5');
  const noted = noteHtml(['No store.']) + html;
  assert.equal(withoutNote(noted), html);
  assert.ok(!draftText(noted, '').includes('TSM Quotes'));
});

test('a work order PDF is read column by column, without our own address', () => {
  const at = (text: string, x: number, y: number) => ({ text, x, y, width: text.length * 5 });
  const text = pdfLines([
    at('SERVICE LOCATION', 28, 635), at('VENDOR #', 325, 635),
    at('Jefferson Dental', 30, 623), at('Total Site Management', 326, 623),
    at('5406 Airline Drive', 30, 613), at('1710 Old Alvin Road', 326, 613),
    at('Houston, TX 77076', 30, 602), at('Pearland, TX 77581', 326, 602),
  ], 'Total Site Management LLC');
  assert.equal(text, 'SERVICE LOCATION\nJefferson Dental\n5406 Airline Drive\nHouston, TX 77076');
});

test('greetings, introductions and sign-offs are left out, without PROPOSAL: or INCREASE:', () => {
  const body = 'Team found 13 damaged tiles below the vent.\n\nBreakdown:\nTiles: 13 x $20 = $260\n\nTotal: $260';
  const increase = parseJob(`Hi Nicole,\n\nPlease find our increase request below.\n\n${body}\n\nThank you,\nMario M\n(281) 301-5208`);
  assert.equal(increase.kind, 'increase');
  assert.equal(increase.parts.length, 1);
  assert.equal(increase.parts[0].findings, 'Team found 13 damaged tiles below the vent.');
  assert.deepEqual(increase.problems, []);
  assert.equal(parseJob(`Good morning,\nHere is our proposal for this work order:\n${body}\nBest regards`).kind, 'quotation');
  assert.equal(parseJob(`Hello team,\nAttached is our quotation.\n${body}`).parts[0].findings, 'Team found 13 damaged tiles below the vent.');
  const plain = parseJob(`${body}\n\nOn Tue, Nov 17, 2026 at 2:07 PM Mario M <mario@x.com>\nwrote:\n> Old: $900`);
  assert.equal(plain.kind, undefined);
  assert.equal(plain.parts.length, 1);
});

test('an increase is found however it is written', () => {
  const body = 'Breakdown:\nTiles: 13 x $20 = $260\nTotal: $260';
  assert.equal(parseJob(`NTE INCREASE:\nFound 13 damaged tiles.\n${body}`).kind, 'increase');
  assert.equal(parseJob(`*Increase Request*\nFound 13 damaged tiles.\n${body}`).kind, 'increase');
  assert.equal(parseJob(`Hi Nicole,\nThe team found 13 damaged tiles, so we need an NTE increase to finish.\n${body}`).kind, 'increase');
  assert.equal(parseJob(`Hi Nicole,\nThe leak increased overnight.\n${body}`).kind, undefined);
  assert.equal(parseJob(`PROPOSAL:\nFound tiles; no increase of the area.\n${body}`).kind, 'quotation');
});
