// Automatic checks on the totals and the PDF. Run them with:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksAlike, nameKey } from './names';
import { buildInvoicePdf } from './invoice-pdf';
import { buildInvoiceXlsx } from './invoice-xlsx';
import { checkPassword, hashPassword, passwordProblem } from './passwords';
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

const client: Client = { id: 1, name: 'Client', contact: '', address: '', email: '', phone: '', invoice_code: 'TH', invoice_last: 78 };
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
